export interface KeyTermSourceSection {
  page: number;
  title?: string;
  definition?: string;
  key_ideas?: string[];
  technical_terms?: string[];
}

export interface DefinedKeyTerm {
  term: string;
  page: number;
}

/**
 * Generic chapter-wide words explicitly excluded from key terms lists
 * in both notes and exported PDFs.
 */
export const GENERIC_KEY_TERMS = new Set<string>([
  'charge',
  'charges',
  'positive',
  'negative',
  'electron',
  'electrons',
  'body',
  'bodies',
  'force',
  'forces',
]);

function normalizeTermKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^[^a-z0-9\u0900-\u0DFF]+|[^a-z0-9\u0900-\u0DFF]+$/g, '')
    .replace(/\s+/g, ' ');
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function containsWholeTerm(text: string, normalizedTerm: string): boolean {
  if (!text || !normalizedTerm) return false;
  const escaped = escapeRegex(normalizedTerm);
  const re = new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i');
  return re.test(text);
}

function hasExplicitDefinitionCue(text: string, normalizedTerm: string): boolean {
  if (!text || !normalizedTerm) return false;
  const t = escapeRegex(normalizedTerm);
  const patterns = [
    new RegExp(`(^|[^a-z0-9])${t}\\s+(is|are|refers\\s+to|means|represents|denotes|states|defines|gives)\\b`, 'i'),
    new RegExp(`(is|are)\\s+(called|known\\s+as|termed|defined\\s+as|named)\\s+(a|an|the)?\\s*${t}([^a-z0-9]|$)`, 'i'),
    new RegExp(`\\bdefinition\\s+of\\s+(the\\s+)?${t}\\b`, 'i'),
    new RegExp(`(^|[^a-z0-9])${t}\\s*[:\\-–—]\\s+\\S`, 'i'),
  ];
  return patterns.some((re) => re.test(text));
}

export function isBannedGenericTerm(raw: string): boolean {
  const key = normalizeTermKey(raw);
  if (!key || key.length < 2) return true;
  if (GENERIC_KEY_TERMS.has(key)) return true;
  // Filter bare numbers/symbols
  if (/^[\d\s.,+\-*/=^()]+$/.test(key)) return true;
  return false;
}

/**
 * Returns the list of candidate terms that are genuinely defined or introduced
 * across the given sections, excluding generic words and chapter-wide single-word
 * background terms. Capped at `maxTerms` (default 12), each mapped to the page
 * where it is defined.
 */
export function extractDefinedKeyTerms(
  sections: KeyTermSourceSection[],
  maxTerms = 12
): DefinedKeyTerm[] {
  if (!Array.isArray(sections) || sections.length === 0 || maxTerms <= 0) {
    return [];
  }

  const ordered = [...sections].sort((a, b) => (a.page || 0) - (b.page || 0));
  const uniquePages = new Set(ordered.map((s) => s.page).filter((p) => Number.isFinite(p)));
  const totalPages = uniquePages.size;

  // Collect candidate terms from technical_terms, keeping original display casing
  const candidates = new Map<string, string>();
  for (const sec of ordered) {
    for (const raw of sec.technical_terms || []) {
      const cleaned = String(raw || '').trim().replace(/\s+/g, ' ');
      const key = normalizeTermKey(cleaned);
      if (!key || isBannedGenericTerm(key)) continue;
      if (!candidates.has(key)) {
        candidates.set(key, cleaned);
      }
    }
  }

  interface ScoredTerm {
    term: string;
    key: string;
    page: number;
    score: number;
    definedPage: number | null;
    spreadRatio: number;
  }

  const scored: ScoredTerm[] = [];

  for (const [key, display] of candidates.entries()) {
    const pagesWithTerm = new Set<number>();
    let bestDefinitionPage: number | null = null;
    let firstTitlePage: number | null = null;
    let firstDefinitionFieldPage: number | null = null;
    let firstMentionPage: number | null = null;
    let explicitCue = false;

    for (const sec of ordered) {
      const pageNum = sec.page;
      const title = sec.title || '';
      const def = sec.definition || '';
      const ideas = (sec.key_ideas || []).join(' ');
      const listedHere = (sec.technical_terms || []).some((t) => normalizeTermKey(t) === key);

      const inTitle = containsWholeTerm(title, key);
      const inDef = containsWholeTerm(def, key);
      const inIdeas = containsWholeTerm(ideas, key);

      if (inTitle || inDef || inIdeas) {
        pagesWithTerm.add(pageNum);
      }

      if (firstMentionPage === null && (listedHere || inTitle || inDef || inIdeas)) {
        firstMentionPage = pageNum;
      }
      if (firstTitlePage === null && inTitle) {
        firstTitlePage = pageNum;
      }
      if (firstDefinitionFieldPage === null && inDef) {
        firstDefinitionFieldPage = pageNum;
      }

      if (hasExplicitDefinitionCue(def, key) || hasExplicitDefinitionCue(ideas, key)) {
        explicitCue = true;
        if (bestDefinitionPage === null) {
          bestDefinitionPage = pageNum;
        }
      }
    }

    const spreadRatio = totalPages > 0 ? pagesWithTerm.size / totalPages : 0;
    const isSingleWord = !key.includes(' ');

    // Exclude generic single words scattered across nearly every page with no explicit definition cue
    if (isSingleWord && totalPages >= 3 && spreadRatio >= 0.7 && !explicitCue) {
      continue;
    }

    // Only keep terms that are actually defined or introduced in the page text
    const isIntroduced =
      bestDefinitionPage !== null ||
      firstTitlePage !== null ||
      firstDefinitionFieldPage !== null ||
      pagesWithTerm.size > 0;

    if (!isIntroduced) {
      continue;
    }

    const definitionPage =
      bestDefinitionPage ?? firstTitlePage ?? firstDefinitionFieldPage ?? firstMentionPage;
    if (definitionPage === null) continue;

    let score = 0;
    if (bestDefinitionPage !== null) score += 50;
    if (firstTitlePage !== null) score += 25;
    if (firstDefinitionFieldPage !== null) score += 15;
    if (!isSingleWord) score += 10; // Specific multi-word concepts (e.g. "Electric dipole")
    // Slight preference for terms localized to fewer pages
    if (totalPages >= 3 && spreadRatio <= 0.5) score += 8;

    scored.push({
      term: display,
      key,
      page: definitionPage,
      score,
      definedPage: bestDefinitionPage,
      spreadRatio,
    });
  }

  // Sort by page first among well-defined terms so the list reads chronologically,
  // or prioritize stronger definitions when trimming down to maxTerms.
  const topSelected = scored
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.page - b.page;
    })
    .slice(0, maxTerms)
    .sort((a, b) => a.page - b.page || a.term.localeCompare(b.term));

  return topSelected.map((item) => ({
    term: item.term,
    page: item.page,
  }));
}

/**
 * Filters a section's key terms array to exclude generic banned words and
 * (when provided) restrict to the chapter's curated defined key terms set.
 */
export function filterSectionKeyTerms(
  terms: string[] | undefined,
  allowedDefined?: DefinedKeyTerm[]
): string[] {
  if (!Array.isArray(terms) || terms.length === 0) return [];
  const allowedSet = allowedDefined
    ? new Set(allowedDefined.map((d) => normalizeTermKey(d.term)))
    : null;
  const seen = new Set<string>();
  const result: string[] = [];

  for (const raw of terms) {
    const cleaned = String(raw || '').trim().replace(/\s+/g, ' ');
    const key = normalizeTermKey(cleaned);
    if (!key || isBannedGenericTerm(key) || seen.has(key)) continue;
    if (allowedSet && !allowedSet.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
  }
  return result;
}
