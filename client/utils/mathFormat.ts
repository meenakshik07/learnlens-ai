import {
  latexToReadableMath,
  mathToSpokenText,
  replaceLatexInProse,
} from '../../shared/mathDisplay';

const SUPERSCRIPT_CHAR_MAP: Record<string, string> = {
  '0': '⁰',
  '1': '¹',
  '2': '²',
  '3': '³',
  '4': '⁴',
  '5': '⁵',
  '6': '⁶',
  '7': '⁷',
  '8': '⁸',
  '9': '⁹',
  '+': '⁺',
  '-': '⁻',
  '−': '⁻',
};

const REVERSE_SUPERSCRIPT_MAP: Record<string, string> = {
  '⁰': '0',
  '¹': '1',
  '²': '2',
  '³': '3',
  '⁴': '4',
  '⁵': '5',
  '⁶': '6',
  '⁷': '7',
  '⁸': '8',
  '⁹': '9',
  '⁺': '+',
  '⁻': '-',
};

const SUBSCRIPT_CHAR_MAP: Record<string, string> = {
  '0': '₀',
  '1': '₁',
  '2': '₂',
  '3': '₃',
  '4': '₄',
  '5': '₅',
  '6': '₆',
  '7': '₇',
  '8': '₈',
  '9': '₉',
};

const REVERSE_SUBSCRIPT_MAP: Record<string, string> = {
  '₀': '0',
  '₁': '1',
  '₂': '2',
  '₃': '3',
  '₄': '4',
  '₅': '5',
  '₆': '6',
  '₇': '7',
  '₈': '8',
  '₉': '9',
};

const UNIT_SPOKEN_NAMES: Record<string, { singular: string; plural: string }> = {
  C: { singular: 'coulomb', plural: 'coulombs' },
  N: { singular: 'newton', plural: 'newtons' },
  V: { singular: 'volt', plural: 'volts' },
  A: { singular: 'ampere', plural: 'amperes' },
  J: { singular: 'joule', plural: 'joules' },
  F: { singular: 'farad', plural: 'farads' },
  W: { singular: 'watt', plural: 'watts' },
  Ω: { singular: 'ohm', plural: 'ohms' },
  Hz: { singular: 'hertz', plural: 'hertz' },
  m: { singular: 'meter', plural: 'meters' },
  cm: { singular: 'centimeter', plural: 'centimeters' },
  mm: { singular: 'millimeter', plural: 'millimeters' },
  km: { singular: 'kilometer', plural: 'kilometers' },
  kg: { singular: 'kilogram', plural: 'kilograms' },
  g: { singular: 'gram', plural: 'grams' },
  s: { singular: 'second', plural: 'seconds' },
  eV: { singular: 'electron volt', plural: 'electron volts' },
  μC: { singular: 'microcoulomb', plural: 'microcoulombs' },
  uC: { singular: 'microcoulomb', plural: 'microcoulombs' },
  nC: { singular: 'nanocoulomb', plural: 'nanocoulombs' },
  pC: { singular: 'picocoulomb', plural: 'picocoulombs' },
  μF: { singular: 'microfarad', plural: 'microfarads' },
  pF: { singular: 'picofarad', plural: 'picofarads' },
  nF: { singular: 'nanofarad', plural: 'nanofarads' },
};

export function toUnicodeSuperscript(exp: string): string {
  return exp
    .trim()
    .split('')
    .map((ch) => SUPERSCRIPT_CHAR_MAP[ch] ?? ch)
    .join('');
}

export function fromUnicodeSuperscript(sup: string): string {
  return sup
    .split('')
    .map((ch) => REVERSE_SUPERSCRIPT_MAP[ch] ?? ch)
    .join('');
}

export function fromUnicodeSubscript(sub: string): string {
  return sub
    .split('')
    .map((ch) => REVERSE_SUBSCRIPT_MAP[ch] ?? ch)
    .join('');
}

export function normalizeLatexForKatex(formula: string): string {
  const trimmed = formula
    .trim()
    .replace(/^\$\$([\s\S]+)\$\$$/, '$1')
    .replace(/^\$([\s\S]+)\$$/, '$1')
    .trim();

  let out = trimmed
    .replace(/([⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻ⁿⁱ]+)/g, (_m, sup: string) => `^{${fromUnicodeSuperscript(sup).replace('ⁿ', 'n').replace('ⁱ', 'i')}}`)
    .replace(/([₀₁₂₃₄₅₆₇₈₉ₙ]+)/g, (_m, sub: string) => `_{${fromUnicodeSubscript(sub).replace('ₙ', 'n')}}`)
    .replace(/…/g, '\\dots ')
    .replace(/×/g, '\\times ')
    .replace(/(\d+(?:\.\d+)?)\s*\*\s*(10\b)/g, '$1 \\times $2')
    .replace(/(\d+(?:\.\d+)?)\s+[xX]\s+(10\b)/g, '$1 \\times $2');

  if (
    /1\.602192?\s*\\times\s*10\^\{?-19\}?/.test(out) &&
    !/1\.602192?\s*\\times\s*10\^\{?-19\}?\s*(?:\\text\{?\s*C\}?|\\mathrm\{?\s*C\}?|C\b)/.test(out)
  ) {
    out = out.replace(/(1\.602192?\s*\\times\s*10\^\{?-19\}?)/, '$1\\text{ C}');
  }
  if (
    /1\.6\s*\\times\s*10\^\{?-19\}?/.test(out) &&
    !/1\.6\s*\\times\s*10\^\{?-19\}?\s*(?:\\text\{?\s*C\}?|\\mathrm\{?\s*C\}?|C\b)/.test(out)
  ) {
    out = out.replace(/(1\.6\s*\\times\s*10\^\{?-19\}?)/, '$1\\text{ C}');
  }
  return out;
}

/**
 * Formats scientific notation, powers, and common Greek/operator symbols cleanly
 * using Unicode × and superscripts (e.g. 1.602192 × 10⁻¹⁹ C).
 */
export function formatScientificText(input: string): string {
  const out = String(input || '');
  if (!out) return '';
  return replaceLatexInProse(out);
}

export { latexToReadableMath, mathToSpokenText, replaceLatexInProse };

export function buildAccessibleMathLabel(input: string, lang?: string): string {
  return mathToSpokenText(input, lang);
}

export interface MathTextPart {
  type: 'text' | 'math';
  raw: string;
  baseText: string;
  superscript?: string;
  subscript?: string;
  ariaLabel?: string;
}

/**
 * Splits prose into plain text segments and math/scientific notation segments
 * so numbers/powers render with crisp × and <sup>/<sub> tags plus aria-labels.
 */
export function tokenizeMathText(input: string): MathTextPart[] {
  const formatted = formatScientificText(input);
  if (!formatted) return [];

  // Match scientific notation + optional units, or base+superscript/subscript expressions
  const unitToken =
    '(?:(?:μC|uC|nC|pC|μF|nF|pF|Hz|eV|cm|mm|km|kg|[CNVAFJWΩms])[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻]*|[A-Za-zΩμ]{1,3}[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻]+)';
  const mathRegex = new RegExp(
    `(\\d+(?:\\.\\d+)?\\s*×\\s*10[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻]+(?:\\s+${unitToken}(?:\\s+${unitToken})*)?|\\b\\d+(?:\\.\\d+)?\\s+${unitToken}|10[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻]+(?:\\s+${unitToken})?|[A-Za-zΩεμσρΦϕ)]\\d*[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻]+|[A-Za-zεμσρΦϕ][₀₁₂₃₄₅₆₇₈₉]+)`,
    'g'
  );

  const parts: MathTextPart[] = [];
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = mathRegex.exec(formatted)) !== null) {
    const start = match.index;
    const token = match[0];

    if (start > lastIdx) {
      parts.push({
        type: 'text',
        raw: formatted.slice(lastIdx, start),
        baseText: formatted.slice(lastIdx, start),
      });
    }

    parts.push({
      type: 'math',
      raw: token,
      baseText: token,
      ariaLabel: buildAccessibleMathLabel(token),
    });

    lastIdx = start + token.length;
  }

  if (lastIdx < formatted.length) {
    parts.push({
      type: 'text',
      raw: formatted.slice(lastIdx),
      baseText: formatted.slice(lastIdx),
    });
  }

  return parts;
}
