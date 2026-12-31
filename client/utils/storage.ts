import type {
  AccessibilityPreferences,
  AppSettings,
  DocumentLearningArtifacts,
  MindMapResult,
  ReviewArtifactKey,
  StudyCapsule,
  TargetLanguage,
  ThemeMode,
  UploadedDocument,
  VocabExplanation,
} from '../types';
import {
  idbClearDocuments,
  idbDeleteDocumentRecord,
  idbGetAllDocuments,
  idbPutDocumentRecord,
} from './indexedDb';

const LEGACY_DOCS_KEY = 'learnlens_documents_v1';
const LEGACY_ARTIFACTS_KEY = 'learnlens_artifacts_v1';
const LEGACY_REVIEWS_KEY = 'learnlens_reviews_v1';
const ACTIVE_DOC_KEY = 'learnlens_active_doc_v1';
const SETTINGS_KEY = 'learnlens_settings_v1';
const THEME_KEY = 'learnlens_theme_v1';
const LANGUAGE_KEY = 'learnlens_language_v1';
const PERSONAL_VOCAB_KEY = 'learnlens_personal_vocab_v1';

export const MINDMAP_PROMPT_VERSION = 'v3';

export function computeDocumentContentHash(
  pages: Array<{ pageNumber: number; text: string }>
): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (const p of pages) {
    const chunk = `${p.pageNumber}:${p.text || ''}\n`;
    for (let i = 0; i < chunk.length; i++) {
      const code = chunk.charCodeAt(i);
      h1 ^= code;
      h1 = Math.imul(h1, 0x01000193);
      h2 ^= code + ((i + 1) & 0xff);
      h2 = Math.imul(h2, 0x85ebca6b);
    }
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export function getMindMapPageRangeKey(pages: Array<{ pageNumber: number }>): string {
  if (!Array.isArray(pages) || pages.length === 0) return '0-0';
  const first = pages[0]?.pageNumber ?? 1;
  const last = pages[pages.length - 1]?.pageNumber ?? first;
  return `${first}-${last}`;
}

export function buildMindMapTranslationCacheKey(params: {
  docHash: string;
  pageRange: string;
  targetLanguage: TargetLanguage;
  promptVersion?: string;
}): string {
  return `${params.docHash}::${params.pageRange}::${params.targetLanguage}::${
    params.promptVersion || MINDMAP_PROMPT_VERSION
  }`;
}

export const DEFAULT_ACCESSIBILITY_PREFS: AccessibilityPreferences = {
  learningMode: 'general',
  highContrast: false,
  zoomPercent: 100,
  largeControls: false,
  readingRuler: false,
  colorPreset: 'default',
  dyslexiaFont: 'default',
  fontSizePx: 17,
  lineHeight: 1.7,
  letterSpacingEm: 0,
  wordSpacingEm: 0,
  narrowColumn: false,
  sentenceHighlight: true,
  distractionFree: false,
  blindOnboardingCompleted: false,
  dyslexiaOnboardingCompleted: false,
  pilotMode: false,
  voiceOutputMode: 'unset',
};

const DEFAULT_SETTINGS: AppSettings = {
  defaultLanguage: 'en-IN',
  speaker: 'shubh',
  pace: 1.0,
  accessibility: DEFAULT_ACCESSIBILITY_PREFS,
};

function safeReadJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWriteJson(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota errors gracefully; IndexedDB and in-memory state remain active
  }
}

export function sanitizeDocumentArtifacts(
  rawEntry: DocumentLearningArtifacts | undefined
): DocumentLearningArtifacts {
  const source = rawEntry || {};
  const cleanedTranslations = source.translations
    ? {
        ...source.translations,
        ...(source.translations['ta-IN']
          ? {
              'ta-IN': source.translations['ta-IN'].glossarySignature?.startsWith('v2:')
                ? source.translations['ta-IN']
                : undefined,
            }
          : {}),
      }
    : undefined;

  const hasValidQuiz =
    source.quiz &&
    (source.quiz.questions.length === 0 ||
      source.quiz.questions.every(
        (q) => Array.isArray(q.wrongOptionReasons) && q.wrongOptionReasons.length > 0
      ));

  const hasValidSubmission =
    hasValidQuiz &&
    source.quizSubmission &&
    typeof source.quizSubmission.unansweredCount === 'number' &&
    Array.isArray(source.quizSubmission.results) &&
    source.quizSubmission.results.every(
      (r) =>
        r.status === 'correct' || r.status === 'incorrect' || r.status === 'unanswered'
    );

  const hasValidMindMap = Boolean(
    source.mindmap &&
      source.mindmapMeta?.promptVersion === MINDMAP_PROMPT_VERSION &&
      Array.isArray(source.mindmap.nodes) &&
      Array.isArray(source.mindmap.edges)
  );

  let cleanedMindMapTranslations: Record<string, MindMapResult> | undefined;
  if (hasValidMindMap && source.mindmapTranslations && typeof source.mindmapTranslations === 'object') {
    const filtered: Record<string, MindMapResult> = {};
    for (const [key, val] of Object.entries(source.mindmapTranslations)) {
      if (
        key.endsWith(`::${MINDMAP_PROMPT_VERSION}`) &&
        val &&
        Array.isArray(val.nodes) &&
        Array.isArray(val.edges)
      ) {
        filtered[key] = val;
      }
    }
    if (Object.keys(filtered).length > 0) {
      cleanedMindMapTranslations = filtered;
    }
  }

  const entry: DocumentLearningArtifacts = {
    ...source,
    translations: cleanedTranslations,
    mindmap: hasValidMindMap ? source.mindmap : undefined,
    mindmapMeta: hasValidMindMap ? source.mindmapMeta : undefined,
    mindmapTranslations: cleanedMindMapTranslations,
    quiz: hasValidQuiz ? source.quiz : undefined,
    quizAnswers: hasValidQuiz ? source.quizAnswers : undefined,
    quizSubmission: hasValidSubmission ? source.quizSubmission : undefined,
  };

  if (entry.notes) {
    const hasRange =
      typeof entry.notes.rangeStart === 'number' && typeof entry.notes.rangeEnd === 'number';
    if (!hasRange) {
      return { ...entry, notes: undefined };
    }
    const rStart = entry.notes.rangeStart!;
    const rEnd = entry.notes.rangeEnd!;
    const rawSections = entry.notes.sections || [];
    const hasExampleLabel = rawSections.every(
      (s) => s.exampleLabel === 'Source example' || s.exampleLabel === 'Illustration'
    );
    if (!hasExampleLabel) {
      return { ...entry, notes: undefined };
    }
    const cleanSections = rawSections.filter(
      (s) =>
        typeof s.supportingQuote === 'string' &&
        s.supportingQuote.trim().length >= 12 &&
        Number.isInteger(s.page) &&
        s.page >= rStart &&
        s.page <= rEnd
    );
    return {
      ...entry,
      notes: {
        ...entry.notes,
        sections: cleanSections,
      },
    };
  }

  return entry;
}

/**
 * Builds an offline Study Capsule guaranteed to stay strictly below 50 KB
 * so learners can revise key definitions, vocabulary, and flashcards even offline.
 */
export function buildCompactStudyCapsule(
  document: UploadedDocument,
  artifacts: DocumentLearningArtifacts
): StudyCapsule {
  const MAX_CAPSULE_BYTES = 48 * 1024;
  const keyDefinitions = (artifacts.notes?.sections || []).slice(0, 12).map((s) => ({
    title: s.title.slice(0, 110),
    definition: s.definition.slice(0, 320),
    page: s.page,
  }));

  const vocabTerms = (artifacts.vocabGlossary || []).slice(0, 20).map((v) => ({
    term: v.term.slice(0, 60),
    meaning: v.simpleMeaning.slice(0, 160),
  }));

  const flashcards = (artifacts.learningCards || []).slice(0, 15).map((c) => ({
    q: `${c.conceptTitle}: ${c.checkQuestion}`.slice(0, 180),
    a: c.checkAnswer.slice(0, 220),
  }));

  const capsule: StudyCapsule = {
    documentId: document.id,
    title: document.title.slice(0, 120),
    generatedAt: new Date().toISOString(),
    sizeBytes: 0,
    keyDefinitions,
    vocabTerms,
    flashcards,
  };

  // Trim iteratively if ever above 48 KB
  let serialized = JSON.stringify(capsule);
  while (new Blob([serialized]).size > MAX_CAPSULE_BYTES) {
    if (capsule.flashcards.length > 0) {
      capsule.flashcards.pop();
    } else if (capsule.vocabTerms.length > 0) {
      capsule.vocabTerms.pop();
    } else if (capsule.keyDefinitions.length > 1) {
      capsule.keyDefinitions.pop();
    } else {
      break;
    }
    serialized = JSON.stringify(capsule);
  }

  capsule.sizeBytes = new Blob([JSON.stringify(capsule)]).size;
  return capsule;
}

export async function loadWorkspaceFromStorage(): Promise<{
  documents: UploadedDocument[];
  artifactsByDoc: Record<string, DocumentLearningArtifacts>;
  reviewsByDoc: Record<string, Partial<Record<ReviewArtifactKey, boolean>>>;
}> {
  const idbRecords = await idbGetAllDocuments();

  if (idbRecords.length > 0) {
    const sorted = [...idbRecords].sort(
      (a, b) =>
        new Date(b.document.createdAt).getTime() - new Date(a.document.createdAt).getTime()
    );
    const documents: UploadedDocument[] = [];
    const artifactsByDoc: Record<string, DocumentLearningArtifacts> = {};
    const reviewsByDoc: Record<string, Partial<Record<ReviewArtifactKey, boolean>>> = {};

    for (const rec of sorted) {
      if (!rec?.document?.id) continue;
      documents.push(rec.document);
      artifactsByDoc[rec.document.id] = sanitizeDocumentArtifacts(rec.artifacts);
      reviewsByDoc[rec.document.id] = rec.reviews || {};
    }

    return { documents, artifactsByDoc, reviewsByDoc };
  }

  const legacyDocs = safeReadJson<UploadedDocument[]>(LEGACY_DOCS_KEY, []);
  const legacyArtifacts = safeReadJson<Record<string, DocumentLearningArtifacts>>(
    LEGACY_ARTIFACTS_KEY,
    {}
  );
  const legacyReviews = safeReadJson<Record<string, Partial<Record<ReviewArtifactKey, boolean>>>>(
    LEGACY_REVIEWS_KEY,
    {}
  );

  const documents: UploadedDocument[] = [];
  const artifactsByDoc: Record<string, DocumentLearningArtifacts> = {};
  const reviewsByDoc: Record<string, Partial<Record<ReviewArtifactKey, boolean>>> = {};

  for (const doc of legacyDocs) {
    if (!doc?.id) continue;
    const cleanArtifacts = sanitizeDocumentArtifacts(legacyArtifacts[doc.id]);
    const cleanReviews = legacyReviews[doc.id] || {};
    documents.push(doc);
    artifactsByDoc[doc.id] = cleanArtifacts;
    reviewsByDoc[doc.id] = cleanReviews;

    await idbPutDocumentRecord({
      id: doc.id,
      document: doc,
      artifacts: cleanArtifacts,
      reviews: cleanReviews,
      updatedAt: new Date().toISOString(),
    });
  }

  if (documents.length > 0) {
    try {
      window.localStorage.removeItem(LEGACY_DOCS_KEY);
      window.localStorage.removeItem(LEGACY_ARTIFACTS_KEY);
      window.localStorage.removeItem(LEGACY_REVIEWS_KEY);
    } catch {
      // Ignore cleanup errors
    }
  }

  return { documents, artifactsByDoc, reviewsByDoc };
}

export async function persistDocumentRecord(
  document: UploadedDocument,
  artifacts: DocumentLearningArtifacts,
  reviews: Partial<Record<ReviewArtifactKey, boolean>>
): Promise<void> {
  const saved = await idbPutDocumentRecord({
    id: document.id,
    document,
    artifacts,
    reviews,
    updatedAt: new Date().toISOString(),
  });

  if (!saved && artifacts.audio) {
    await idbPutDocumentRecord({
      id: document.id,
      document,
      artifacts: { ...artifacts, audio: undefined },
      reviews,
      updatedAt: new Date().toISOString(),
    });
  }
}

export async function deleteDocumentFromStorage(documentId: string): Promise<void> {
  await idbDeleteDocumentRecord(documentId);
  if (loadActiveDocId() === documentId) {
    saveActiveDocId(null);
  }
}

export function loadActiveDocId(): string | null {
  try {
    const val = window.localStorage.getItem(ACTIVE_DOC_KEY);
    return val && val.trim() ? val : null;
  } catch {
    return null;
  }
}

export function saveActiveDocId(documentId: string | null): void {
  try {
    if (documentId) {
      window.localStorage.setItem(ACTIVE_DOC_KEY, documentId);
    } else {
      window.localStorage.removeItem(ACTIVE_DOC_KEY);
    }
  } catch {
    // Ignore storage write errors
  }
}

export function loadSettings(): AppSettings {
  const raw = safeReadJson<Partial<AppSettings>>(SETTINGS_KEY, {});
  return {
    ...DEFAULT_SETTINGS,
    ...raw,
    accessibility: {
      ...DEFAULT_ACCESSIBILITY_PREFS,
      ...(raw.accessibility || {}),
    },
  };
}

export function saveSettings(settings: AppSettings): void {
  safeWriteJson(SETTINGS_KEY, settings);
}

export function loadTheme(): ThemeMode {
  try {
    const val = window.localStorage.getItem(THEME_KEY);
    if (val === 'dark' || val === 'light') return val;
  } catch {
    // Ignore storage read error
  }
  return 'light';
}

export function saveTheme(theme: ThemeMode): void {
  try {
    window.localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Ignore storage write error
  }
}

const VALID_STORED_LANGUAGES = new Set<TargetLanguage>(['en-IN', 'ta-IN', 'ml-IN', 'hi-IN']);

export function loadSelectedLanguage(): TargetLanguage {
  try {
    const val = window.localStorage.getItem(LANGUAGE_KEY);
    if (val && VALID_STORED_LANGUAGES.has(val as TargetLanguage)) {
      return val as TargetLanguage;
    }
  } catch {
    // Ignore storage read error
  }
  return 'en-IN';
}

export function saveSelectedLanguage(language: TargetLanguage): void {
  try {
    const normalized: TargetLanguage = VALID_STORED_LANGUAGES.has(language)
      ? language
      : 'en-IN';
    window.localStorage.setItem(LANGUAGE_KEY, normalized);
  } catch {
    // Ignore storage write error
  }
}

export function loadPersonalVocab(): VocabExplanation[] {
  const list = safeReadJson<VocabExplanation[]>(PERSONAL_VOCAB_KEY, []);
  return Array.isArray(list) ? list : [];
}

export function savePersonalVocab(items: VocabExplanation[]): void {
  safeWriteJson(PERSONAL_VOCAB_KEY, items);
}

export async function clearAllLocalData(): Promise<void> {
  await idbClearDocuments();
  try {
    window.localStorage.removeItem(LEGACY_DOCS_KEY);
    window.localStorage.removeItem(LEGACY_ARTIFACTS_KEY);
    window.localStorage.removeItem(LEGACY_REVIEWS_KEY);
    window.localStorage.removeItem(ACTIVE_DOC_KEY);
    window.localStorage.removeItem(PERSONAL_VOCAB_KEY);
  } catch {
    // Ignore storage removal errors
  }
}
