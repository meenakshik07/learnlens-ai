export type TargetLanguage =
  | 'ta-IN'
  | 'ml-IN'
  | 'hi-IN'
  | 'te-IN'
  | 'kn-IN'
  | 'mr-IN'
  | 'en-IN';
export type DisplayLanguage = TargetLanguage | 'en';
export type ThemeMode = 'light' | 'dark';
export type LearningMode = 'general' | 'blind' | 'dyslexia';

export type WorkspaceTab =
  | 'notes'
  | 'translate'
  | 'listen'
  | 'mindmap'
  | 'quiz'
  | 'tutor'
  | 'cards';
export type SidebarSection = 'dashboard' | 'documents' | 'settings' | 'analytics';

export type ReviewArtifactKey =
  | 'notes'
  | 'translate-ta-IN'
  | 'translate-ml-IN'
  | 'translate-hi-IN'
  | 'translate-te-IN'
  | 'translate-kn-IN'
  | 'translate-mr-IN'
  | 'translate-en-IN'
  | 'listen-ta-IN'
  | 'listen-ml-IN'
  | 'listen-hi-IN'
  | 'listen-te-IN'
  | 'listen-kn-IN'
  | 'listen-mr-IN'
  | 'listen-en-IN'
  | 'mindmap'
  | 'quiz'
  | 'tutor'
  | 'cards';

export type ColorPreset =
  | 'default'
  | 'cream'
  | 'soft-yellow'
  | 'high-contrast-light'
  | 'high-contrast-dark';

export type DyslexiaFontFamily = 'default' | 'atkinson' | 'lexend' | 'opendyslexic';

export interface AccessibilityPreferences {
  learningMode: LearningMode;
  highContrast: boolean;
  zoomPercent: number; // 100 | 115 | 130 | 150
  largeControls: boolean;
  readingRuler: boolean;
  colorPreset: ColorPreset;
  dyslexiaFont: DyslexiaFontFamily;
  fontSizePx: number; // 16..26
  lineHeight: number; // 1.5..2.4
  letterSpacingEm: number; // 0..0.14
  wordSpacingEm: number; // 0..0.35
  narrowColumn: boolean;
  sentenceHighlight: boolean;
  distractionFree: boolean;
  blindOnboardingCompleted: boolean;
  dyslexiaOnboardingCompleted?: boolean;
  pilotMode?: boolean;
  voiceOutputMode?: 'unset' | 'screen-reader' | 'app-voice';
}

export interface ExtractedPage {
  pageNumber: number;
  text: string;
  charCount: number;
  lowConfidence: boolean;
  ocrUsed: boolean;
  confidenceReason?: string;
  diagramDescription?: string;
  sourceType?: 'pdf' | 'image' | 'pptx' | 'ppt' | 'url' | 'camera';
  slideTitle?: string;
  speakerNotes?: string;
}

export interface UploadedDocument {
  id: string;
  title: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  pageCount: number;
  pages: ExtractedPage[];
  sourceUrl?: string;
  createdAt: string;
}

export interface ChapterOutlineItem {
  sectionNumber?: string;
  title: string;
  pageStart: number;
  pageEnd: number;
}

export interface SimplifiedSection {
  id: string;
  title: string;
  definition: string;
  key_ideas: string[];
  example: string;
  exampleLabel?: 'Source example' | 'Illustration';
  equations: string[];
  technical_terms: string[];
  page: number;
  pageStart?: number;
  pageEnd?: number;
  supportingQuote?: string;
}

export interface SimplifiedNotesResult {
  documentId: string;
  insufficientContext: boolean;
  notice: string;
  outline?: ChapterOutlineItem[];
  sections: SimplifiedSection[];
  rangeStart?: number;
  rangeEnd?: number;
  totalPages?: number;
  generatedAt: string;
}

export interface NotesGenerationProgress {
  completedChunks: number;
  totalChunks: number;
  statusMessage: string | null;
  isRateLimited: boolean;
  rangeStart: number;
  rangeEnd: number;
}

export interface TranslatedTermPair {
  english: string;
  translated: string;
}

export interface TranslatedSection {
  id: string;
  page: number;
  pageStart?: number;
  pageEnd?: number;
  englishTitle: string;
  translatedTitle: string;
  englishDefinition: string;
  translatedDefinition: string;
  englishKeyIdeas: string[];
  translatedKeyIdeas: string[];
  englishExample: string;
  translatedExample: string;
  equations: string[];
  protectedTerms: TranslatedTermPair[];
}

export interface GlossaryConflict {
  english: string;
  renderings: string[];
  canonical: string;
  pages: number[];
}

export interface IncompleteTranslationEntry {
  sectionId: string;
  sectionTitle: string;
  page: number;
  field: 'title' | 'definition' | 'keyIdea' | 'example';
  index?: number;
  reason: string;
  provider: string;
  originalEnglish: string;
}

export interface TranslationResult {
  documentId: string;
  targetLanguage: TargetLanguage;
  languageLabel: string;
  sections: TranslatedSection[];
  glossarySignature?: string;
  glossaryConflicts?: GlossaryConflict[];
  incompleteTranslations?: IncompleteTranslationEntry[];
  providerUsed?: string;
  fallbackNotice?: string;
  generatedAt: string;
}

export interface AudioSectionItem {
  sectionId: string;
  title: string;
  page: number;
  text: string;
  audioChunks: string[];
  mimeType: string;
  charCount: number;
  providerUsed?: string;
}

export interface AudioResult {
  documentId: string;
  targetLanguage: TargetLanguage;
  speaker: string;
  pace: number;
  sections: AudioSectionItem[];
  providerUsed?: string;
  fallbackNotice?: string;
  generatedAt: string;
}

export interface WrongOptionReason {
  optionIndex: number;
  reason: string;
}

export interface QuizQuestion {
  id: string;
  question: string;
  options: [string, string, string, string];
  answerIndex: number;
  explanation: string;
  wrongOptionReasons?: WrongOptionReason[];
  sourcePage: number;
}

export interface QuizResult {
  documentId: string;
  notice: string;
  questions: QuizQuestion[];
  targetLanguage?: TargetLanguage;
  generatedAt: string;
}

export type QuizQuestionStatus = 'correct' | 'incorrect' | 'unanswered';

export interface QuizSubmitResponse {
  documentId: string;
  score: number;
  total: number;
  answeredCount: number;
  unansweredCount: number;
  incorrectCount: number;
  results: Array<{
    questionId: string;
    selectedIndex: number;
    correctIndex: number;
    isCorrect: boolean;
    status: QuizQuestionStatus;
    explanation: string;
    wrongOptionReasons?: WrongOptionReason[];
    sourcePage: number;
  }>;
  submittedAt: string;
}

export interface MindMapNodeItem {
  id: string;
  label: string;
  summary: string;
  page: number;
  level: number;
}

export interface MindMapEdgeItem {
  id: string;
  source: string;
  target: string;
  label: string;
}

export interface MindMapResult {
  documentId: string;
  rootId: string;
  nodes: MindMapNodeItem[];
  edges: MindMapEdgeItem[];
  generatedAt: string;
}

export interface MindMapCacheMeta {
  docHash: string;
  pageRange: string;
  promptVersion: string;
  geminiMapSec?: number;
}

export interface DiagramAnalysisResult {
  pageNumber?: number;
  diagramType: string;
  title: string;
  overview: string;
  components: string[];
  spatialLayout: string;
  connectionsAndFlow: string[];
  inputsAndOutputs: string;
  unclearOrOmittedDetails: string;
  spokenNarration: string;
  followUpAnswer?: string;
  generatedAt: string;
}

export interface MathExplanationResult {
  expression: string;
  spokenNarration: string;
  mathml: string;
  variables: Array<{ symbol: string; meaning: string; unit: string }>;
  stepByStepBreakdown: string[];
  physicalMeaning: string;
  commonMistakes: string;
  generatedAt: string;
}

export interface EmbeddedChunkRecord {
  id: string;
  pageNumber: number;
  heading?: string;
  text: string;
  vector: number[];
}

export interface TutorMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  answerFromSource?: string;
  sourceCitations?: Array<{ page: number; quote: string }>;
  additionalGeneralKnowledge?: string;
  stepByStep?: string[];
  everydayExample?: string;
  prerequisiteRefresher?: string;
  followUpSuggestions?: string[];
  groundedInSource?: boolean;
  scopeStart?: number;
  scopeEnd?: number;
  totalPages?: number;
  hasMorePages?: boolean;
  createdAt: string;
}

export interface PilotQuizQuestion {
  id: string;
  question: string;
  options: string[];
  correctAnswer: string;
  explanation: string;
  sourcePage: number;
  topicTag: string;
}

export interface PilotSessionRecord {
  id: string;
  documentId: string;
  chapterTitle: string;
  participantCode: string; // Optional; empty string when anonymous
  difficulty: QuizDifficulty;
  language: TargetLanguage;
  status: 'pre_completed' | 'completed';
  preQuestions: PilotQuizQuestion[];
  preScore: number;
  preTotal: number;
  preTimeSec: number;
  preConfusion: number; // 1-5
  postScore?: number;
  postTotal?: number;
  postTimeSec?: number;
  postConfusion?: number; // 1-5
  startedAt: string;
  completedAt?: string;
}

export interface DyslexiaSimplifiedResult {
  mode: 'simplified' | 'beginner_examples';
  sections: Array<{
    id: string;
    heading: string;
    shortParagraphs: string[];
    practicalExample: string;
    keyTakeaway: string;
    page: number;
  }>;
  generatedAt: string;
}

export interface VocabExplanation {
  term: string;
  simpleMeaning: string;
  practicalExample: string;
  translatedTerm: string;
  translatedMeaning: string;
  pronunciationGuide: string;
  targetLanguage: TargetLanguage;
  savedAt?: string;
}

export interface LearningCardItem {
  id: string;
  conceptTitle: string;
  simpleExplanation: string;
  practicalExample: string;
  keyTerms: string[];
  checkQuestion: string;
  checkAnswer: string;
  sourcePage: number;
  mastered?: boolean;
}

export type AdvancedQuizFormat =
  | 'mcq'
  | 'true_false'
  | 'fill_blank'
  | 'short_answer'
  | 'conceptual'
  | 'mixed';

export type QuizDifficulty = 'beginner' | 'intermediate' | 'advanced';

export interface AdvancedQuizItem {
  id: string;
  format: Exclude<AdvancedQuizFormat, 'mixed'>;
  difficulty: QuizDifficulty;
  question: string;
  options?: string[];
  correctAnswer: string;
  explanation: string;
  sourcePage: number;
  topicTag: string;
}

export interface AdaptiveRemediationResult {
  topicTag: string;
  prerequisiteTitle: string;
  plainExplanation: string;
  realWorldAnalogy: string;
  keyRuleOrStep: string;
  practiceCheckQuestion: string;
  practiceCheckOptions: string[];
  practiceCheckAnswerIndex: number;
  sourcePage: number;
  generatedAt: string;
}

export interface QuizAttemptRecord {
  id: string;
  documentId: string;
  score: number;
  total: number;
  unansweredCount: number;
  format: string;
  difficulty: string;
  weakTopics: string[];
  timestamp: string;
}

export interface ReadingProgressState {
  sectionIndex: number;
  blockIndex: number;
  sentenceIndex?: number;
  mode: LearningMode;
  language: TargetLanguage;
  updatedAt: string;
}

export interface SpokenTranscriptEntry {
  id: string;
  text: string;
  kind: 'system' | 'command' | 'walkthrough' | 'error';
  timestamp: string;
}

export interface BlindWalkthroughCommand {
  seq: number;
  action:
    | 'toggle_play_pause'
    | 'pause'
    | 'resume'
    | 'next_section'
    | 'prev_section'
    | 'repeat_last_sentence'
    | 'read_current'
    | 'jump_to_section'
    | 'stop';
  sectionIndex?: number;
  prefix?: string;
  issuedAt?: number;
}

export interface VoiceQuizActionSignal {
  seq: number;
  action: 'select_option' | 'next_question' | 'previous_question' | 'submit_quiz' | 'repeat_question';
  optionIndex?: number;
  issuedAt?: number;
}

export type VoiceSupportedLanguage = 'en-IN' | 'ta-IN' | 'ml-IN' | 'hi-IN';

export type VoiceAssistantAction =
  | 'read_section'
  | 'next_section'
  | 'previous_section'
  | 'repeat'
  | 'pause'
  | 'resume'
  | 'speed'
  | 'explain_simply'
  | 'ask_question'
  | 'start_quiz'
  | 'answer_quiz'
  | 'change_language'
  | 'summarize_page'
  | 'load_next_pages'
  | 'stop_conversation'
  | 'open_tab'
  | 'what_can_you_do';

export interface VoiceAssistantPlan {
  action: VoiceAssistantAction;
  spokenLanguage: VoiceSupportedLanguage;
  spokenReply: string;
  sectionNumber?: number;
  speedDirection?: 'up' | 'down';
  topic?: string;
  questionText?: string;
  optionIndex?: number;
  targetLanguage?: VoiceSupportedLanguage;
  targetTab?: WorkspaceTab;
  pageNumber?: number;
  citedPages: number[];
  groundedInDocument: boolean;
}

export interface VoiceConversationTurn {
  role: 'user' | 'assistant';
  text: string;
  language: VoiceSupportedLanguage;
  action?: VoiceAssistantAction;
}

export type VoiceErrorType =
  | 'stt_failed'
  | 'planner_failed'
  | 'tts_failed'
  | 'no_credits'
  | 'model_busy'
  | 'network';

export interface VoiceFailureEntry {
  stage: 'microphone' | 'stt' | 'planner' | 'tts' | 'self-check';
  errorType: VoiceErrorType;
  cause: string;
  timestamp: string;
}

export interface VoiceStepTiming {
  recordSec: number;
  speechToTextSec: number;
  geminiSec: number;
  speechSec: number;
  sttProvider?: string;
  ttsProvider?: string;
  modelUsed?: string;
  failures?: VoiceFailureEntry[];
  updatedAt?: string;
}

export interface VoiceSelfCheckResult {
  stt: { ok: boolean; errorType?: VoiceErrorType; reason?: string };
  planner: { ok: boolean; errorType?: VoiceErrorType; reason?: string };
  tts: { ok: boolean; errorType?: VoiceErrorType; reason?: string };
  checkedAt: string;
}

export type VoiceFallbackMode = 'sarvam-stt' | 'browser-stt' | 'typed';

export interface SavedAudioLesson {
  id: string;
  sectionId: string;
  title: string;
  language: TargetLanguage;
  text: string;
  audioChunks: string[];
  mimeType: string;
  savedAt: string;
}

export interface StudyCapsule {
  documentId: string;
  title: string;
  generatedAt: string;
  sizeBytes: number;
  keyDefinitions: Array<{ title: string; definition: string; page: number }>;
  vocabTerms: Array<{ term: string; meaning: string }>;
  flashcards: Array<{ q: string; a: string }>;
}

export interface DocumentLearningArtifacts {
  notes?: SimplifiedNotesResult;
  dyslexiaSimplified?: Partial<Record<'simplified' | 'beginner_examples', DyslexiaSimplifiedResult>>;
  translations?: Partial<Record<TargetLanguage, TranslationResult>>;
  audio?: Partial<Record<TargetLanguage, AudioResult>>;
  savedAudioLessons?: SavedAudioLesson[];
  mindmap?: MindMapResult;
  mindmapMeta?: MindMapCacheMeta;
  mindmapTranslations?: Record<string, MindMapResult>;
  quiz?: QuizResult;
  quizAnswers?: Record<string, number>;
  quizSubmission?: QuizSubmitResponse;
  advancedQuiz?: {
    format: AdvancedQuizFormat;
    difficulty: QuizDifficulty;
    items: AdvancedQuizItem[];
    answers?: Record<string, string>;
    graded?: Record<string, boolean>;
  };
  quizHistory?: QuizAttemptRecord[];
  remediations?: AdaptiveRemediationResult[];
  embeddings?: EmbeddedChunkRecord[];
  tutorHistory?: TutorMessage[];
  learningCards?: LearningCardItem[];
  vocabGlossary?: VocabExplanation[];
  diagramAnalyses?: Record<number, DiagramAnalysisResult>;
  mathExplanations?: Record<string, MathExplanationResult>;
  readingProgress?: ReadingProgressState;
  studyCapsule?: StudyCapsule;
}

export interface AppSettings {
  defaultLanguage: TargetLanguage;
  speaker: string;
  pace: number;
  accessibility: AccessibilityPreferences;
}
