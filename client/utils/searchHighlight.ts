import type { SimplifiedSection } from '../types';

const STOP_WORDS = new Set([
  'a',
  'an',
  'the',
  'is',
  'are',
  'was',
  'were',
  'what',
  'when',
  'where',
  'which',
  'who',
  'how',
  'why',
  'do',
  'does',
  'did',
  'can',
  'could',
  'would',
  'in',
  'on',
  'at',
  'to',
  'of',
  'for',
  'from',
  'by',
  'with',
  'about',
  'into',
  'and',
  'or',
  'but',
  'this',
  'that',
  'these',
  'those',
  'explain',
  'mean',
  'means',
]);

export function extractSearchTerms(query: string): string[] {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const rawTokens = trimmed
    .split(/\s+/)
    .map((t) => t.replace(/^[("'“‘]+|[)"'”’?,!.:;]+$/g, '').trim())
    .filter(Boolean);

  if (rawTokens.length === 0) return [];

  const meaningful =
    rawTokens.length === 1
      ? rawTokens
      : rawTokens.filter((t) => !STOP_WORDS.has(t.toLowerCase()));

  const baseTokens = meaningful.length > 0 ? meaningful : rawTokens;
  const deduped = new Map<string, string>();
  for (const tok of baseTokens) {
    const key = tok.toLowerCase();
    if (!deduped.has(key)) {
      deduped.set(key, tok);
    }
  }

  return [...deduped.values()].sort((a, b) => b.length - a.length);
}

export function getHighlightPatterns(query: string): string[] {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const terms = extractSearchTerms(trimmed);
  const patterns: string[] = [];
  const seen = new Set<string>();

  if (terms.length > 1) {
    seen.add(trimmed.toLowerCase());
    patterns.push(trimmed);
  }

  for (const term of terms) {
    const key = term.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      patterns.push(term);
    }
  }

  return patterns.sort((a, b) => b.length - a.length);
}

export function matchesNoteSearch(sec: SimplifiedSection, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;

  const haystack = [
    sec.title,
    sec.definition,
    sec.example,
    ...sec.key_ideas,
    ...sec.equations,
    sec.supportingQuote || '',
    ...(sec.technical_terms || []),
  ]
    .join(' ')
    .toLowerCase();

  if (haystack.includes(q)) return true;

  const terms = extractSearchTerms(query).map((t) => t.toLowerCase());
  if (terms.length === 0) return true;
  if (terms.length <= 2) {
    return terms.every((t) => haystack.includes(t));
  }

  const matchedCount = terms.filter((t) => haystack.includes(t)).length;
  return matchedCount >= Math.ceil(terms.length * 0.6);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export interface HighlightSegment {
  text: string;
  highlighted: boolean;
}

export function splitHighlightSegments(text: string, patterns: string[]): HighlightSegment[] {
  if (!text || patterns.length === 0) {
    return [{ text, highlighted: false }];
  }

  const escaped = patterns.map(escapeRegExp).filter(Boolean);
  if (escaped.length === 0) {
    return [{ text, highlighted: false }];
  }

  const splitRegex = new RegExp(`(${escaped.join('|')})`, 'gi');
  const parts = text.split(splitRegex);
  const segments: HighlightSegment[] = [];

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (!part) continue;
    segments.push({
      text: part,
      highlighted: i % 2 === 1,
    });
  }

  return segments.length > 0 ? segments : [{ text, highlighted: false }];
}
