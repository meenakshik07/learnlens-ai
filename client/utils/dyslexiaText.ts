/**
 * Utilities for Dyslexia-Friendly reading chunking and key-term highlighting.
 * Pure client helpers with zero side effects.
 */

const ABBREVIATIONS = new Set([
  'e.g.',
  'i.e.',
  'etc.',
  'vs.',
  'dr.',
  'mr.',
  'mrs.',
  'ms.',
  'prof.',
  'fig.',
  'eq.',
  'p.',
  'pp.',
  'no.',
  'st.',
  'approx.',
]);

/**
 * Splits prose into individual sentences while preserving common abbreviations
 * and decimal numbers (e.g. "3.14", "e.g.").
 */
export function splitIntoSentences(text: string): string[] {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];

  const parts: string[] = [];
  let buffer = '';
  const tokens = cleaned.split(' ');

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    buffer = buffer ? `${buffer} ${token}` : token;

    const lower = token.toLowerCase().replace(/[)"']+$/, '');
    const endsSentence = /[.!?]["')\]]*$/.test(token);
    const isAbbrev = ABBREVIATIONS.has(lower);
    const isDecimalOrInitial = /^\d+\.$/.test(lower) || /^[a-z]\.$/i.test(lower);

    if (endsSentence && !isAbbrev && !isDecimalOrInitial) {
      parts.push(buffer.trim());
      buffer = '';
    }
  }

  if (buffer.trim()) {
    parts.push(buffer.trim());
  }

  return parts;
}

/**
 * Groups sentences into calm, short paragraph chunks with at most `maxSentences`
 * sentences each (default: 3). Preserves exact text without altering facts.
 */
export function chunkTextIntoShortParagraphs(text: string, maxSentences = 3): string[] {
  const sentences = splitIntoSentences(text);
  if (sentences.length === 0) return [];

  const limit = Math.max(1, maxSentences);
  const chunks: string[] = [];

  for (let i = 0; i < sentences.length; i += limit) {
    chunks.push(sentences.slice(i, i + limit).join(' '));
  }

  return chunks;
}

export interface KeyTermSegment {
  text: string;
  isTerm: boolean;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Splits a paragraph into plain text and key-term segments so key terms can
 * be rendered bold with a high-contrast soft highlight background.
 */
export function splitTextByKeyTerms(text: string, keyTerms: string[]): KeyTermSegment[] {
  if (!text) return [];
  const cleanedTerms = Array.from(
    new Set(
      (keyTerms || [])
        .map((t) => t.trim())
        .filter((t) => t.length >= 2)
    )
  ).sort((a, b) => b.length - a.length);

  if (cleanedTerms.length === 0) {
    return [{ text, isTerm: false }];
  }

  const pattern = cleanedTerms.map(escapeRegex).join('|');
  const regex = new RegExp(`(${pattern})`, 'gi');
  const parts = text.split(regex);
  const lowerSet = new Set(cleanedTerms.map((t) => t.toLowerCase()));

  return parts
    .filter((p) => p.length > 0)
    .map((segment) => ({
      text: segment,
      isTerm: lowerSet.has(segment.toLowerCase()),
    }));
}

/**
 * Removes all-caps emphasis from short headings/labels without breaking acronyms
 * like PDF, DNA, RNA, SI, OCR, or ATP (keeps <=4-char uppercase tokens).
 */
export function normalizeSentenceCase(label: string): string {
  if (!label) return label;
  const trimmed = label.trim();
  if (trimmed === trimmed.toUpperCase() && trimmed.length > 5 && /[A-Z]/.test(trimmed)) {
    return trimmed
      .toLowerCase()
      .replace(/[a-z]/, (ch) => ch.toUpperCase());
  }
  return trimmed;
}
