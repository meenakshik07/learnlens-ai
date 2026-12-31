import 'regenerator-runtime/runtime';
import fontkit from '@pdf-lib/fontkit';
import {
  PDFArray,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFOperator,
  PDFOperatorNames,
  PDFRef,
  PDFString,
  rgb,
  StandardFonts,
  type PDFFont,
  type PDFPage,
  type RGB,
} from 'pdf-lib';
import type {
  AccessibilityPreferences,
  ChapterOutlineItem,
  ColorPreset,
  DyslexiaSimplifiedResult,
  MindMapResult,
  SimplifiedSection,
  TargetLanguage,
  TranslatedSection,
} from '../types';
import {
  auditAndNormalizeTranslatedSections,
  checkSentenceCompleteness,
  cleanHeadingTitle,
  countSentences,
  endsWithSentenceStop,
  INCOMPLETE_TRANSLATION_MARKER,
  type GlossaryConflict,
  type IncompleteTranslationEntry,
} from '../../shared/indicTextQuality';
import {
  buildAccessibleFormulaHtml,
  getSpokenFormulaLabel,
  latexToReadableMath,
  mathToSpokenText,
  replaceLatexInProse,
} from '../../shared/mathDisplay';
import {
  chunkTextIntoShortParagraphs,
  normalizeSentenceCase,
  splitTextByKeyTerms,
} from './dyslexiaText';
import { extractDefinedKeyTerms, filterSectionKeyTerms } from './keyTerms';

export class PdfExportError extends Error {
  code: 'unsupported_language' | 'missing_translation' | 'font_load_failed' | 'incomplete_translation';
  constructor(
    code: 'unsupported_language' | 'missing_translation' | 'font_load_failed' | 'incomplete_translation',
    message: string
  ) {
    super(message);
    this.name = 'PdfExportError';
    this.code = code;
  }
}

export { countSentences, endsWithSentenceStop };

/**
 * Non-blocking export completeness check for translated key ideas:
 * if a translated key idea does not end with a full stop or has a different
 * sentence count than its English source, replaces that item with the complete
 * English sentence followed by "[translation incomplete, English shown]" and
 * returns the list of incomplete items for Reviewer notes.
 */
export function validateTranslatedKeyIdeasForExport(
  sections: TranslatedSection[],
  targetLanguage: string
): { sections: TranslatedSection[]; incompleteItems: IncompleteTranslationEntry[] } {
  if (!targetLanguage || targetLanguage === 'en-IN') {
    return { sections, incompleteItems: [] };
  }
  const incompleteItems: IncompleteTranslationEntry[] = [];
  const nextSections = sections.map((sec) => {
    const label = cleanHeadingTitle(sec.englishTitle || sec.translatedTitle) || `Page ${sec.page}`;
    const enIdeas = Array.isArray(sec.englishKeyIdeas) ? sec.englishKeyIdeas : [];
    const trIdeas = Array.isArray(sec.translatedKeyIdeas) ? sec.translatedKeyIdeas : [];
    const maxLen = Math.max(enIdeas.length, trIdeas.length);
    let changed = false;
    const nextIdeas = [...trIdeas];

    for (let i = 0; i < maxLen; i++) {
      const en = replaceLatexInProse(String(enIdeas[i] || '')).trim();
      const tr = replaceLatexInProse(String(trIdeas[i] || '')).trim();
      if (tr.includes(INCOMPLETE_TRANSLATION_MARKER)) {
        incompleteItems.push({
          sectionId: sec.id,
          sectionTitle: label,
          page: sec.page,
          field: 'keyIdea',
          index: i + 1,
          reason: 'marked incomplete during translation',
          provider: 'translation',
          originalEnglish: en,
        });
        continue;
      }
      const check = checkSentenceCompleteness(en, tr);
      if (!en && tr && !endsWithSentenceStop(tr)) {
        nextIdeas[i] = `${tr} ${INCOMPLETE_TRANSLATION_MARKER}`;
        changed = true;
        incompleteItems.push({
          sectionId: sec.id,
          sectionTitle: label,
          page: sec.page,
          field: 'keyIdea',
          index: i + 1,
          reason: 'does not end with a full stop',
          provider: 'translation',
          originalEnglish: '',
        });
        continue;
      }
      if (!check.complete) {
        const fallbackText = en
          ? `${en} ${INCOMPLETE_TRANSLATION_MARKER}`
          : `${tr} ${INCOMPLETE_TRANSLATION_MARKER}`;
        nextIdeas[i] = fallbackText;
        changed = true;
        incompleteItems.push({
          sectionId: sec.id,
          sectionTitle: label,
          page: sec.page,
          field: 'keyIdea',
          index: i + 1,
          reason: check.reason || 'incomplete sentence',
          provider: 'translation',
          originalEnglish: en,
        });
      }
    }

    return changed ? { ...sec, translatedKeyIdeas: nextIdeas } : sec;
  });

  return { sections: nextSections, incompleteItems };
}

function estimateRevisionSheetFitsOnePage(params: {
  takeaways: Array<{ heading: string; englishHeading?: string; summary: string }>;
  termCount: number;
  formulaCount: number;
  isTranslated: boolean;
  hasUnreviewedBanner: boolean;
  bodyPt: number;
}): boolean {
  // Conservative A4 printable height budget (279mm ~= 791pt; usable ~= 760pt)
  const budgetPt = 760;
  const lineH = params.bodyPt * 1.6;
  const charsPerLine = params.isTranslated ? 44 : 62;
  let usedPt = 86; // kicker + H1 + meta + padding
  if (params.hasUnreviewedBanner) usedPt += 34;
  usedPt += 24; // key ideas H2
  for (const t of params.takeaways) {
    const hText = t.englishHeading ? `${t.heading} (${t.englishHeading}) (p. 99)` : `${t.heading} (p. 99)`;
    const hLines = Math.max(1, Math.ceil(hText.length / charsPerLine));
    const sLines = Math.max(1, Math.ceil(t.summary.length / charsPerLine));
    usedPt += (hLines + sLines) * lineH + 4;
  }
  if (params.termCount > 0) {
    const termRows = Math.ceil(params.termCount / 2);
    usedPt += 24 + termRows * 22;
  }
  if (params.formulaCount > 0) {
    usedPt += 24 + params.formulaCount * 42;
  }
  return usedPt <= budgetPt;
}

export interface PdfLanguageFontConfig {
  code: string;
  label: string;
  regularUrl: string;
  boldUrl: string;
  scriptRegex: RegExp;
}

export const SUPPORTED_PDF_LANGUAGES: Record<string, PdfLanguageFontConfig | null> = {
  'en-IN': null, // Standard Latin script (embedded Noto Sans with Helvetica fallback)
  'ta-IN': {
    code: 'ta-IN',
    label: 'Tamil',
    regularUrl: '/fonts/NotoSansTamil-Regular.ttf',
    boldUrl: '/fonts/NotoSansTamil-Bold.ttf',
    scriptRegex: /([\u0B80-\u0BFF\u200C\u200D]+)/,
  },
  'ml-IN': {
    code: 'ml-IN',
    label: 'Malayalam',
    regularUrl: '/fonts/NotoSansMalayalam-Regular.ttf',
    boldUrl: '/fonts/NotoSansMalayalam-Bold.ttf',
    scriptRegex: /([\u0D00-\u0D7F\u200C\u200D]+)/,
  },
  'hi-IN': {
    code: 'hi-IN',
    label: 'Hindi',
    regularUrl: '/fonts/NotoSansDevanagari-Regular.ttf',
    boldUrl: '/fonts/NotoSansDevanagari-Bold.ttf',
    scriptRegex: /([\u0900-\u097F\u200C\u200D]+)/,
  },
};

const LATIN_FONT_REGULAR_URL = '/fonts/NotoSans-Regular.ttf';
const LATIN_FONT_BOLD_URL = '/fonts/NotoSans-Bold.ttf';

const ANY_INDIC_SCRIPT_RE = /([\u0900-\u097F\u0B80-\u0BFF\u0D00-\u0D7F\u200C\u200D]+)/;

const fontBytesCache = new Map<string, Uint8Array>();
const embeddedFontCssCache = new Map<string, string>();

async function defaultFetchFontBytes(url: string): Promise<Uint8Array> {
  const cached = fontBytesCache.get(url);
  if (cached) return cached;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch font ${url} (HTTP ${res.status})`);
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  fontBytesCache.set(url, bytes);
  return bytes;
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function getEmbeddedFontFamily(lang: string): string | null {
  if (lang === 'ta-IN') return 'LL Noto Sans Tamil';
  if (lang === 'ml-IN') return 'LL Noto Sans Malayalam';
  if (lang === 'hi-IN') return 'LL Noto Sans Devanagari';
  return null;
}

async function buildEmbeddedFontCss(
  lang: string,
  loader: (url: string) => Promise<Uint8Array> = defaultFetchFontBytes
): Promise<{ css: string; family: string | null }> {
  const config = SUPPORTED_PDF_LANGUAGES[lang];
  const family = getEmbeddedFontFamily(lang);
  if (!config || !family) return { css: '', family: null };

  const cachedCss = embeddedFontCssCache.get(lang);
  if (cachedCss) return { css: cachedCss, family };

  const [regBytes, boldBytes] = await Promise.all([
    loader(config.regularUrl),
    loader(config.boldUrl),
  ]);
  const regB64 = uint8ArrayToBase64(regBytes);
  const boldB64 = uint8ArrayToBase64(boldBytes);
  const css = `
    @font-face {
      font-family: "${family}";
      src: url("data:font/ttf;base64,${regB64}") format("truetype");
      font-weight: 400;
      font-style: normal;
      font-display: block;
    }
    @font-face {
      font-family: "${family}";
      src: url("data:font/ttf;base64,${boldB64}") format("truetype");
      font-weight: 700;
      font-style: normal;
      font-display: block;
    }
  `.trim();

  embeddedFontCssCache.set(lang, css);
  return { css, family };
}

/**
 * Warms the in-memory font cache for Indic print exports so window.open()
 * runs immediately within the user's click gesture.
 */
export async function preloadIndicPrintFonts(
  targetLanguage?: TargetLanguage | string
): Promise<void> {
  if (!targetLanguage || targetLanguage === 'en-IN') return;
  if (!(targetLanguage in SUPPORTED_PDF_LANGUAGES)) return;
  try {
    await buildEmbeddedFontCss(targetLanguage);
  } catch {
    // Non-fatal here; printStudyNotesAsPdf will surface a clear notice if loading fails on export
  }
}

/**
 * Checks whether a candidate title looks like a raw filename/upload code
 * (e.g. "class12_ch1.pdf", "leph101", "physics-notes-scan.png").
 */
function looksLikeFileName(value: string, fileName?: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (/\.(pdf|pptx?|docx?|png|jpe?g|webp|txt|html?)$/i.test(trimmed)) return true;

  const stripExt = (s: string) =>
    s.trim().replace(/\.(pdf|pptx?|docx?|png|jpe?g|webp|txt|html?)$/i, '').toLowerCase();

  if (fileName && stripExt(trimmed) === stripExt(fileName)) {
    // Only treat as filename if it has underscores/hyphens/no spaces/digits code pattern
    if (!/\s/.test(trimmed) || /[_]{1,}/.test(trimmed) || /^[a-z]{2,}\d+/i.test(trimmed)) {
      return true;
    }
  }
  if (!/\s/.test(trimmed) && (/[_-]/.test(trimmed) || /^[a-z]+\d+$/i.test(trimmed))) {
    return true;
  }
  return false;
}

/**
 * Resolves a human-readable chapter title for the PDF/HTML document title
 * instead of using raw upload filenames.
 */
export function resolveChapterTitle(params: {
  title?: string;
  fileName?: string;
  outline?: ChapterOutlineItem[];
  sections?: SimplifiedSection[];
  translatedSections?: TranslatedSection[];
  targetLanguage?: TargetLanguage | string;
}): string {
  const rawTitle = (params.title || '').trim();
  const isNonEnglish = Boolean(params.targetLanguage && params.targetLanguage !== 'en-IN');

  // If exporting a translated chapter and the first translated section has a clean English/translated title
  const cleanedRaw = rawTitle
    .replace(/\.(pdf|pptx?|docx?|png|jpe?g|webp|txt|html?)$/i, '')
    .trim();

  if (cleanedRaw && !looksLikeFileName(rawTitle, params.fileName)) {
    return cleanHeadingTitle(cleanedRaw);
  }

  // Prefer the first meaningful chapter outline title
  const outlineTitle = params.outline
    ?.map((item) => cleanHeadingTitle(item.title || ''))
    .find((t) => t.length >= 3 && !looksLikeFileName(t, params.fileName));
  if (outlineTitle) {
    return outlineTitle;
  }

  // Next prefer translated chapter title (for non-English exports) or first section title
  if (isNonEnglish && params.translatedSections?.[0]?.translatedTitle) {
    return cleanHeadingTitle(params.translatedSections[0].translatedTitle);
  }
  const firstSectionTitle = params.sections?.[0]?.title?.trim();
  if (firstSectionTitle) {
    return cleanHeadingTitle(firstSectionTitle);
  }

  // Final fallback: humanize filename without extension or underscores
  if (cleanedRaw) {
    return cleanHeadingTitle(
      cleanedRaw
        .replace(/[_-]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/\b\w/g, (c) => c.toUpperCase())
    );
  }
  return 'Study Notes';
}

function sanitizeLatinChunk(input: string, useNotoLatin = false): string {
  const preCleaned = replaceLatexInProse(input).normalize('NFC');
  let out = preCleaned
    .replace(/[\u2018\u2019\u2032]/g, "'")
    .replace(/[\u201C\u201D\u2033]/g, '"')
    .replace(/[\u2212]/g, '-')
    .replace(/\u0964|\u0965/g, '.')
    .replace(/\u20B9/g, useNotoLatin ? '\u20B9' : 'Rs.')
    .replace(/\u2192/g, '->')
    .replace(/\u2190/g, '<-')
    .replace(/\u21D2/g, '=>')
    .replace(/\u2264/g, '<=')
    .replace(/\u2265/g, '>=')
    .replace(/\u2248/g, '~=')
    .replace(/\u2260/g, '!=')
    .replace(/\u221D/g, ' proportional to ')
    .replace(/\u2211/g, 'sum')
    .replace(/\u222B/g, 'integral')
    .replace(/\u2208/g, ' in ')
    .replace(/\u2209/g, ' not in ')
    .replace(/\u00B0/g, ' deg')
    .replace(/\u221E/g, 'infinity')
    .replace(/\u221A/g, 'sqrt');

  if (!useNotoLatin) {
    out = out
      .replace(/\u2026/g, '...')
      .replace(/\u2022/g, '-')
      .replace(/\u00D7/g, 'x')
      .replace(/\u00F7/g, '/')
      .replace(/[\u2070\u00B9\u00B2\u00B3\u2074-\u2079\u207A\u207B\u207F\u2071]+/g, (seq) => {
        const map: Record<string, string> = {
          '\u2070': '0', '\u00B9': '1', '\u00B2': '2', '\u00B3': '3',
          '\u2074': '4', '\u2075': '5', '\u2076': '6', '\u2077': '7',
          '\u2078': '8', '\u2079': '9', '\u207A': '+', '\u207B': '-',
          '\u207F': 'n', '\u2071': 'i',
        };
        return '^' + [...seq].map((ch) => map[ch] ?? ch).join('');
      })
      .replace(/[\u2080-\u2089\u208A\u208B\u2099\u1D62\u2C7C\u2096\u2098\u2091\u209A\u2090\u209C\u2093\u209B\u2092\u1D63]+/g, (seq) => {
        const map: Record<string, string> = {
          '\u2080': '0', '\u2081': '1', '\u2082': '2', '\u2083': '3',
          '\u2084': '4', '\u2085': '5', '\u2086': '6', '\u2087': '7',
          '\u2088': '8', '\u2089': '9', '\u208A': '+', '\u208B': '-',
          '\u2099': 'n', '\u1D62': 'i', '\u2C7C': 'j', '\u2096': 'k',
          '\u2098': 'm', '\u2091': 'e', '\u209A': 'p', '\u2090': 'a',
          '\u209C': 't', '\u2093': 'x', '\u209B': 's', '\u2092': 'o',
          '\u1D63': 'r',
        };
        return '_' + [...seq].map((ch) => map[ch] ?? ch).join('');
      })
      .replace(/\u00B7/g, '.')
      .replace(/\u00B1/g, '+/-')
      .replace(/\u03C0/g, 'pi')
      .replace(/\u03B5/g, 'epsilon')
      .replace(/\u03B8/g, 'theta')
      .replace(/\u03BB/g, 'lambda')
      .replace(/\u03BC/g, 'mu')
      .replace(/\u03C1/g, 'rho')
      .replace(/\u03C9/g, 'omega')
      .replace(/\u03A9/g, 'ohm')
      .replace(/\u0394/g, 'Delta')
      .replace(/[\u2013\u2014]/g, '-');
    out = out.replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, ' ');
  } else {
    // Preserve Unicode math glyphs verified present in embedded Noto Sans (×, ÷, ±, ·, …, sup/sub, Greek)
    out = out.replace(/\u2022/g, '-');
    out = out.replace(
      /[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF\u2013\u2014\u2026\u20B9\u00B1\u00B7\u00D7\u00F7\u2070\u2071\u2074-\u207B\u207F\u2080-\u208B\u2090-\u209C\u1D62\u1D63\u2C7C\u0394\u03A9\u03B1\u03B2\u03B3\u03B5\u03B8\u03BB\u03BC\u03C0\u03C1\u03C3\u03C6\u03C9\u03D5\u03A6]/g,
      ' '
    );
  }
  return out;
}

interface TextRun {
  text: string;
  useIndic: boolean;
}

function splitMixedScriptRuns(
  input: string,
  indicRegex: RegExp | null,
  useNotoLatin: boolean
): TextRun[] {
  if (!input) return [];
  const nfc = input.normalize('NFC');
  if (!indicRegex) {
    const safe = sanitizeLatinChunk(nfc, useNotoLatin);
    return safe ? [{ text: safe, useIndic: false }] : [];
  }
  const parts = nfc.split(indicRegex);
  const runs: TextRun[] = [];
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (!part) continue;
    const isIndic = i % 2 === 1;
    if (isIndic) {
      runs.push({ text: part, useIndic: true });
    } else {
      const safe = sanitizeLatinChunk(part, useNotoLatin);
      if (safe) runs.push({ text: safe, useIndic: false });
    }
  }
  return runs;
}

function hexToRgb(hex: string): RGB {
  const clean = hex.replace('#', '');
  const num = parseInt(clean, 16);
  return rgb(((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255);
}

interface PdfPalette {
  bg: RGB;
  text: RGB;
  secondary: RGB;
  accent: RGB;
  termBg: RGB;
  calloutBg: RGB;
  border: RGB;
  bgHex: string;
  textHex: string;
  secondaryHex: string;
  accentHex: string;
  termBgHex: string;
  borderHex: string;
}

function getPdfPalette(preset?: ColorPreset): PdfPalette {
  switch (preset) {
    case 'cream':
      return {
        bg: hexToRgb('#F7F0DE'),
        text: hexToRgb('#14213D'),
        secondary: hexToRgb('#3B465C'),
        accent: hexToRgb('#0B5E58'),
        termBg: hexToRgb('#E2E9D5'),
        calloutBg: hexToRgb('#EFE5CD'),
        border: hexToRgb('#BDB090'),
        bgHex: '#F7F0DE',
        textHex: '#14213D',
        secondaryHex: '#3B465C',
        accentHex: '#0B5E58',
        termBgHex: '#E2E9D5',
        borderHex: '#BDB090',
      };
    case 'soft-yellow':
      return {
        bg: hexToRgb('#FBF5C9'),
        text: hexToRgb('#14213D'),
        secondary: hexToRgb('#2C3548'),
        accent: hexToRgb('#0A5650'),
        termBg: hexToRgb('#E8DE88'),
        calloutBg: hexToRgb('#F2E89D'),
        border: hexToRgb('#A7963E'),
        bgHex: '#FBF5C9',
        textHex: '#14213D',
        secondaryHex: '#2C3548',
        accentHex: '#0A5650',
        termBgHex: '#E8DE88',
        borderHex: '#A7963E',
      };
    case 'high-contrast-light':
      return {
        bg: hexToRgb('#FFFFFF'),
        text: hexToRgb('#000000'),
        secondary: hexToRgb('#14213D'),
        accent: hexToRgb('#064A44'),
        termBg: hexToRgb('#CCEAE5'),
        calloutBg: hexToRgb('#F0F2F5'),
        border: hexToRgb('#000000'),
        bgHex: '#FFFFFF',
        textHex: '#000000',
        secondaryHex: '#14213D',
        accentHex: '#064A44',
        termBgHex: '#CCEAE5',
        borderHex: '#000000',
      };
    case 'high-contrast-dark':
      return {
        bg: hexToRgb('#000000'),
        text: hexToRgb('#FFFFFF'),
        secondary: hexToRgb('#FEF08A'),
        accent: hexToRgb('#5EEAD4'),
        termBg: hexToRgb('#0A3D39'),
        calloutBg: hexToRgb('#161A22'),
        border: hexToRgb('#FACC15'),
        bgHex: '#000000',
        textHex: '#FFFFFF',
        secondaryHex: '#FEF08A',
        accentHex: '#5EEAD4',
        termBgHex: '#0A3D39',
        borderHex: '#FACC15',
      };
    default:
      return {
        bg: hexToRgb('#FAF8F4'),
        text: hexToRgb('#14213D'),
        secondary: hexToRgb('#43506B'),
        accent: hexToRgb('#0F766E'),
        termBg: hexToRgb('#D8EFEA'),
        calloutBg: hexToRgb('#EDF6F5'),
        border: hexToRgb('#D5CEC0'),
        bgHex: '#FAF8F4',
        textHex: '#14213D',
        secondaryHex: '#43506B',
        accentHex: '#0F766E',
        termBgHex: '#D8EFEA',
        borderHex: '#D5CEC0',
      };
  }
}

/**
 * Converts common math/typographic Unicode characters into crisp ASCII/WinAnsi
 * equivalents when needed for PDF metadata or non-Indic text wrapping.
 */
export function sanitizeForWinAnsi(input: string): string {
  return sanitizeLatinChunk(input, false).replace(/\s+/g, ' ').trim();
}

/**
 * Minimal ISO 32000-1 Tagged PDF builder that links page content streams
 * (BDC/EMC + MCID + optional logical-order ActualText) to a valid
 * StructTreeRoot / Document / H1 / H2 / P / L / LI / LBody hierarchy.
 */
class PdfTagger {
  private pdfDoc: PDFDocument;
  private docLang: string;
  private structTreeRootRef: PDFRef;
  private documentElemRef: PDFRef;
  private documentKids: PDFRef[] = [];
  private pageMcidRefs = new Map<number, PDFRef[]>();
  private pageIndexMap = new WeakMap<PDFPage, number>();

  constructor(pdfDoc: PDFDocument, documentTitle: string, lang: string) {
    this.pdfDoc = pdfDoc;
    this.docLang = lang;

    this.structTreeRootRef = pdfDoc.context.nextRef();
    this.documentElemRef = pdfDoc.context.nextRef();

    pdfDoc.catalog.set(PDFName.of('Lang'), PDFString.of(lang));
    pdfDoc.catalog.set(PDFName.of('MarkInfo'), pdfDoc.context.obj({ Marked: true }));
    pdfDoc.catalog.set(
      PDFName.of('ViewerPreferences'),
      pdfDoc.context.obj({ DisplayDocTitle: true })
    );
    pdfDoc.catalog.set(PDFName.of('StructTreeRoot'), this.structTreeRootRef);

    // Reserve document elem now; finalized in finalize()
    pdfDoc.context.assign(
      this.documentElemRef,
      pdfDoc.context.obj({
        Type: PDFName.of('StructElem'),
        S: PDFName.of('Document'),
        T: PDFHexString.fromText(documentTitle),
        Lang: PDFString.of(lang),
        P: this.structTreeRootRef,
        K: [],
      })
    );
  }

  registerPage(page: PDFPage, pageIndex: number): void {
    this.pageIndexMap.set(page, pageIndex);
    this.pageMcidRefs.set(pageIndex, []);
    page.node.set(PDFName.of('StructParents'), PDFNumber.of(pageIndex));
    page.node.set(PDFName.of('Tabs'), PDFName.of('S'));
  }

  beginArtifact(page: PDFPage): void {
    page.pushOperators(PDFOperator.of(PDFOperatorNames.BeginMarkedContent, [PDFName.of('Artifact')]));
  }

  endMarked(page: PDFPage): void {
    page.pushOperators(PDFOperator.of(PDFOperatorNames.EndMarkedContent));
  }

  createListContainer(): PDFRef {
    const listRef = this.pdfDoc.context.nextRef();
    this.pdfDoc.context.assign(
      listRef,
      this.pdfDoc.context.obj({
        Type: PDFName.of('StructElem'),
        S: PDFName.of('L'),
        P: this.documentElemRef,
        K: [],
      })
    );
    this.documentKids.push(listRef);
    return listRef;
  }

  beginListItemBody(page: PDFPage, listRef: PDFRef, actualText?: string): { mcid: number } {
    const pageIndex = this.pageIndexMap.get(page) ?? 0;
    const pageList = this.pageMcidRefs.get(pageIndex) ?? [];
    const mcid = pageList.length;

    const liRef = this.pdfDoc.context.nextRef();
    const lBodyRef = this.pdfDoc.context.nextRef();

    const lBodyDict = this.pdfDoc.context.obj({
      Type: PDFName.of('StructElem'),
      S: PDFName.of('LBody'),
      P: liRef,
      Pg: page.ref,
      K: PDFNumber.of(mcid),
    });
    if (actualText) {
      lBodyDict.set(PDFName.of('ActualText'), PDFHexString.fromText(actualText.normalize('NFC')));
    }
    this.pdfDoc.context.assign(lBodyRef, lBodyDict);

    this.pdfDoc.context.assign(
      liRef,
      this.pdfDoc.context.obj({
        Type: PDFName.of('StructElem'),
        S: PDFName.of('LI'),
        P: listRef,
        K: [lBodyRef],
      })
    );

    const listDict = this.pdfDoc.context.lookup(listRef);
    if (listDict && 'get' in listDict) {
      const kArr = (listDict as { get: (n: PDFName) => unknown }).get(PDFName.of('K'));
      if (kArr instanceof PDFArray) {
        kArr.push(liRef);
      }
    }

    pageList.push(lBodyRef);
    this.pageMcidRefs.set(pageIndex, pageList);

    const props = this.pdfDoc.context.obj({ MCID: PDFNumber.of(mcid) });
    if (actualText && ANY_INDIC_SCRIPT_RE.test(actualText)) {
      props.set(PDFName.of('ActualText'), PDFHexString.fromText(actualText.normalize('NFC')));
    }
    page.pushOperators(
      PDFOperator.of(PDFOperatorNames.BeginMarkedContentSequence, [
        PDFName.of('LBody'),
        props as unknown as PDFName,
      ])
    );

    return { mcid };
  }

  beginElement(
    page: PDFPage,
    tag: 'H1' | 'H2' | 'P' | 'Span',
    actualText?: string,
    lang?: string
  ): { mcid: number } {
    const pageIndex = this.pageIndexMap.get(page) ?? 0;
    const pageList = this.pageMcidRefs.get(pageIndex) ?? [];
    const mcid = pageList.length;

    const elemRef = this.pdfDoc.context.nextRef();
    const elemDict = this.pdfDoc.context.obj({
      Type: PDFName.of('StructElem'),
      S: PDFName.of(tag),
      P: this.documentElemRef,
      Pg: page.ref,
      K: PDFNumber.of(mcid),
    });
    if (actualText) {
      elemDict.set(PDFName.of('ActualText'), PDFHexString.fromText(actualText.normalize('NFC')));
    }
    if (lang && lang !== this.docLang) {
      elemDict.set(PDFName.of('Lang'), PDFString.of(lang));
    }

    this.pdfDoc.context.assign(elemRef, elemDict);
    this.documentKids.push(elemRef);

    pageList.push(elemRef);
    this.pageMcidRefs.set(pageIndex, pageList);

    const props = this.pdfDoc.context.obj({ MCID: PDFNumber.of(mcid) });
    if (actualText && ANY_INDIC_SCRIPT_RE.test(actualText)) {
      props.set(PDFName.of('ActualText'), PDFHexString.fromText(actualText.normalize('NFC')));
    }
    page.pushOperators(
      PDFOperator.of(PDFOperatorNames.BeginMarkedContentSequence, [
        PDFName.of(tag),
        props as unknown as PDFName,
      ])
    );

    return { mcid };
  }

  finalize(): void {
    const docDict = this.pdfDoc.context.lookup(this.documentElemRef);
    if (docDict && 'set' in docDict) {
      const kArr = this.pdfDoc.context.obj(this.documentKids);
      (docDict as { set: (n: PDFName, v: unknown) => void }).set(PDFName.of('K'), kArr);
    }

    const numsArr = this.pdfDoc.context.obj([]);
    const sortedPageIndexes = Array.from(this.pageMcidRefs.keys()).sort((a, b) => a - b);
    for (const idx of sortedPageIndexes) {
      const refs = this.pageMcidRefs.get(idx) || [];
      numsArr.push(PDFNumber.of(idx));
      numsArr.push(this.pdfDoc.context.obj(refs));
    }
    const parentTreeRef = this.pdfDoc.context.register(
      this.pdfDoc.context.obj({ Nums: numsArr })
    );

    const roleMapRef = this.pdfDoc.context.register(
      this.pdfDoc.context.obj({
        Title: PDFName.of('H1'),
        Section: PDFName.of('Sect'),
      })
    );

    this.pdfDoc.context.assign(
      this.structTreeRootRef,
      this.pdfDoc.context.obj({
        Type: PDFName.of('StructTreeRoot'),
        RoleMap: roleMapRef,
        ParentTree: parentTreeRef,
        ParentTreeNextKey: PDFNumber.of(sortedPageIndexes.length),
        K: [this.documentElemRef],
      })
    );
  }
}

interface StyledWord {
  text: string;
  bold: boolean;
  highlight: boolean;
  trailing?: string;
}

function tokenizeWithKeyTerms(
  text: string,
  keyTerms: string[],
  useNotoLatin: boolean
): StyledWord[] {
  const safe = sanitizeLatinChunk(text, useNotoLatin).replace(/\s+/g, ' ').trim();
  if (!safe) return [];
  const safeTerms = keyTerms.map((t) => sanitizeLatinChunk(t, useNotoLatin).replace(/\s+/g, ' ').trim());
  const segments = splitTextByKeyTerms(safe, safeTerms);
  const words: StyledWord[] = [];

  for (const seg of segments) {
    const rawParts = seg.text.split(/(\s+)/);
    for (const part of rawParts) {
      if (!part) continue;
      if (/^\s+$/.test(part)) continue;
      const startsWithSpace = seg.text.startsWith(' ');
      const isPurePunct = /^[,.;:!?)}\]]+$/.test(part);
      if (isPurePunct && !startsWithSpace && words.length > 0 && !seg.isTerm) {
        words[words.length - 1].trailing = (words[words.length - 1].trailing || '') + part;
        continue;
      }
      const matchLeadingPunct = !seg.isTerm ? part.match(/^([,.;:!?)}\]]+)(.*)$/) : null;
      if (matchLeadingPunct && !startsWithSpace && words.length > 0) {
        words[words.length - 1].trailing =
          (words[words.length - 1].trailing || '') + matchLeadingPunct[1];
        if (matchLeadingPunct[2]) {
          words.push({ text: matchLeadingPunct[2], bold: false, highlight: false });
        }
        continue;
      }
      words.push({
        text: part,
        bold: seg.isTerm,
        highlight: seg.isTerm,
      });
    }
  }
  return words;
}

function measureStyledWord(word: StyledWord, font: PDFFont, boldFont: PDFFont, size: number): number {
  const base = (word.bold ? boldFont : font).widthOfTextAtSize(word.text, size);
  const trail = word.trailing ? font.widthOfTextAtSize(word.trailing, size) : 0;
  return base + trail;
}

function wrapStyledWords(
  words: StyledWord[],
  font: PDFFont,
  boldFont: PDFFont,
  size: number,
  maxWidth: number,
  extraWordSpace: number
): StyledWord[][] {
  const lines: StyledWord[][] = [];
  let line: StyledWord[] = [];
  let lineWidth = 0;
  const baseSpaceW = font.widthOfTextAtSize(' ', size) + extraWordSpace;

  for (const word of words) {
    const wordW = measureStyledWord(word, font, boldFont, size);
    const needed = line.length === 0 ? wordW : baseSpaceW + wordW;
    if (line.length > 0 && lineWidth + needed > maxWidth) {
      lines.push(line);
      line = [word];
      lineWidth = wordW;
    } else {
      line.push(word);
      lineWidth += needed;
    }
  }
  if (line.length > 0) lines.push(line);
  return lines;
}

export interface PdfUiLabels {
  revisionSheet: string;
  keyIdeasToRemember: string;
  keyTermsTitle: string;
  keyFormulasTitle: string;
  definition: string;
  keyIdeas: string;
  example: string;
  formulas: string;
  preservedTerms: string;
  notesLabel: string;
  pageSingle: (p: number) => string;
  pageRange: (a: number, b: number) => string;
}

export function getLocalizedPdfLabels(lang: string, fitsOnePage = true): PdfUiLabels {
  switch (lang) {
    case 'ta-IN':
      return {
        revisionSheet: fitsOnePage ? 'ஒரு பக்க திருப்புதல் தாள்' : 'திருப்புதல் தாள்',
        keyIdeasToRemember: 'நினைவில் கொள்ள வேண்டிய முக்கிய கருத்துக்கள்',
        keyTermsTitle: 'முக்கிய கலைச்சொற்கள் (பக்க எண்களுடன்)',
        keyFormulasTitle: 'முக்கிய சூத்திரங்கள்',
        definition: 'வரையறை',
        keyIdeas: 'முக்கிய கருத்துக்கள்',
        example: 'எடுத்துக்காட்டு',
        formulas: 'சூத்திரங்கள்',
        preservedTerms: 'ஆங்கிலத் தேர்வுச் சொற்கள்',
        notesLabel: 'தமிழ் குறிப்புகள்',
        pageSingle: (p) => `பக்கம் ${p}`,
        pageRange: (a, b) => `பக்கங்கள் ${a}–${b}`,
      };
    case 'ml-IN':
      return {
        revisionSheet: fitsOnePage ? 'ഒരു പേജ് റിവിഷൻ ഷീറ്റ്' : 'റിവിഷൻ ഷീറ്റ്',
        keyIdeasToRemember: 'ഓർക്കേണ്ട പ്രധാന ആശയങ്ങൾ',
        keyTermsTitle: 'പ്രധാന പദങ്ങൾ (പേജ് നമ്പറുകൾ സഹിതം)',
        keyFormulasTitle: 'പ്രധാന സൂത്രവാക്യങ്ങൾ',
        definition: 'നിർവ്വചനം',
        keyIdeas: 'പ്രധാന ആശയങ്ങൾ',
        example: 'ഉദാഹരണം',
        formulas: 'സൂത്രവാക്യങ്ങൾ',
        preservedTerms: 'ഇംഗ്ലീഷ് പരീക്ഷാ പദങ്ങൾ',
        notesLabel: 'മലയാളം കുറിപ്പുകൾ',
        pageSingle: (p) => `പേജ് ${p}`,
        pageRange: (a, b) => `പേജുകൾ ${a}–${b}`,
      };
    case 'hi-IN':
      return {
        revisionSheet: fitsOnePage ? 'एक पृष्ठ पुनरावृत्ति पत्रक' : 'पुनरावृत्ति पत्रक',
        keyIdeasToRemember: 'याद रखने योग्य मुख्य विचार',
        keyTermsTitle: 'मुख्य शब्द (पृष्ठ संख्या सहित)',
        keyFormulasTitle: 'मुख्य सूत्र',
        definition: 'परिभाषा',
        keyIdeas: 'मुख्य विचार',
        example: 'उदाहरण',
        formulas: 'सूत्र',
        preservedTerms: 'अंग्रेज़ी परीक्षा शब्द',
        notesLabel: 'हिन्दी नोट्स',
        pageSingle: (p) => `पृष्ठ ${p}`,
        pageRange: (a, b) => `पृष्ठ ${a}–${b}`,
      };
    default:
      return {
        revisionSheet: fitsOnePage ? 'One-page revision sheet' : 'Revision sheet',
        keyIdeasToRemember: 'Key ideas to remember',
        keyTermsTitle: 'Key terms (with page numbers)',
        keyFormulasTitle: 'Key formulas',
        definition: 'Definition',
        keyIdeas: 'Key ideas',
        example: 'Example',
        formulas: 'Formulas',
        preservedTerms: 'Preserved terms',
        notesLabel: 'Grounded study summary',
        pageSingle: (p) => `Page ${p}`,
        pageRange: (a, b) => `Pages ${a}–${b}`,
      };
  }
}

export const UNREVIEWED_TRANSLATION_NOTICE = 'Machine-translated, not yet reviewed';

function formatSectionCitation(sec: { page: number; pageStart?: number; pageEnd?: number }): string {
  if (sec.pageStart && sec.pageEnd && sec.pageStart !== sec.pageEnd) {
    return `pp. ${sec.pageStart}–${sec.pageEnd}`;
  }
  return `p. ${sec.page}`;
}

function resolveTranslatedTermsList(
  englishTerms: Array<{ term: string; page: number }>,
  translatedSections?: TranslatedSection[],
  maxTerms = 10
): Array<{ label: string; page: number }> {
  const termMap = new Map<string, string>();
  if (translatedSections) {
    for (const sec of translatedSections) {
      for (const pt of sec.protectedTerms || []) {
        const key = pt.english.trim().toLowerCase();
        if (key && pt.translated && pt.translated.trim() && pt.translated.trim().toLowerCase() !== key) {
          termMap.set(key, `${pt.translated.trim()} (${pt.english.trim()})`);
        }
      }
    }
  }

  if (englishTerms.length > 0) {
    return englishTerms.slice(0, maxTerms).map((item) => {
      const mapped = termMap.get(item.term.trim().toLowerCase());
      return {
        label: mapped || item.term,
        page: item.page,
      };
    });
  }

  // Fallback when exported from TranslateTab without English section list
  const seen = new Set<string>();
  const collected: Array<{ label: string; page: number }> = [];
  for (const sec of translatedSections || []) {
    for (const pt of sec.protectedTerms || []) {
      const key = pt.english.trim().toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const label =
        pt.translated && pt.translated.trim().toLowerCase() !== key
          ? `${pt.translated.trim()} (${pt.english.trim()})`
          : pt.english.trim();
      collected.push({ label, page: sec.page });
      if (collected.length >= maxTerms) return collected;
    }
  }
  return collected;
}

/**
 * Generates an accessible, tagged, selectable-text PDF using pdf-lib + fontkit.
 * - Real StructTreeRoot (Document, H1, H2, P, L/LI/LBody), Lang, MarkInfo, DisplayDocTitle.
 * - Subset-embedded Noto Sans Latin + Indic TTF fonts (Tamil, Malayalam, Hindi) with
 *   logical-order ActualText so screen readers navigate and pronounce text accurately.
 * - Uses resolved chapter title instead of raw upload filenames.
 * - Enforces body text >= 12pt with line height >= 1.6 on every page.
 */
export async function buildSelectableNotesPdfBytes(params: {
  title: string;
  fileName?: string;
  outline?: ChapterOutlineItem[];
  sections: SimplifiedSection[];
  translatedSections?: TranslatedSection[];
  simplifiedSections?: DyslexiaSimplifiedResult['sections'];
  dyslexiaMode?: boolean;
  accessibilityPrefs?: AccessibilityPreferences;
  targetLanguage?: TargetLanguage | string;
  languageLabel?: string;
  translationReviewed?: boolean;
  fontLoader?: (url: string) => Promise<Uint8Array>;
}): Promise<Uint8Array> {
  const requestedLang = params.targetLanguage || 'en-IN';
  const langLabel = params.languageLabel || requestedLang;
  if (!(requestedLang in SUPPORTED_PDF_LANGUAGES)) {
    throw new PdfExportError(
      'unsupported_language',
      `PDF export is not supported for ${langLabel} yet. Switch to English, Tamil, Malayalam, or Hindi to download a PDF.`
    );
  }

  const fontConfig = SUPPORTED_PDF_LANGUAGES[requestedLang];
  const hasTranslated = Boolean(params.translatedSections && params.translatedSections.length > 0);
  if (requestedLang !== 'en-IN' && !hasTranslated) {
    throw new PdfExportError(
      'missing_translation',
      `${fontConfig?.label || langLabel} notes are not translated yet. Open the Translate tab to translate into ${fontConfig?.label || langLabel} first, then export the PDF.`
    );
  }

  const chapterTitle = resolveChapterTitle({
    title: params.title,
    fileName: params.fileName,
    outline: params.outline,
    sections: params.sections,
    translatedSections: params.translatedSections,
    targetLanguage: requestedLang,
  });

  const PAGE_W = 595.28; // A4 pt
  const PAGE_H = 841.89;
  const prefs = params.accessibilityPrefs;
  const isDyslexia = Boolean(params.dyslexiaMode);
  const palette = getPdfPalette(isDyslexia ? prefs?.colorPreset : 'default');

  // Strict >= 12pt body text and >= 1.6 line height across all modes
  const bodySize = isDyslexia
    ? Math.max(12, Math.min(14, (prefs?.fontSizePx ?? 19) * 0.68))
    : 12;
  const lineHeightMult = isDyslexia
    ? Math.max(1.6, Math.min(2.15, prefs?.lineHeight ?? 1.85))
    : 1.6;
  const lineStep = bodySize * lineHeightMult;
  const extraWordSpace = isDyslexia ? Math.max(0, (prefs?.wordSpacingEm ?? 0.08) * bodySize * 0.85) : 0;

  // Target ~60 characters per line in Dyslexia mode while keeping generous margins
  const desiredContentW = isDyslexia ? Math.min(PAGE_W - 88, bodySize * 0.56 * 60) : PAGE_W - 96;
  const contentW = Math.max(360, desiredContentW);
  const marginX = isDyslexia ? Math.round((PAGE_W - contentW) / 2) : 48;
  const topY = PAGE_H - 52;
  const bottomLimit = 58;

  const pdfDoc = await PDFDocument.create();
  pdfDoc.registerFontkit(fontkit);
  pdfDoc.setTitle(chapterTitle, { showInWindowTitleBar: true });
  pdfDoc.setLanguage(requestedLang);
  pdfDoc.setSubject(
    isDyslexia ? 'Accessible Dyslexia-Friendly Study Notes' : 'Accessible Study Notes'
  );
  pdfDoc.setCreator('LearnLens');

  const loader = params.fontLoader || defaultFetchFontBytes;

  // Embed Noto Sans Latin (for clean Unicode punctuation/symbols + zero substitute warnings)
  let regularFont: PDFFont;
  let boldFont: PDFFont;
  let useNotoLatin = false;
  try {
    const [latinRegBytes, latinBoldBytes] = await Promise.all([
      loader(LATIN_FONT_REGULAR_URL),
      loader(LATIN_FONT_BOLD_URL),
    ]);
    regularFont = await pdfDoc.embedFont(latinRegBytes, { subset: true });
    boldFont = await pdfDoc.embedFont(latinBoldBytes, { subset: true });
    useNotoLatin = true;
  } catch {
    regularFont = await pdfDoc.embedFont(StandardFonts.Helvetica);
    boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    useNotoLatin = false;
  }

  let indicRegularFont: PDFFont | null = null;
  let indicBoldFont: PDFFont | null = null;
  if (fontConfig) {
    try {
      const [regBytes, boldBytes] = await Promise.all([
        loader(fontConfig.regularUrl),
        loader(fontConfig.boldUrl),
      ]);
      // Always use subset: true with fontkit — verified to shape Tamil & Malayalam conjuncts cleanly
      indicRegularFont = await pdfDoc.embedFont(regBytes, { subset: true });
      indicBoldFont = await pdfDoc.embedFont(boldBytes, { subset: true });
    } catch (err) {
      throw new PdfExportError(
        'font_load_failed',
        `Could not load the ${fontConfig.label} PDF font (${err instanceof Error ? err.message : 'unknown error'}). Please try again.`
      );
    }
  }

  // Always check for Indic script even in metadata/titles
  const activeIndicRegex = fontConfig ? ANY_INDIC_SCRIPT_RE : null;
  const tagger = new PdfTagger(pdfDoc, chapterTitle, requestedLang);

  const measureMixed = (text: string, size: number, bold: boolean): number => {
    const runs = splitMixedScriptRuns(text, activeIndicRegex, useNotoLatin);
    let width = 0;
    for (const run of runs) {
      const font = run.useIndic
        ? (bold ? indicBoldFont : indicRegularFont) || (bold ? boldFont : regularFont)
        : bold
          ? boldFont
          : regularFont;
      width += font.widthOfTextAtSize(run.text, size);
    }
    return width;
  };

  const drawMixed = (
    page: PDFPage,
    text: string,
    x: number,
    y: number,
    size: number,
    bold: boolean,
    color: RGB
  ): number => {
    const runs = splitMixedScriptRuns(text, activeIndicRegex, useNotoLatin);
    let cursorX = x;
    for (const run of runs) {
      const font = run.useIndic
        ? (bold ? indicBoldFont : indicRegularFont) || (bold ? boldFont : regularFont)
        : bold
          ? boldFont
          : regularFont;
      page.drawText(run.text, { x: cursorX, y, size, font, color });
      cursorX += font.widthOfTextAtSize(run.text, size);
    }
    return cursorX - x;
  };

  const wrapMixedText = (text: string, size: number, bold: boolean, maxWidth: number): string[] => {
    const normalized = text.normalize('NFC').replace(/\s+/g, ' ').trim();
    if (!normalized) return [];
    const words = normalized.split(' ');
    const lines: string[] = [];
    let current = '';

    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (current && measureMixed(candidate, size, bold) > maxWidth) {
        lines.push(current);
        current = word;
      } else {
        current = candidate;
      }
    }
    if (current) lines.push(current);
    return lines;
  };

  const addStyledPage = (): { page: PDFPage; y: number; pageIndex: number } => {
    const pageIndex = pdfDoc.getPageCount();
    const page = pdfDoc.addPage([PAGE_W, PAGE_H]);
    tagger.registerPage(page, pageIndex);
    tagger.beginArtifact(page);
    page.drawRectangle({ x: 0, y: 0, width: PAGE_W, height: PAGE_H, color: palette.bg });
    tagger.endMarked(page);
    return { page, y: topY, pageIndex };
  };

  const drawStyledLine = (
    page: PDFPage,
    words: StyledWord[],
    startX: number,
    y: number,
    size: number,
    color: RGB
  ) => {
    const spaceW = regularFont.widthOfTextAtSize(' ', size) + extraWordSpace;
    let x = startX;
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      const f = w.bold ? boldFont : regularFont;
      const wordW = f.widthOfTextAtSize(w.text, size);
      if (w.highlight) {
        page.drawRectangle({
          x: x - 2,
          y: y - 2.5,
          width: wordW + 4,
          height: size + 4.5,
          color: palette.termBg,
        });
      }
      page.drawText(w.text, { x, y, size, font: f, color });
      x += wordW;
      if (w.trailing) {
        const trailW = regularFont.widthOfTextAtSize(w.trailing, size);
        page.drawText(w.trailing, { x, y, size, font: regularFont, color });
        x += trailW;
      }
      x += i < words.length - 1 ? spaceW : 0;
    }
  };

  // =========================================================================
  // PAGE 1: Dedicated One-Page Revision Sheet (H1 Chapter Title + H2 + Lists)
  // =========================================================================
  let rev = addStyledPage();
  let ry = rev.y;

  // Decorative accent bar (Artifact)
  tagger.beginArtifact(rev.page);
  rev.page.drawRectangle({
    x: marginX,
    y: ry - 34,
    width: 4,
    height: 42,
    color: palette.accent,
  });
  tagger.endMarked(rev.page);

  const isTranslatedPdf = Boolean(
    requestedLang !== 'en-IN' && params.translatedSections && params.translatedSections.length > 0
  );
  const sanitizedTranslatedForPdf =
    isTranslatedPdf && params.translatedSections
      ? validateTranslatedKeyIdeasForExport(params.translatedSections, requestedLang).sections
      : params.translatedSections;
  const sourceListForFit =
    isTranslatedPdf && sanitizedTranslatedForPdf
      ? sanitizedTranslatedForPdf.map((s) => ({
          heading: s.translatedTitle,
          summary: s.translatedKeyIdeas[0] || s.translatedDefinition,
          page: s.page,
        }))
      : params.simplifiedSections && params.simplifiedSections.length > 0
        ? params.simplifiedSections.map((s) => ({
            heading: normalizeSentenceCase(s.heading),
            summary: s.keyTakeaway || s.shortParagraphs[0] || '',
            page: s.page,
          }))
        : params.sections.map((s) => ({
            heading: normalizeSentenceCase(s.title),
            summary: s.key_ideas[0] || s.definition,
            page: s.page,
          }));
  const curatedKeyTermsForFit = extractDefinedKeyTerms(params.sections, 10);
  const formulaCountForFit = params.sections.reduce((acc, s) => acc + (s.equations?.length || 0), 0);
  const pdfRevisionFitsOnePage = estimateRevisionSheetFitsOnePage({
    takeaways: sourceListForFit,
    termCount: curatedKeyTermsForFit.length,
    formulaCount: Math.min(3, formulaCountForFit),
    isTranslated: isTranslatedPdf,
    hasUnreviewedBanner: requestedLang !== 'en-IN' && !params.translationReviewed,
    bodyPt: bodySize,
  });
  const uiLabels = getLocalizedPdfLabels(requestedLang, pdfRevisionFitsOnePage);
  tagger.beginElement(rev.page, 'P', uiLabels.revisionSheet);
  drawMixed(rev.page, uiLabels.revisionSheet, marginX + 14, ry - 2, 12, true, palette.accent);
  tagger.endMarked(rev.page);
  ry -= 24;

  // H1: Chapter Title (never raw filename)
  const titleLines = wrapMixedText(chapterTitle, 18, true, contentW - 18);
  tagger.beginElement(rev.page, 'H1', chapterTitle);
  for (const tl of titleLines.slice(0, 2)) {
    drawMixed(rev.page, tl, marginX + 14, ry, 18, true, palette.text);
    ry -= 24;
  }
  tagger.endMarked(rev.page);

  const pageSource =
    requestedLang !== 'en-IN' && params.translatedSections && params.translatedSections.length > 0
      ? params.translatedSections
      : params.sections;
  const pageNumbers = Array.from(new Set(pageSource.map((s) => s.page))).sort((a, b) => a - b);
  const rangeSummary =
    pageNumbers.length > 0
      ? pageNumbers.length === 1
        ? `Page ${pageNumbers[0]}`
        : `Pages ${pageNumbers[0]}-${pageNumbers[pageNumbers.length - 1]}`
      : 'Uploaded pages';
  const modeLabel =
    requestedLang !== 'en-IN'
      ? `${fontConfig?.label || langLabel} notes`
      : isDyslexia
        ? 'Dyslexia-friendly reading layout'
        : 'Grounded study summary';

  const subtitleText = `${rangeSummary}  |  ${modeLabel}`;
  ry -= 2;
  tagger.beginElement(rev.page, 'P', subtitleText);
  drawMixed(rev.page, subtitleText, marginX + 14, ry, 12, false, palette.secondary);
  tagger.endMarked(rev.page);
  ry -= 20;

  if (requestedLang !== 'en-IN' && !params.translationReviewed) {
    tagger.beginElement(rev.page, 'P', UNREVIEWED_TRANSLATION_NOTICE);
    rev.page.drawRectangle({
      x: marginX,
      y: ry - 18,
      width: contentW,
      height: 24,
      color: hexToRgb('#FEF7E6'),
      borderColor: hexToRgb('#D97706'),
      borderWidth: 0.75,
    });
    drawMixed(
      rev.page,
      UNREVIEWED_TRANSLATION_NOTICE,
      marginX + 10,
      ry - 10,
      11.5,
      true,
      hexToRgb('#7C3F00')
    );
    tagger.endMarked(rev.page);
    ry -= 32;
  }

  tagger.beginArtifact(rev.page);
  rev.page.drawLine({
    start: { x: marginX, y: ry },
    end: { x: marginX + contentW, y: ry },
    thickness: 0.75,
    color: palette.border,
  });
  tagger.endMarked(rev.page);
  ry -= 24;

  // H2: Key ideas to remember
  tagger.beginElement(rev.page, 'H2', uiLabels.keyIdeasToRemember);
  drawMixed(rev.page, uiLabels.keyIdeasToRemember, marginX, ry, 14, true, palette.accent);
  tagger.endMarked(rev.page);
  ry -= 22;

  const sourceList = sourceListForFit;
  const revListRef = tagger.createListContainer();
  const ensureRevisionSpace = (needed: number) => {
    if (ry - needed < 66) {
      rev = addStyledPage();
      ry = rev.y;
    }
  };
  let revPageCount = 1;
  const initialRevPage = rev.page;
  for (let i = 0; i < sourceList.length; i++) {
    const item = sourceList[i];
    const itemText = `${i + 1}. ${item.heading} (p. ${item.page}): ${item.summary}`;
    const headingLine = `${i + 1}. ${item.heading} (p. ${item.page})`;
    const hWrapped = wrapMixedText(headingLine, bodySize, true, contentW - 8);
    const fullSummary = replaceLatexInProse(item.summary.normalize('NFC').replace(/\s+/g, ' ').trim());
    const bLines = wrapMixedText(fullSummary, bodySize, false, contentW - 14);
    const blockHeight = (hWrapped.length + bLines.length) * lineStep + 6;
    ensureRevisionSpace(Math.min(blockHeight, lineStep * 3));
    if (rev.page !== initialRevPage) revPageCount = Math.max(revPageCount, 2);

    tagger.beginListItemBody(rev.page, revListRef, itemText);
    for (const hl of hWrapped) {
      ensureRevisionSpace(lineStep);
      drawMixed(rev.page, hl, marginX, ry, bodySize, true, palette.text);
      ry -= lineStep;
    }
    for (const bl of bLines) {
      ensureRevisionSpace(lineStep);
      drawMixed(rev.page, bl, marginX + 12, ry, bodySize, false, palette.secondary);
      ry -= lineStep;
    }
    tagger.endMarked(rev.page);
    ry -= 4;
  }

  // Key terms quick box — up to 10 key terms (keep all key ideas complete, never truncate terms)
  const curatedKeyTerms = curatedKeyTermsForFit;
  if (curatedKeyTerms.length > 0) {
    ensureRevisionSpace(64);
    if (rev.page !== initialRevPage) revPageCount = Math.max(revPageCount, 2);
    ry -= 6;
    tagger.beginElement(rev.page, 'H2', uiLabels.keyTermsTitle);
    drawMixed(rev.page, uiLabels.keyTermsTitle, marginX, ry, 13.5, true, palette.accent);
    tagger.endMarked(rev.page);
    ry -= 19;

    const termListRef = tagger.createListContainer();
    const colW = (contentW - 12) / 2;
    let col = 0;
    let startRowY = ry;
    for (const entry of curatedKeyTerms) {
      if (startRowY < 76) {
        rev = addStyledPage();
        revPageCount = Math.max(revPageCount, 2);
        startRowY = rev.y;
        col = 0;
      }
      const tx = marginX + col * (colW + 12);
      const label = `${entry.term} (p. ${entry.page})`;
      const safeLabel = sanitizeForWinAnsi(label);
      const labelW = Math.min(colW - 6, boldFont.widthOfTextAtSize(safeLabel, 10.5) + 8);
      tagger.beginListItemBody(rev.page, termListRef, label);
      rev.page.drawRectangle({
        x: tx,
        y: startRowY - 3,
        width: labelW,
        height: 17,
        color: palette.termBg,
      });
      drawMixed(rev.page, safeLabel, tx + 4, startRowY + 1, 10.5, true, palette.text);
      tagger.endMarked(rev.page);
      col = col === 0 ? 1 : 0;
      if (col === 0) startRowY -= 19;
    }
    ry = col === 1 ? startRowY - 21 : startRowY - 6;
  }

  // Formulas box — readable math + complete spoken form, never raw LaTeX or truncated text
  const formulas: Array<{ eq: string; spoken: string; page: number }> = [];
  for (const sec of params.sections) {
    for (const eq of sec.equations || []) {
      const readable = latexToReadableMath(eq);
      if (readable) {
        formulas.push({
          eq: readable,
          spoken: mathToSpokenText(readable, requestedLang),
          page: sec.page,
        });
      }
      if (formulas.length >= 3) break;
    }
    if (formulas.length >= 3) break;
  }

  if (formulas.length > 0) {
    ensureRevisionSpace(56);
    if (rev.page !== initialRevPage) revPageCount = Math.max(revPageCount, 2);
    const spokenLabel = getSpokenFormulaLabel(requestedLang);
    ry -= 4;
    tagger.beginElement(rev.page, 'H2', uiLabels.keyFormulasTitle);
    drawMixed(rev.page, uiLabels.keyFormulasTitle, marginX, ry, 13.5, true, palette.accent);
    tagger.endMarked(rev.page);
    ry -= 20;
    const fListRef = tagger.createListContainer();
    for (const f of formulas) {
      const line = `${f.eq} (p. ${f.page})`;
      const eqLines = wrapMixedText(line, bodySize, true, contentW - 8);
      const spokenLine = `${spokenLabel}: ${f.spoken}`;
      const spLines = wrapMixedText(spokenLine, 10.5, false, contentW - 14);
      ensureRevisionSpace(eqLines.length * lineStep * 0.85 + spLines.length * 14 + 4);
      if (rev.page !== initialRevPage) revPageCount = Math.max(revPageCount, 2);
      tagger.beginListItemBody(rev.page, fListRef, `${line}. ${spokenLine}`);
      for (const el of eqLines) {
        ensureRevisionSpace(lineStep * 0.85);
        drawMixed(rev.page, el, marginX + 6, ry, bodySize, true, palette.text);
        ry -= lineStep * 0.85;
      }
      for (const sl of spLines) {
        ensureRevisionSpace(14);
        drawMixed(rev.page, sl, marginX + 12, ry, 10.5, false, palette.secondary);
        ry -= 14;
      }
      tagger.endMarked(rev.page);
      ry -= 4;
    }
  }

  // =========================================================================
  // PAGES 2+: Full Study Notes (Tagged H2 / P / L-LI-LBody, >= 12pt / 1.6)
  // =========================================================================
  let current = addStyledPage();

  const ensureSpace = (needed: number) => {
    if (current.y - needed < bottomLimit) {
      current = addStyledPage();
    }
  };

  const drawHeading = (heading: string, pageNum: number) => {
    ensureSpace(58);
    const cleaned = cleanHeadingTitle(heading);
    const cleanHeading = isDyslexia ? normalizeSentenceCase(cleaned) : cleaned;
    const fullHeading = `${cleanHeading} (p. ${pageNum})`;
    const hLines = wrapMixedText(cleanHeading, 14.5, true, contentW - 60);
    tagger.beginElement(current.page, 'H2', fullHeading);
    for (let i = 0; i < hLines.length; i++) {
      if (i > 0 && current.y - 22 < bottomLimit) {
        tagger.endMarked(current.page);
        current = addStyledPage();
        tagger.beginElement(current.page, 'H2', hLines[i]);
      }
      drawMixed(current.page, hLines[i], marginX, current.y, 14.5, true, palette.accent);
      if (i === 0) {
        const cite = `(p. ${pageNum})`;
        const cw = boldFont.widthOfTextAtSize(cite, 10.5);
        current.page.drawText(cite, {
          x: marginX + contentW - cw,
          y: current.y + 1,
          size: 10.5,
          font: boldFont,
          color: palette.secondary,
        });
      }
      current.y -= 22;
    }
    tagger.endMarked(current.page);
    current.y -= 6;
  };

  const drawParagraph = (text: string, keyTerms: string[], label?: string) => {
    const chunks = isDyslexia ? chunkTextIntoShortParagraphs(text, 3) : [text];
    if (label) {
      ensureSpace(lineStep + 14);
      const labelText = isDyslexia ? normalizeSentenceCase(label) : label;
      tagger.beginElement(current.page, 'P', labelText);
      drawMixed(current.page, labelText, marginX, current.y, bodySize, true, palette.secondary);
      tagger.endMarked(current.page);
      current.y -= lineStep;
    }

    for (const chunk of chunks) {
      const words = tokenizeWithKeyTerms(chunk, isDyslexia ? keyTerms : [], useNotoLatin);
      if (words.length === 0) continue;
      const lines = wrapStyledWords(words, regularFont, boldFont, bodySize, contentW, extraWordSpace);
      ensureSpace(lineStep + 4);
      tagger.beginElement(current.page, 'P', chunk);
      for (const line of lines) {
        if (current.y - lineStep < bottomLimit) {
          tagger.endMarked(current.page);
          current = addStyledPage();
          tagger.beginElement(current.page, 'P', line.map((w) => w.text + (w.trailing || '')).join(' '));
        }
        drawStyledLine(current.page, line, marginX, current.y, bodySize, palette.text);
        current.y -= lineStep;
      }
      tagger.endMarked(current.page);
      current.y += lineStep * 0.2;
      current.y -= isDyslexia ? 10 : 6;
    }
  };

  const drawListItems = (items: string[], keyTerms: string[], label: string) => {
    if (items.length === 0) return;
    ensureSpace(lineStep + 14);
    tagger.beginElement(current.page, 'P', label);
    drawMixed(current.page, label, marginX, current.y, bodySize, true, palette.secondary);
    tagger.endMarked(current.page);
    current.y -= lineStep;

    const listRef = tagger.createListContainer();
    for (const item of items) {
      const words = tokenizeWithKeyTerms(`- ${item}`, isDyslexia ? keyTerms : [], useNotoLatin);
      if (words.length === 0) continue;
      const lines = wrapStyledWords(words, regularFont, boldFont, bodySize, contentW - 8, extraWordSpace);
      ensureSpace(lineStep + 4);
      tagger.beginListItemBody(current.page, listRef, item);
      for (const line of lines) {
        if (current.y - lineStep < bottomLimit) {
          tagger.endMarked(current.page);
          current = addStyledPage();
          tagger.beginListItemBody(
            current.page,
            listRef,
            line.map((w) => w.text + (w.trailing || '')).join(' ')
          );
        }
        drawStyledLine(current.page, line, marginX + 6, current.y, bodySize, palette.text);
        current.y -= lineStep;
      }
      tagger.endMarked(current.page);
      current.y -= 4;
    }
  };

  const drawMixedParagraph = (text: string, label?: string) => {
    const clean = text.normalize('NFC').replace(/\s+/g, ' ').trim();
    if (!clean) return;
    if (label) {
      ensureSpace(lineStep + 14);
      tagger.beginElement(current.page, 'P', label);
      drawMixed(current.page, label, marginX, current.y, bodySize, true, palette.secondary);
      tagger.endMarked(current.page);
      current.y -= lineStep;
    }
    const lines = wrapMixedText(clean, bodySize, false, contentW);
    ensureSpace(lineStep + 4);
    tagger.beginElement(current.page, 'P', clean);
    for (const line of lines) {
      if (current.y - lineStep < bottomLimit) {
        tagger.endMarked(current.page);
        current = addStyledPage();
        tagger.beginElement(current.page, 'P', line);
      }
      drawMixed(current.page, line, marginX, current.y, bodySize, false, palette.text);
      current.y -= lineStep;
    }
    tagger.endMarked(current.page);
    current.y += lineStep * 0.2;
    current.y -= 6;
  };

  const drawMixedListItems = (items: string[], label: string) => {
    if (items.length === 0) return;
    ensureSpace(lineStep + 14);
    tagger.beginElement(current.page, 'P', label);
    drawMixed(current.page, label, marginX, current.y, bodySize, true, palette.secondary);
    tagger.endMarked(current.page);
    current.y -= lineStep;

    const listRef = tagger.createListContainer();
    for (const raw of items) {
      const clean = raw.normalize('NFC').replace(/\s+/g, ' ').trim();
      if (!clean) continue;
      const lines = wrapMixedText(`- ${clean}`, bodySize, false, contentW - 8);
      ensureSpace(lineStep + 4);
      tagger.beginListItemBody(current.page, listRef, clean);
      for (const line of lines) {
        if (current.y - lineStep < bottomLimit) {
          tagger.endMarked(current.page);
          current = addStyledPage();
          tagger.beginListItemBody(current.page, listRef, line);
        }
        drawMixed(current.page, line, marginX + 6, current.y, bodySize, false, palette.text);
        current.y -= lineStep;
      }
      tagger.endMarked(current.page);
      current.y -= 4;
    }
  };

  if (requestedLang !== 'en-IN' && params.translatedSections && params.translatedSections.length > 0) {
    params.translatedSections.forEach((sec, idx) => {
      ensureSpace(64);
      const headingText = `${idx + 1}. ${sec.translatedTitle}`;
      const hLines = wrapMixedText(headingText, 14.5, true, contentW - 60);
      tagger.beginElement(current.page, 'H2', `${headingText} (p. ${sec.page})`);
      for (let i = 0; i < hLines.length; i++) {
        if (i > 0 && current.y - 22 < bottomLimit) {
          tagger.endMarked(current.page);
          current = addStyledPage();
          tagger.beginElement(current.page, 'H2', hLines[i]);
        }
        drawMixed(current.page, hLines[i], marginX, current.y, 14.5, true, palette.accent);
        if (i === 0) {
          const cite = `(p. ${sec.page})`;
          const cw = boldFont.widthOfTextAtSize(cite, 10.5);
          current.page.drawText(cite, {
            x: marginX + contentW - cw,
            y: current.y + 1,
            size: 10.5,
            font: boldFont,
            color: palette.secondary,
          });
        }
        current.y -= 22;
      }
      tagger.endMarked(current.page);

      if (sec.englishTitle) {
        tagger.beginElement(current.page, 'P', sec.englishTitle, 'en-IN');
        drawMixed(
          current.page,
          sec.englishTitle,
          marginX,
          current.y,
          11,
          false,
          palette.secondary
        );
        tagger.endMarked(current.page);
        current.y -= 18;
      }

      drawMixedParagraph(sec.translatedDefinition, 'Definition');
      drawMixedListItems(sec.translatedKeyIdeas, 'Key ideas');

      if (sec.translatedExample) {
        drawMixedParagraph(sec.translatedExample, 'Example');
      }

      if (sec.equations.length > 0) {
        const spokenLabel = getSpokenFormulaLabel(requestedLang);
        ensureSpace(lineStep + 14);
        tagger.beginElement(current.page, 'P', uiLabels.formulas);
        drawMixed(current.page, uiLabels.formulas, marginX, current.y, bodySize, true, palette.secondary);
        tagger.endMarked(current.page);
        current.y -= lineStep;
        const eqListRef = tagger.createListContainer();
        for (const eq of sec.equations) {
          const readableEq = latexToReadableMath(eq);
          if (!readableEq) continue;
          const spokenEq = `${spokenLabel}: ${mathToSpokenText(readableEq, requestedLang)}`;
          ensureSpace(lineStep + 18);
          tagger.beginListItemBody(current.page, eqListRef, `${readableEq}. ${spokenEq}`);
          for (const line of wrapMixedText(readableEq, bodySize, true, contentW - 10)) {
            if (current.y - lineStep < bottomLimit) {
              tagger.endMarked(current.page);
              current = addStyledPage();
              tagger.beginListItemBody(current.page, eqListRef, line);
            }
            drawMixed(current.page, line, marginX + 8, current.y, bodySize, true, palette.text);
            current.y -= lineStep;
          }
          for (const sl of wrapMixedText(spokenEq, 10.5, false, contentW - 16)) {
            if (current.y - 16 < bottomLimit) {
              tagger.endMarked(current.page);
              current = addStyledPage();
              tagger.beginListItemBody(current.page, eqListRef, sl);
            }
            drawMixed(current.page, sl, marginX + 12, current.y, 10.5, false, palette.secondary);
            current.y -= 15;
          }
          tagger.endMarked(current.page);
          current.y -= 4;
        }
        current.y -= 4;
      }

      current.y -= 8;
      tagger.beginArtifact(current.page);
      current.page.drawLine({
        start: { x: marginX, y: current.y },
        end: { x: marginX + contentW, y: current.y },
        thickness: 0.5,
        color: palette.border,
      });
      tagger.endMarked(current.page);
      current.y -= 18;
    });
  } else if (params.simplifiedSections && params.simplifiedSections.length > 0) {
    const termsByPage = new Map<number, string[]>();
    for (const s of params.sections) {
      const existing = termsByPage.get(s.page) || [];
      const filtered = filterSectionKeyTerms(s.technical_terms, curatedKeyTerms);
      termsByPage.set(s.page, Array.from(new Set([...existing, ...filtered])));
    }

    params.simplifiedSections.forEach((dSec, idx) => {
      const terms = termsByPage.get(dSec.page) || [];
      drawHeading(`${idx + 1}. ${dSec.heading}`, dSec.page);
      for (const p of dSec.shortParagraphs) {
        drawParagraph(p, terms);
      }
      if (dSec.practicalExample) {
        drawParagraph(dSec.practicalExample, terms, 'Everyday practical example');
      }
      if (dSec.keyTakeaway) {
        drawParagraph(dSec.keyTakeaway, terms, 'Key takeaway');
      }
      current.y -= 10;
      tagger.beginArtifact(current.page);
      current.page.drawLine({
        start: { x: marginX, y: current.y },
        end: { x: marginX + contentW, y: current.y },
        thickness: 0.5,
        color: palette.border,
      });
      tagger.endMarked(current.page);
      current.y -= 18;
    });
  } else {
    params.sections.forEach((sec, idx) => {
      const secTerms = filterSectionKeyTerms(sec.technical_terms, curatedKeyTerms);
      drawHeading(`${idx + 1}. ${sec.title}`, sec.page);
      drawParagraph(sec.definition, secTerms, 'Definition');
      drawListItems(sec.key_ideas, secTerms, 'Key ideas');

      if (sec.example) {
        drawParagraph(sec.example, secTerms, sec.exampleLabel || 'Source example');
      }

      if (sec.equations.length > 0) {
        const spokenLabel = getSpokenFormulaLabel(requestedLang);
        ensureSpace(lineStep + 14);
        tagger.beginElement(current.page, 'P', 'Formulas');
        drawMixed(current.page, 'Formulas', marginX, current.y, bodySize, true, palette.secondary);
        tagger.endMarked(current.page);
        current.y -= lineStep;
        const eqListRef = tagger.createListContainer();
        for (const eq of sec.equations) {
          const readableEq = latexToReadableMath(eq);
          if (!readableEq) continue;
          const spokenEq = `${spokenLabel}: ${mathToSpokenText(readableEq, requestedLang)}`;
          ensureSpace(lineStep + 18);
          tagger.beginListItemBody(current.page, eqListRef, `${readableEq}. ${spokenEq}`);
          for (const line of wrapMixedText(readableEq, bodySize, true, contentW - 10)) {
            if (current.y - lineStep < bottomLimit) {
              tagger.endMarked(current.page);
              current = addStyledPage();
              tagger.beginListItemBody(current.page, eqListRef, line);
            }
            drawMixed(current.page, line, marginX + 8, current.y, bodySize, true, palette.text);
            current.y -= lineStep;
          }
          for (const sl of wrapMixedText(spokenEq, 10.5, false, contentW - 16)) {
            if (current.y - 16 < bottomLimit) {
              tagger.endMarked(current.page);
              current = addStyledPage();
              tagger.beginListItemBody(current.page, eqListRef, sl);
            }
            drawMixed(current.page, sl, marginX + 12, current.y, 10.5, false, palette.secondary);
            current.y -= 15;
          }
          tagger.endMarked(current.page);
          current.y -= 4;
        }
        current.y -= 4;
      }

      if (sec.supportingQuote) {
        drawParagraph(
          `"${sec.supportingQuote}" (verified on p. ${sec.page})`,
          [],
          'Source quote'
        );
      }

      current.y -= 8;
      tagger.beginArtifact(current.page);
      current.page.drawLine({
        start: { x: marginX, y: current.y },
        end: { x: marginX + contentW, y: current.y },
        thickness: 0.5,
        color: palette.border,
      });
      tagger.endMarked(current.page);
      current.y -= 18;
    });
  }

  // Footers marked as Artifact across all pages
  const pages = pdfDoc.getPages();
  const total = pages.length;
  const footerRevLabel = pdfRevisionFitsOnePage && revPageCount === 1 ? 'One-page revision sheet' : 'Revision sheet';
  pages.forEach((p, idx) => {
    const footerText =
      idx === 0
        ? `LearnLens  |  ${footerRevLabel}  |  Page 1 of ${total}`
        : `LearnLens  |  Page ${idx + 1} of ${total}`;
    tagger.beginArtifact(p);
    p.drawText(footerText, {
      x: marginX,
      y: 28,
      size: 9,
      font: regularFont,
      color: palette.secondary,
    });
    tagger.endMarked(p);
  });

  tagger.finalize();
  return pdfDoc.save();
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface NotesExportParams {
  title: string;
  fileName?: string;
  outline?: ChapterOutlineItem[];
  sections: SimplifiedSection[];
  translatedSections?: TranslatedSection[];
  simplifiedSections?: DyslexiaSimplifiedResult['sections'];
  dyslexiaMode?: boolean;
  accessibilityPrefs?: AccessibilityPreferences;
  targetLanguage?: TargetLanguage | string;
  languageLabel?: string;
  translationReviewed?: boolean;
  glossaryConflicts?: GlossaryConflict[];
}

/**
 * Shared semantic HTML body builder used by both native browser print-to-PDF
 * (for Indic scripts with proper HarfBuzz/CoreText/DirectWrite shaping) and
 * the standalone Accessible HTML download.
 */
export function buildPrintableNotesMarkup(params: NotesExportParams): {
  chapterTitle: string;
  lang: string;
  markup: string;
  glossaryConflicts: GlossaryConflict[];
} {
  const requestedLang = params.targetLanguage || 'en-IN';
  const isTranslated = Boolean(
    requestedLang !== 'en-IN' && params.translatedSections && params.translatedSections.length > 0
  );
  const isDyslexia = Boolean(params.dyslexiaMode);

  const audited =
    isTranslated && params.translatedSections
      ? auditAndNormalizeTranslatedSections(params.translatedSections, requestedLang)
      : { sections: params.translatedSections || [], conflicts: [] as GlossaryConflict[] };
  const validated = isTranslated
    ? validateTranslatedKeyIdeasForExport(audited.sections, requestedLang)
    : { sections: audited.sections, incompleteItems: [] as IncompleteTranslationEntry[] };
  const normalizedTranslatedSections = validated.sections;
  const glossaryConflicts =
    audited.conflicts.length > 0 ? audited.conflicts : params.glossaryConflicts || [];

  const chapterTitle = resolveChapterTitle({
    title: params.title,
    fileName: params.fileName,
    outline: params.outline,
    sections: params.sections,
    translatedSections: isTranslated ? normalizedTranslatedSections : params.translatedSections,
    targetLanguage: requestedLang,
  });

  const pageSource = isTranslated ? normalizedTranslatedSections : params.sections;
  const pageNumbers = Array.from(new Set(pageSource.map((s) => s.page))).sort((a, b) => a - b);

  const englishCuratedTerms = extractDefinedKeyTerms(params.sections, 10);
  const resolvedTerms = isTranslated
    ? resolveTranslatedTermsList(englishCuratedTerms, normalizedTranslatedSections, 10)
    : englishCuratedTerms.map((t) => ({ label: t.term, page: t.page }));

  // NEVER truncate or drop key ideas: include every section's complete translated sentence(s).
  const revisionTakeaways = isTranslated
    ? normalizedTranslatedSections.map((s) => ({
        heading: cleanHeadingTitle(s.translatedTitle),
        englishHeading: cleanHeadingTitle(s.englishTitle),
        summary: replaceLatexInProse(String(s.translatedKeyIdeas[0] || s.translatedDefinition || '')).trim(),
        cite: formatSectionCitation(s),
      }))
    : params.simplifiedSections && params.simplifiedSections.length > 0
      ? params.simplifiedSections.map((s) => {
          const cleaned = cleanHeadingTitle(s.heading);
          return {
            heading: isDyslexia ? normalizeSentenceCase(cleaned) : cleaned,
            englishHeading: '',
            summary: replaceLatexInProse(String(s.keyTakeaway || s.shortParagraphs[0] || '')).trim(),
            cite: `p. ${s.page}`,
          };
        })
      : params.sections.map((s) => {
          const cleaned = cleanHeadingTitle(s.title);
          return {
            heading: isDyslexia ? normalizeSentenceCase(cleaned) : cleaned,
            englishHeading: '',
            summary: replaceLatexInProse(String(s.key_ideas[0] || s.definition || '')).trim(),
            cite: `p. ${s.page}`,
          };
        });

  const renderFormulaListItemHtml = (rawEq: string, pageNum?: number): string => {
    const info = buildAccessibleFormulaHtml(rawEq, requestedLang);
    if (!info.display) return '';
    const citeHtml = pageNum ? ` <span class="ll-print-cite">(p. ${pageNum})</span>` : '';
    return `<li class="ll-print-formula-item"><strong class="ll-print-formula-display">${info.mathml}</strong>${citeHtml}<br /><span class="ll-print-formula-spoken">${escapeHtml(info.label)}: ${escapeHtml(info.spoken)}</span></li>`;
  };

  const formulas: Array<{ eq: string; page: number }> = [];
  for (const s of pageSource) {
    for (const eq of s.equations || []) {
      const readable = latexToReadableMath(eq);
      if (readable) formulas.push({ eq: readable, page: s.page });
      if (formulas.length >= 3) break;
    }
    if (formulas.length >= 3) break;
  }

  const fitsOnePage = estimateRevisionSheetFitsOnePage({
    takeaways: revisionTakeaways,
    termCount: resolvedTerms.length,
    formulaCount: formulas.length,
    isTranslated,
    hasUnreviewedBanner: isTranslated && !params.translationReviewed,
    bodyPt: 12,
  });
  const labels = getLocalizedPdfLabels(requestedLang, fitsOnePage);
  const rangeSummary =
    pageNumbers.length > 0
      ? pageNumbers.length === 1
        ? labels.pageSingle(pageNumbers[0])
        : labels.pageRange(pageNumbers[0], pageNumbers[pageNumbers.length - 1])
      : '';

  const unreviewedBanner =
    isTranslated && !params.translationReviewed
      ? `<p class="ll-print-notice" lang="en-IN" role="note">${escapeHtml(UNREVIEWED_TRANSLATION_NOTICE)}</p>`
      : '';

  const revisionSheetHtml = `
    <section class="ll-print-sheet" aria-labelledby="ll-rev-title">
      <div class="ll-print-header">
        <p class="ll-print-kicker">${escapeHtml(labels.revisionSheet)}</p>
        <h1 id="ll-rev-title">${escapeHtml(chapterTitle)}</h1>
        <p class="ll-print-meta">${escapeHtml([rangeSummary, isTranslated ? labels.notesLabel : params.languageLabel || labels.notesLabel].filter(Boolean).join(' · '))}</p>
      </div>
      ${unreviewedBanner}
      <h2>${escapeHtml(labels.keyIdeasToRemember)}</h2>
      <ol>
        ${revisionTakeaways
          .map(
            (item) =>
              `<li><strong>${escapeHtml(replaceLatexInProse(item.heading))}</strong>${item.englishHeading && item.englishHeading.toLowerCase() !== item.heading.toLowerCase() ? ` <span lang="en-IN">(${escapeHtml(item.englishHeading)})</span>` : ''} <span class="ll-print-cite">(${escapeHtml(item.cite)})</span><br />${escapeHtml(replaceLatexInProse(item.summary))}</li>`
          )
          .join('\n')}
      </ol>
      ${
        resolvedTerms.length > 0
          ? `<h2>${escapeHtml(labels.keyTermsTitle)}</h2>
      <ul class="ll-print-terms-grid">
        ${resolvedTerms.map((t) => `<li><strong>${escapeHtml(t.label)}</strong> <span class="ll-print-cite">(p. ${t.page})</span></li>`).join('\n')}
      </ul>`
          : ''
      }
      ${
        formulas.length > 0
          ? `<h2>${escapeHtml(labels.keyFormulasTitle)}</h2>
      <ul class="ll-print-formula-list">
        ${formulas.map((f) => renderFormulaListItemHtml(f.eq, f.page)).join('\n')}
      </ul>`
          : ''
      }
    </section>
  `;

  let sectionsHtml = '';
  if (isTranslated) {
    sectionsHtml = normalizedTranslatedSections
      .map((sec, idx) => {
        const cite = formatSectionCitation(sec);
        const preservedLine = (sec.protectedTerms || [])
          .map((t) =>
            t.translated && t.translated.trim().toLowerCase() !== t.english.trim().toLowerCase()
              ? `${t.translated.trim()} (${t.english.trim()})`
              : t.english.trim()
          )
          .join(' · ');
        const engSub = cleanHeadingTitle(sec.englishTitle);
        return `<section class="ll-print-section" aria-labelledby="ll-sec-${idx + 1}">
          <h2 id="ll-sec-${idx + 1}">${idx + 1}. ${escapeHtml(cleanHeadingTitle(sec.translatedTitle))} <span class="ll-print-cite">(${escapeHtml(cite)})</span></h2>
          ${engSub ? `<p lang="en-IN" class="ll-print-en-sub">${escapeHtml(engSub)}</p>` : ''}
          <h3>${escapeHtml(labels.definition)}</h3>
          <p>${escapeHtml(replaceLatexInProse(sec.translatedDefinition))}</p>
          ${sec.translatedKeyIdeas.length > 0 ? `<h3>${escapeHtml(labels.keyIdeas)}</h3><ul>${sec.translatedKeyIdeas.map((k) => `<li>${escapeHtml(replaceLatexInProse(k))}</li>`).join('')}</ul>` : ''}
          ${sec.translatedExample ? `<h3>${escapeHtml(labels.example)}</h3><p>${escapeHtml(replaceLatexInProse(sec.translatedExample))}</p>` : ''}
          ${sec.equations.length > 0 ? `<h3>${escapeHtml(labels.formulas)}</h3><ul class="ll-print-formula-list">${sec.equations.map((eq) => renderFormulaListItemHtml(eq)).join('')}</ul>` : ''}
          ${preservedLine ? `<p class="ll-print-terms-line"><strong>${escapeHtml(labels.preservedTerms)}:</strong> ${escapeHtml(preservedLine)}</p>` : ''}
        </section>`;
      })
      .join('\n');
  } else if (params.simplifiedSections && params.simplifiedSections.length > 0) {
    sectionsHtml = params.simplifiedSections
      .map((dSec, idx) => {
        const cleaned = cleanHeadingTitle(dSec.heading);
        return `<section class="ll-print-section" aria-labelledby="ll-sec-${idx + 1}">
          <h2 id="ll-sec-${idx + 1}">${idx + 1}. ${escapeHtml(isDyslexia ? normalizeSentenceCase(cleaned) : cleaned)} <span class="ll-print-cite">(p. ${dSec.page})</span></h2>
          ${dSec.shortParagraphs.map((p) => `<p>${escapeHtml(replaceLatexInProse(p))}</p>`).join('\n')}
          ${dSec.practicalExample ? `<h3>Everyday practical example</h3><p>${escapeHtml(replaceLatexInProse(dSec.practicalExample))}</p>` : ''}
          ${dSec.keyTakeaway ? `<p><strong>Key takeaway:</strong> ${escapeHtml(replaceLatexInProse(dSec.keyTakeaway))}</p>` : ''}
        </section>`;
      })
      .join('\n');
  } else {
    sectionsHtml = params.sections
      .map((sec, idx) => {
        const cleaned = cleanHeadingTitle(sec.title);
        return `<section class="ll-print-section" aria-labelledby="ll-sec-${idx + 1}">
          <h2 id="ll-sec-${idx + 1}">${idx + 1}. ${escapeHtml(isDyslexia ? normalizeSentenceCase(cleaned) : cleaned)} <span class="ll-print-cite">(p. ${sec.page})</span></h2>
          <h3>${escapeHtml(labels.definition)}</h3>
          <p>${escapeHtml(replaceLatexInProse(sec.definition))}</p>
          ${sec.key_ideas.length > 0 ? `<h3>${escapeHtml(labels.keyIdeas)}</h3><ul>${sec.key_ideas.map((k) => `<li>${escapeHtml(replaceLatexInProse(k))}</li>`).join('')}</ul>` : ''}
          ${sec.example ? `<h3>${escapeHtml(sec.exampleLabel || 'Source example')}</h3><p>${escapeHtml(replaceLatexInProse(sec.example))}</p>` : ''}
          ${sec.equations.length > 0 ? `<h3>${escapeHtml(labels.formulas)}</h3><ul class="ll-print-formula-list">${sec.equations.map((eq) => renderFormulaListItemHtml(eq)).join('')}</ul>` : ''}
          ${sec.supportingQuote ? `<h3>Source quote</h3><blockquote><p>${escapeHtml(replaceLatexInProse(sec.supportingQuote))} (verified on p. ${sec.page})</p></blockquote>` : ''}
        </section>`;
      })
      .join('\n');
  }

  return {
    chapterTitle,
    lang: requestedLang,
    markup: `${revisionSheetHtml}\n${sectionsHtml}`,
    glossaryConflicts,
  };
}

export type PdfExportResult =
  | {
      mode: 'downloaded';
      message: string;
      fileName: string;
    }
  | {
      mode: 'printed_tab';
      message: string;
      fileName: string;
    }
  | {
      mode: 'fallback_html';
      message: string;
      fileName: string;
    };

export interface PrintableHtmlOptions {
  embeddedFontCss?: string;
  embeddedFontFamily?: string | null;
  fontWarning?: string;
  autoPrint?: boolean;
  includePrintToolbar?: boolean;
}

/**
 * Generates a self-contained semantic HTML document suitable for both
 * standalone print-to-PDF (with embedded base64 Noto Sans Indic fonts,
 * print toolbar, and auto window.print()) and Accessible HTML downloads.
 */
export function buildPrintableNotesHtml(
  params: NotesExportParams,
  options: PrintableHtmlOptions = {}
): string {
  const requestedLang = params.targetLanguage || 'en-IN';
  const isDyslexia = Boolean(params.dyslexiaMode);
  const palette = getPdfPalette(isDyslexia ? params.accessibilityPrefs?.colorPreset : 'default');
  const lineHeight = isDyslexia
    ? Math.max(1.6, Math.min(1.85, params.accessibilityPrefs?.lineHeight ?? 1.7))
    : 1.6;
  const { chapterTitle, markup } = buildPrintableNotesMarkup(params);
  const {
    embeddedFontCss = '',
    embeddedFontFamily = null,
    fontWarning = '',
    autoPrint = false,
    includePrintToolbar = false,
  } = options;

  const fontStack = embeddedFontFamily
    ? `"${embeddedFontFamily}", "Noto Sans Tamil", "Noto Sans Malayalam", "Noto Sans Devanagari", "Inter", "Noto Sans", system-ui, sans-serif`
    : `"Noto Sans Tamil", "Noto Sans Malayalam", "Noto Sans Devanagari", "Inter", "Noto Sans", system-ui, sans-serif`;

  const toolbarHtml = includePrintToolbar
    ? `<div class="ll-print-toolbar no-print" role="region" aria-label="Print actions">
    <div class="ll-print-toolbar-inner">
      <div class="ll-print-toolbar-copy">
        <strong>Print or save these notes as PDF</strong>
        <span>If the print dialog does not open automatically, click the button or press Ctrl+P (Cmd+P on Mac) and choose <em>Save as PDF</em>.</span>
        ${fontWarning ? `<span class="ll-print-font-warn" role="note">${escapeHtml(fontWarning)}</span>` : ''}
        <span id="ll-print-status" class="ll-print-status" role="status" aria-live="polite"></span>
      </div>
      <button type="button" id="ll-print-btn" class="ll-print-btn">Print / Save as PDF</button>
    </div>
  </div>`
    : '';

  const printScript = includePrintToolbar
    ? `<script>
    (function () {
      var btn = document.getElementById('ll-print-btn');
      var status = document.getElementById('ll-print-status');
      var embeddedFamily = ${JSON.stringify(embeddedFontFamily || '')};

      function setStatus(msg) {
        if (status) status.textContent = msg;
      }

      function runPrint(manual) {
        try {
          window.print();
          if (!manual) {
            setStatus('Print dialog opened. Choose "Save as PDF" as the destination.');
          }
        } catch (err) {
          setStatus('Automatic print was blocked. Click "Print / Save as PDF" above or press Ctrl+P, then choose Save as PDF.');
        }
      }

      if (btn) {
        btn.addEventListener('click', function () {
          runPrint(true);
        });
      }

      if (${autoPrint ? 'true' : 'false'}) {
        window.addEventListener('load', function () {
          var waits = [];
          if (document.fonts && typeof document.fonts.load === 'function') {
            if (embeddedFamily) {
              waits.push(document.fonts.load('400 12pt "' + embeddedFamily + '"').catch(function () {}));
              waits.push(document.fonts.load('700 12pt "' + embeddedFamily + '"').catch(function () {}));
            }
            if (document.fonts.ready) {
              waits.push(document.fonts.ready.catch(function () {}));
            }
          }
          var readyPromise = waits.length ? Promise.all(waits) : Promise.resolve();
          var timeoutPromise = new Promise(function (resolve) { setTimeout(resolve, 1500); });
          Promise.race([readyPromise, timeoutPromise]).then(function () {
            setTimeout(function () { runPrint(false); }, 120);
          });
        });
      }
    })();
  </script>`
    : '';

  return `<!doctype html>
<html lang="${escapeHtml(requestedLang)}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(chapterTitle)}</title>
  <style>
    ${embeddedFontCss}
    @page { size: A4; margin: 0; }
    * { box-sizing: border-box; }
    body {
      background: ${palette.bgHex};
      color: ${palette.textHex};
      font-family: ${fontStack};
      font-size: ${isDyslexia ? '12.5pt' : '11.5pt'};
      line-height: ${lineHeight};
      margin: 0;
      padding: ${includePrintToolbar ? '0 0 2rem' : '1.5rem 1.25rem'};
    }
    .ll-print-toolbar {
      position: sticky;
      top: 0;
      z-index: 10;
      background: #14213d;
      color: #ffffff;
      padding: 0.75rem 1.25rem;
      margin-bottom: 1rem;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.16);
    }
    .ll-print-toolbar-inner {
      max-width: ${isDyslexia ? '68ch' : '74ch'};
      margin: 0 auto;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem 1.25rem;
    }
    .ll-print-toolbar-copy {
      display: flex;
      flex-direction: column;
      gap: 0.2rem;
      font-size: 14px;
      line-height: 1.4;
      flex: 1 1 260px;
    }
    .ll-print-font-warn {
      color: #fde68a;
      font-weight: 600;
    }
    .ll-print-status {
      color: #99f6e4;
      font-size: 13px;
    }
    .ll-print-btn {
      appearance: none;
      border: 2px solid #ffffff;
      background: #0f766e;
      color: #ffffff;
      font: 700 15px/1.2 "Inter", system-ui, sans-serif;
      min-height: 44px;
      padding: 0.6rem 1.15rem;
      border-radius: 10px;
      cursor: pointer;
      white-space: nowrap;
    }
    .ll-print-btn:hover { background: #115e59; }
    .ll-print-btn:focus-visible { outline: 3px solid #99f6e4; outline-offset: 2px; }
    .ll-print-frame {
      width: 100%;
      border-collapse: collapse;
      border: 0;
    }
    .ll-print-frame td {
      padding: 0;
      border: 0;
      vertical-align: top;
    }
    .ll-page-spacer-top,
    .ll-page-spacer-bot {
      display: none;
    }
    main { max-width: ${isDyslexia ? '60ch' : '68ch'}; margin: 0 auto; padding: ${includePrintToolbar ? '0 1.25rem' : '0'}; }
    .ll-print-header { border-left: 4px solid ${palette.accentHex}; padding-left: 0.75rem; margin-bottom: 0.45rem; }
    .ll-print-kicker { color: ${palette.accentHex}; font-weight: 700; font-size: 0.86em; margin: 0 0 0.1rem; }
    .ll-print-meta, .ll-print-en-sub { color: ${palette.secondaryHex}; font-size: 0.85em; margin: 0 0 0.15rem; }
    .ll-print-notice { padding: 0.35rem 0.6rem; margin: 0.3rem 0 0.35rem; border: 1px solid #d97706; background: #fef7e6; color: #7c3f00; border-radius: 0.3rem; font-weight: 600; font-size: 0.88em; }
    h1 { font-size: 1.5em; line-height: 1.25; margin: 0 0 0.15rem; color: ${palette.textHex}; }
    h2 { font-size: 1.15em; line-height: 1.28; margin: 0.65rem 0 0.2rem; color: ${palette.accentHex}; border-bottom: 1px solid ${palette.borderHex}; padding-bottom: 0.1rem; }
    h3 { font-size: 0.92em; margin: 0.32rem 0 0.08rem; color: ${palette.secondaryHex}; }
    p { margin: 0 0 0.2rem; text-align: left; }
    li { margin: 0 0 0.12rem; text-align: left; }
    ul, ol { margin: 0.1rem 0 0.28rem; padding-left: 1.2rem; }
    .ll-print-terms-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.22rem 0.45rem; list-style: none; padding-left: 0; }
    .ll-print-terms-grid li { background: ${palette.termBgHex}; padding: 0.18rem 0.45rem; border-radius: 0.28rem; margin: 0; font-size: 0.9em; }
    .ll-print-formula-list { list-style: none; padding-left: 0; margin: 0.18rem 0 0.3rem; }
    .ll-print-formula-item { padding: 0.2rem 0.5rem; margin: 0 0 0.2rem; border-left: 3px solid ${palette.accentHex}; background: ${palette.termBgHex}40; border-radius: 0.2rem; break-inside: avoid; page-break-inside: avoid; }
    .ll-print-formula-display { font-size: 1em; color: ${palette.textHex}; }
    .ll-print-formula-spoken { font-size: 0.84em; color: ${palette.secondaryHex}; }
    .ll-print-terms-line { font-size: 0.88em; margin-top: 0.2rem; }
    .ll-print-cite { font-size: 0.82em; color: ${palette.secondaryHex}; font-weight: 700; }
    .skip-link { position: absolute; left: -9999px; }
    .skip-link:focus { position: static; display: inline-block; padding: 0.5rem 0.75rem; background: ${palette.termBgHex}; color: ${palette.textHex}; }
    @media print {
      .no-print, .ll-print-toolbar, .skip-link { display: none !important; }
      html, body {
        background: #ffffff !important;
        color: #111111 !important;
        margin: 0 !important;
        padding: 0 !important;
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
      }
      .ll-page-spacer-top { display: table-row; height: 9mm; }
      .ll-page-spacer-bot { display: table-row; height: 9mm; }
      .ll-print-frame > tbody > tr > td { padding: 0 10mm; }
      main { max-width: none !important; margin: 0 !important; padding: 0 !important; }
      body, p, li { line-height: ${lineHeight} !important; }
      h1 { font-size: 16pt; }
      h2 { font-size: 12pt; margin: 6.5pt 0 2pt; break-after: avoid; page-break-after: avoid; }
      h3 { font-size: 9.8pt; margin: 3pt 0 0.8pt; break-after: avoid; page-break-after: avoid; }
      .ll-print-en-sub { display: inline-block; margin: 0 0 1pt 0; font-size: 9pt; }
      p { margin: 0 0 1.8pt; }
      li { margin: 0 0 1pt; }
      ul, ol { margin: 1pt 0 2.5pt; }
      .ll-print-sheet { break-after: page; page-break-after: always; }
      .ll-print-sheet .ll-print-header { margin-bottom: 3pt; }
      .ll-print-sheet h1 { font-size: 14.5pt; line-height: 1.2; margin: 0 0 1pt; }
      .ll-print-sheet h2 { font-size: 11.2pt; margin: 4.5pt 0 1.5pt; padding-bottom: 0.5pt; }
      .ll-print-sheet .ll-print-notice { padding: 2pt 5pt; margin: 2pt 0; font-size: 9pt; }
      .ll-print-sheet ol { margin: 1pt 0 2pt; padding-left: 1.1rem; }
      .ll-print-sheet ol li { margin: 0 0 1.5pt; break-inside: avoid; page-break-inside: avoid; }
      .ll-print-sheet .ll-print-terms-grid { gap: 1.8pt 4pt; margin: 1.5pt 0 2pt; }
      .ll-print-sheet .ll-print-terms-grid li { padding: 1.5pt 4pt; font-size: 9.5pt; line-height: 1.35; }
      .ll-print-sheet .ll-print-formula-list { margin: 1.5pt 0 1pt; }
      .ll-print-sheet .ll-print-formula-item { padding: 1.8pt 5pt; margin: 0 0 1.8pt; }
      .ll-print-sheet .ll-print-formula-spoken { font-size: 9pt; line-height: 1.35; }
      .ll-print-section { margin-bottom: 5.5pt; break-inside: auto; page-break-inside: auto; }
      .ll-print-notice, .ll-print-formula-item, .ll-print-terms-grid li { break-inside: avoid; page-break-inside: avoid; }
    }
  </style>
</head>
<body>
  <a class="skip-link" href="#main">Skip to study notes</a>
  ${toolbarHtml}
  <table class="ll-print-frame" role="presentation">
    <thead><tr class="ll-page-spacer-top" aria-hidden="true"><td></td></tr></thead>
    <tbody>
      <tr>
        <td>
          <main id="main">
            ${markup}
          </main>
        </td>
      </tr>
    </tbody>
    <tfoot><tr class="ll-page-spacer-bot" aria-hidden="true"><td></td></tr></tfoot>
  </table>
  ${printScript}
</body>
</html>`;
}

/**
 * Generates a fully semantic, screen-reader-friendly HTML document with
 * proper lang, title, translated one-page revision sheet, H1/H2 headings,
 * lists, page citations, >= 12pt body text, and 1.6+ line height.
 */
export function buildAccessibleNotesHtml(params: NotesExportParams): string {
  return buildPrintableNotesHtml(params);
}

function buildSafeExportBaseName(chapterTitle: string, requestedLang: string): string {
  const langSuffix = requestedLang !== 'en-IN' ? `_${requestedLang}` : '';
  return (
    `${chapterTitle}_notes${langSuffix}`
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'study_notes'
  );
}

/**
 * Generates print-ready standalone HTML (with embedded Noto Sans Tamil/Malayalam/
 * Devanagari base64 fonts and print stylesheet) as a Blob and opens it in a NEW
 * tab via window.open so it works even when the app runs inside a sandboxed frame.
 * If the new tab is blocked, automatically downloads the exact same HTML file
 * with clear instructions to open it and press Ctrl+P → Save as PDF.
 */
export async function printStudyNotesAsPdf(
  params: NotesExportParams,
  options?: { fontLoader?: (url: string) => Promise<Uint8Array> }
): Promise<PdfExportResult> {
  const requestedLang = params.targetLanguage || 'en-IN';
  const langLabel = params.languageLabel || SUPPORTED_PDF_LANGUAGES[requestedLang]?.label || requestedLang;
  if (!(requestedLang in SUPPORTED_PDF_LANGUAGES)) {
    throw new PdfExportError(
      'unsupported_language',
      `PDF export is not supported for ${langLabel} yet. Please select English, Tamil, Malayalam, or Hindi.`
    );
  }
  const hasTranslated = Boolean(params.translatedSections && params.translatedSections.length > 0);
  if (requestedLang !== 'en-IN' && !hasTranslated) {
    throw new PdfExportError(
      'missing_translation',
      `${SUPPORTED_PDF_LANGUAGES[requestedLang]?.label || langLabel} notes are not translated yet. Open the Translate tab to translate into ${SUPPORTED_PDF_LANGUAGES[requestedLang]?.label || langLabel} first, then download the PDF.`
    );
  }

  const chapterTitle = resolveChapterTitle({
    title: params.title,
    fileName: params.fileName,
    outline: params.outline,
    sections: params.sections,
    translatedSections: params.translatedSections,
    targetLanguage: requestedLang,
  });

  let embeddedFontCss = '';
  let embeddedFontFamily: string | null = null;
  let fontWarning = '';
  try {
    const loaded = await buildEmbeddedFontCss(requestedLang, options?.fontLoader);
    embeddedFontCss = loaded.css;
    embeddedFontFamily = loaded.family;
  } catch {
    fontWarning = `Could not embed the ${langLabel} font file, so your device's ${langLabel} font will be used instead.`;
  }

  const html = buildPrintableNotesHtml(
    { ...params, title: chapterTitle },
    {
      embeddedFontCss,
      embeddedFontFamily,
      fontWarning,
      autoPrint: true,
      includePrintToolbar: true,
    }
  );
  const safeBaseName = buildSafeExportBaseName(chapterTitle, requestedLang);
  const htmlFileName = `${safeBaseName}.html`;
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const blobUrl = URL.createObjectURL(blob);

  let openedWindow: Window | null = null;
  try {
    // Do NOT pass "noopener" in features here because browsers always return null
    // when noopener is specified, making popup-block detection impossible.
    openedWindow = window.open(blobUrl, '_blank');
  } catch {
    openedWindow = null;
  }

  if (openedWindow) {
    try {
      openedWindow.opener = null;
    } catch {
      // Ignore cross-origin/sandbox opener restrictions
    }
    setTimeout(() => URL.revokeObjectURL(blobUrl), 5 * 60 * 1000);
    return {
      mode: 'printed_tab',
      fileName: htmlFileName,
      message:
        `Opened your ${langLabel} notes in a new tab with the print dialog. If it does not open automatically, click "Print / Save as PDF" in the new tab (or press Ctrl+P) and choose Save as PDF.` +
        (fontWarning ? ` ${fontWarning}` : ''),
    };
  }

  // New tab was blocked (or failed inside a sandboxed preview frame):
  // automatically download the exact same self-contained printable HTML file.
  URL.revokeObjectURL(blobUrl);
  triggerBlobDownload(blob, htmlFileName);
  return {
    mode: 'fallback_html',
    fileName: htmlFileName,
    message:
      `Your browser blocked the new print tab, so we downloaded "${htmlFileName}" instead. Open this file and press Ctrl+P, then choose Save as PDF.` +
      (fontWarning ? ` ${fontWarning}` : ''),
  };
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadStudyNotesPdf(
  params: NotesExportParams
): Promise<PdfExportResult> {
  const requestedLang = params.targetLanguage || 'en-IN';
  const langLabel = params.languageLabel || SUPPORTED_PDF_LANGUAGES[requestedLang]?.label || requestedLang;
  if (!(requestedLang in SUPPORTED_PDF_LANGUAGES)) {
    throw new PdfExportError(
      'unsupported_language',
      `PDF export is not supported for ${langLabel} yet. Please select English, Tamil, Malayalam, or Hindi.`
    );
  }
  if (requestedLang !== 'en-IN' && (!params.translatedSections || params.translatedSections.length === 0)) {
    throw new PdfExportError(
      'missing_translation',
      `${SUPPORTED_PDF_LANGUAGES[requestedLang]?.label || langLabel} notes are not translated yet. Open the Translate tab to translate into ${SUPPORTED_PDF_LANGUAGES[requestedLang]?.label || langLabel} first, then download the PDF.`
    );
  }

  // For Indic scripts (Tamil, Malayalam, Hindi), generate a self-contained print-ready
  // HTML Blob with embedded Noto Sans fonts and open it in a new tab (with automatic
  // HTML download fallback if blocked).
  if (requestedLang !== 'en-IN' && typeof window !== 'undefined') {
    return printStudyNotesAsPdf(params);
  }

  const chapterTitle = resolveChapterTitle({
    title: params.title,
    fileName: params.fileName,
    outline: params.outline,
    sections: params.sections,
    translatedSections: params.translatedSections,
    targetLanguage: requestedLang,
  });
  const pdfBytes = await buildSelectableNotesPdfBytes({
    title: chapterTitle,
    fileName: params.fileName,
    outline: params.outline,
    sections: params.sections,
    translatedSections: params.translatedSections,
    simplifiedSections: params.simplifiedSections,
    dyslexiaMode: params.dyslexiaMode,
    accessibilityPrefs: params.accessibilityPrefs,
    targetLanguage: requestedLang,
    languageLabel: params.languageLabel,
    translationReviewed: params.translationReviewed,
  });
  const safeName = buildSafeExportBaseName(chapterTitle, requestedLang);
  const fileName = `${safeName}.pdf`;
  triggerBlobDownload(
    new Blob([new Uint8Array(pdfBytes)], { type: 'application/pdf' }),
    fileName
  );
  return {
    mode: 'downloaded',
    fileName,
    message: `Downloaded "${fileName}" as a selectable, tagged PDF.`,
  };
}

export function downloadAccessibleNotesHtml(
  params: NotesExportParams
): { fileName: string; message: string } {
  const requestedLang = params.targetLanguage || 'en-IN';
  if (!(requestedLang in SUPPORTED_PDF_LANGUAGES)) {
    throw new PdfExportError(
      'unsupported_language',
      `Export is not supported for ${params.languageLabel || requestedLang} yet. Please select English, Tamil, Malayalam, or Hindi.`
    );
  }
  const hasTranslated = Boolean(params.translatedSections && params.translatedSections.length > 0);
  if (requestedLang !== 'en-IN' && !hasTranslated) {
    throw new PdfExportError(
      'missing_translation',
      `${params.languageLabel || requestedLang} notes are not translated yet. Open the Translate tab first, then download.`
    );
  }
  const chapterTitle = resolveChapterTitle({
    title: params.title,
    fileName: params.fileName,
    outline: params.outline,
    sections: params.sections,
    translatedSections: params.translatedSections,
    targetLanguage: requestedLang,
  });
  const html = buildAccessibleNotesHtml({ ...params, title: chapterTitle });
  const safeName = buildSafeExportBaseName(chapterTitle, requestedLang);
  const fileName = `${safeName}.html`;
  triggerBlobDownload(new Blob([html], { type: 'text/html;charset=utf-8' }), fileName);
  return {
    fileName,
    message: `Downloaded "${fileName}". Open it in any browser or screen reader; press Ctrl+P and choose Save as PDF if you need a PDF copy.`,
  };
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.replace(/\s+/g, ' ').trim().split(' ');
  const lines: string[] = [];
  let current = '';

  for (const w of words) {
    const test = current ? `${current} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = w;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
}

async function renderBlocksToUnicodePdf(params: {
  title: string;
  subtitle: string;
  blocks: Array<{ heading?: string; body: string[]; meta?: string }>;
  fileName: string;
}): Promise<void> {
  const PAGE_W = 1240;
  const PAGE_H = 1754;
  const MARGIN = 88;
  const MAX_W = PAGE_W - MARGIN * 2;
  const BOTTOM_LIMIT = PAGE_H - MARGIN;

  const canvases: HTMLCanvasElement[] = [];

  const createPageCanvas = (pageIndex: number) => {
    const canvas = document.createElement('canvas');
    canvas.width = PAGE_W;
    canvas.height = PAGE_H;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, PAGE_W, PAGE_H);

    if (pageIndex === 0) {
      ctx.fillStyle = '#0F766E';
      ctx.fillRect(MARGIN, 56, 8, 58);
      ctx.fillStyle = '#14213D';
      ctx.font =
        'bold 34px "Inter", "Noto Sans Tamil", "Noto Sans Malayalam", "Noto Sans Devanagari", "Noto Sans Telugu", "Noto Sans Kannada", sans-serif';
      ctx.fillText(params.title.slice(0, 68), MARGIN + 24, 90);
      ctx.fillStyle = '#475569';
      ctx.font = '20px "Inter", sans-serif';
      ctx.fillText(params.subtitle, MARGIN + 24, 122);
    }

    ctx.fillStyle = '#64748B';
    ctx.font = '18px "Inter", sans-serif';
    ctx.fillText(`LearnLens · Page ${pageIndex + 1}`, MARGIN, PAGE_H - 38);

    canvases.push(canvas);
    return { canvas, ctx, y: pageIndex === 0 ? 175 : 92 };
  };

  let page = createPageCanvas(0);

  const ensureSpace = (needed: number) => {
    if (page.y + needed > BOTTOM_LIMIT) {
      page = createPageCanvas(canvases.length);
    }
  };

  for (const block of params.blocks) {
    if (block.heading) {
      ensureSpace(72);
      page.ctx.fillStyle = '#0F766E';
      page.ctx.font =
        'bold 25px "Inter", "Noto Sans Tamil", "Noto Sans Malayalam", "Noto Sans Devanagari", "Noto Sans Telugu", "Noto Sans Kannada", sans-serif';
      const hLines = wrapCanvasText(page.ctx, block.heading, MAX_W);
      for (const hl of hLines) {
        ensureSpace(34);
        page.ctx.fillText(hl, MARGIN, page.y);
        page.y += 34;
      }
    }

    if (block.meta) {
      ensureSpace(28);
      page.ctx.fillStyle = '#475569';
      page.ctx.font = '19px "Inter", sans-serif';
      page.ctx.fillText(block.meta, MARGIN, page.y);
      page.y += 28;
    }

    page.ctx.fillStyle = '#14213D';
    page.ctx.font =
      '22px "Inter", "Noto Sans Tamil", "Noto Sans Malayalam", "Noto Sans Devanagari", "Noto Sans Telugu", "Noto Sans Kannada", sans-serif';

    for (const para of block.body) {
      const lines = wrapCanvasText(page.ctx, para, MAX_W);
      for (const line of lines) {
        ensureSpace(31);
        page.ctx.fillText(line, MARGIN, page.y);
        page.y += 31;
      }
      page.y += 10;
    }

    page.y += 18;
  }

  const pdfDoc = await PDFDocument.create();
  for (const canvas of canvases) {
    const pngDataUrl = canvas.toDataURL('image/png');
    const pngBytes = await fetch(pngDataUrl).then((r) => r.arrayBuffer());
    const pngImage = await pdfDoc.embedPng(pngBytes);
    const pdfPage = pdfDoc.addPage([595.28, 841.89]);
    pdfPage.drawImage(pngImage, {
      x: 0,
      y: 0,
      width: 595.28,
      height: 841.89,
    });
  }

  const pdfBytes = await pdfDoc.save();
  const safeName = params.fileName.replace(/[^a-zA-Z0-9_-]+/g, '_');
  triggerBlobDownload(
    new Blob([new Uint8Array(pdfBytes)], { type: 'application/pdf' }),
    `${safeName}.pdf`
  );
}

export function buildAccessibleMindMapOutline(mindmap: MindMapResult): string {
  const nodeMap = new Map(mindmap.nodes.map((n) => [n.id, n]));
  const children = new Map<string, Array<{ targetId: string; label: string }>>();
  for (const e of mindmap.edges) {
    const arr = children.get(e.source) || [];
    arr.push({ targetId: e.target, label: e.label });
    children.set(e.source, arr);
  }

  const lines: string[] = [];
  const visited = new Set<string>();
  const walk = (id: string, depth: number, rel?: string) => {
    if (visited.has(id)) return;
    visited.add(id);
    const n = nodeMap.get(id);
    if (!n) return;
    const indent = '  '.repeat(depth);
    lines.push(`${indent}- ${rel ? `[${rel}] ` : ''}${n.label} (Page ${n.page}): ${n.summary}`);
    for (const c of children.get(id) || []) {
      walk(c.targetId, depth + 1, c.label);
    }
  };

  walk(mindmap.rootId, 0);
  return lines.join('\n');
}

export async function downloadMindMapPdf(title: string, mindmap: MindMapResult): Promise<void> {
  const blocks = mindmap.nodes.map((n) => ({
    heading: `${n.label} (Page ${n.page})`,
    body: [n.summary],
  }));

  await renderBlocksToUnicodePdf({
    title: `${title} — Concept Mind Map`,
    subtitle: `${mindmap.nodes.length} concepts · ${mindmap.edges.length} connections`,
    blocks,
    fileName: `${title}_mindmap`,
  });
}

export function downloadMindMapTextOutline(title: string, mindmap: MindMapResult): void {
  const text = `${title} — Accessible Concept Outline\n\n${buildAccessibleMindMapOutline(mindmap)}\n`;
  const safeName = `${title}_mindmap_outline`.replace(/[^a-zA-Z0-9_-]+/g, '_');
  triggerBlobDownload(new Blob([text], { type: 'text/plain;charset=utf-8' }), `${safeName}.txt`);
}

export function downloadMindMapImage(mindmap: MindMapResult, title: string): void {
  const width = 1400;
  const height = Math.max(760, mindmap.nodes.length * 95 + 160);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#FAF8F4';
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = '#14213D';
  ctx.font = 'bold 28px "Inter", "Noto Sans Tamil", "Noto Sans Malayalam", sans-serif';
  ctx.fillText(`${title} — Concept Map`, 48, 56);

  const byLevel = new Map<number, typeof mindmap.nodes>();
  for (const n of mindmap.nodes) {
    const arr = byLevel.get(n.level) || [];
    arr.push(n);
    byLevel.set(n.level, arr);
  }

  const coords = new Map<string, { x: number; y: number }>();
  const levels = Array.from(byLevel.keys()).sort((a, b) => a - b);
  levels.forEach((lvl, lvlIdx) => {
    const items = byLevel.get(lvl) || [];
    const y = 130 + lvlIdx * Math.max(150, Math.floor((height - 200) / Math.max(1, levels.length)));
    const stepX = (width - 120) / Math.max(1, items.length);
    items.forEach((item, idx) => {
      coords.set(item.id, {
        x: 60 + stepX * idx + stepX / 2,
        y,
      });
    });
  });

  ctx.strokeStyle = '#64748B';
  ctx.lineWidth = 2;
  for (const e of mindmap.edges) {
    const s = coords.get(e.source);
    const t = coords.get(e.target);
    if (!s || !t) continue;
    ctx.beginPath();
    ctx.moveTo(s.x, s.y + 24);
    ctx.lineTo(t.x, t.y - 24);
    ctx.stroke();
  }

  for (const n of mindmap.nodes) {
    const pos = coords.get(n.id);
    if (!pos) continue;
    const isRoot = n.id === mindmap.rootId;
    const boxW = 240;
    const boxH = 54;
    ctx.fillStyle = isRoot ? '#0F766E' : '#FFFFFF';
    ctx.strokeStyle = '#0F766E';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(pos.x - boxW / 2, pos.y - boxH / 2, boxW, boxH, 12);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = isRoot ? '#FFFFFF' : '#14213D';
    ctx.font = 'bold 14px "Inter", "Noto Sans Tamil", "Noto Sans Malayalam", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${n.label.slice(0, 26)} (p.${n.page})`, pos.x, pos.y + 5);
  }

  canvas.toBlob((blob) => {
    if (!blob) return;
    const safeName = `${title}_mindmap`.replace(/[^a-zA-Z0-9_-]+/g, '_');
    triggerBlobDownload(blob, `${safeName}.png`);
  }, 'image/png');
}
