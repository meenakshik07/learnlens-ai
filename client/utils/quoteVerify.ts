import type { ExtractedPage, SimplifiedSection } from '../types';

export function normalizeForQuoteMatch(text: string): string {
  return text
    .replace(/\uFB01/g, 'fi')
    .replace(/\uFB02/g, 'fl')
    .toLowerCase()
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/-\s+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeAlphaNumericTokens(text: string): string {
  return normalizeForQuoteMatch(text)
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function doesQuoteExistOnPage(quote: string, page: ExtractedPage): boolean {
  const normQuote = normalizeForQuoteMatch(quote);
  const alphaQuote = normalizeAlphaNumericTokens(quote);
  const wordCount = alphaQuote ? alphaQuote.split(' ').length : 0;

  if (normQuote.length < 12 || wordCount < 3) {
    return false;
  }

  const combined = [page.text, page.diagramDescription || ''].filter(Boolean).join('\n');
  if (normalizeForQuoteMatch(combined).includes(normQuote)) {
    return true;
  }
  const alphaPage = normalizeAlphaNumericTokens(combined);
  return alphaQuote.length >= 12 && alphaPage.includes(alphaQuote);
}

export function isVerbatimExampleInPages(example: string, pages: Iterable<ExtractedPage>): boolean {
  const trimmed = example.trim();
  if (!trimmed || /^not specified in/i.test(trimmed)) {
    return false;
  }
  const normEx = normalizeForQuoteMatch(trimmed);
  const alphaEx = normalizeAlphaNumericTokens(trimmed);
  const words = alphaEx ? alphaEx.split(' ') : [];
  if (normEx.length < 12 || words.length < 3) {
    return false;
  }

  for (const page of pages) {
    const combined = [page.text, page.diagramDescription || ''].filter(Boolean).join('\n');
    if (normalizeForQuoteMatch(combined).includes(normEx)) {
      return true;
    }
  }
  return false;
}

export function isNoteVerifiedForRange(
  section: SimplifiedSection,
  pageMap: Map<number, ExtractedPage>,
  rangeStart: number,
  rangeEnd: number
): boolean {
  if (!Number.isInteger(section.page) || section.page < rangeStart || section.page > rangeEnd) {
    return false;
  }
  const targetPage = pageMap.get(section.page);
  if (!targetPage) return false;
  if (!section.supportingQuote || !section.supportingQuote.trim()) return false;
  return doesQuoteExistOnPage(section.supportingQuote, targetPage);
}
