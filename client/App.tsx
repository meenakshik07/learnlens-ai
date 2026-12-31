import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  ChevronDown,
  ClipboardCheck,
  FileText,
  FolderOpen,
  Languages,
  Layers,
  MessageSquare,
  Moon,
  Network,
  Plus,
  Settings,
  Sliders,
  Sun,
  Upload,
  Volume2,
  WifiOff,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { AccessibilityToolbar, ReadingRulerOverlay } from './components/AccessibilityToolbar';
import { AnalyticsView } from './components/AnalyticsView';
import { BlindOnboardingModal } from './components/BlindOnboardingModal';
import { DiagramExplainerModal } from './components/DiagramExplainerModal';
import { DocumentsView } from './components/DocumentsView';
import { DyslexiaComfortModal } from './components/DyslexiaComfortModal';
import { LearningCardsTab } from './components/LearningCardsTab';
import { ListenTab } from './components/ListenTab';
import { MathExplainerModal } from './components/MathExplainerModal';
import { MindMapTab } from './components/MindMapTab';
import { NotesTab } from './components/NotesTab';
import { PilotModeModal } from './components/PilotModeModal';
import { QuizTab } from './components/QuizTab';
import { SettingsView } from './components/SettingsView';
import { SourcePagesDrawer } from './components/SourcePagesDrawer';
import { TranslateTab } from './components/TranslateTab';
import { TutorTab } from './components/TutorTab';
import { UploadCard } from './components/UploadCard';
import { VocabAssistantModal } from './components/VocabAssistantModal';
import { VoiceCommandBar } from './components/VoiceCommandBar';
import type {
  AccessibilityPreferences,
  AppSettings,
  AudioResult,
  AudioSectionItem,
  BlindWalkthroughCommand,
  ChapterOutlineItem,
  DiagramAnalysisResult,
  DisplayLanguage,
  DocumentLearningArtifacts,
  DyslexiaFontFamily,
  DyslexiaSimplifiedResult,
  EmbeddedChunkRecord,
  LearningCardItem,
  MindMapResult,
  NotesGenerationProgress,
  QuizAttemptRecord,
  QuizResult,
  QuizSubmitResponse,
  ReadingProgressState,
  ReviewArtifactKey,
  SavedAudioLesson,
  SidebarSection,
  SimplifiedNotesResult,
  SimplifiedSection,
  SpokenTranscriptEntry,
  TargetLanguage,
  ThemeMode,
  TranslationResult,
  TutorMessage,
  UploadedDocument,
  VocabExplanation,
  VoiceAssistantPlan,
  VoiceQuizActionSignal,
  WorkspaceTab,
} from './types';
import { toFriendlyAiError } from './utils/errorMessage';
import { getClientLanguageMeta, isActiveTargetLanguage, PRIMARY_LANGUAGES } from './utils/languages';
import { isNoteVerifiedForRange } from './utils/quoteVerify';
import {
  buildCompactStudyCapsule,
  clearAllLocalData,
  computeDocumentContentHash,
  deleteDocumentFromStorage,
  getMindMapPageRangeKey,
  loadActiveDocId,
  loadPersonalVocab,
  loadSelectedLanguage,
  loadSettings,
  loadTheme,
  loadWorkspaceFromStorage,
  MINDMAP_PROMPT_VERSION,
  persistDocumentRecord,
  saveActiveDocId,
  savePersonalVocab,
  saveSelectedLanguage,
  saveSettings,
  saveTheme,
} from './utils/storage';
import {
  speakBrowserUtterance,
  stopBrowserUtterance,
} from './utils/voice';
import { stopActiveAssistantSpeech } from './utils/voiceAssistantClient';

const TABS: Array<{ id: WorkspaceTab; label: string; icon: typeof BookOpen }> = [
  { id: 'notes', label: 'Notes', icon: BookOpen },
  { id: 'translate', label: 'Translate', icon: Languages },
  { id: 'listen', label: 'Listen', icon: Volume2 },
  { id: 'mindmap', label: 'Mind map', icon: Network },
  { id: 'quiz', label: 'Quiz', icon: ClipboardCheck },
  { id: 'tutor', label: 'AI Tutor', icon: MessageSquare },
  { id: 'cards', label: 'Cards', icon: Layers },
];

function hasValidLocalPages(doc: UploadedDocument | null | undefined): boolean {
  return Boolean(
    doc &&
      Array.isArray(doc.pages) &&
      doc.pages.length > 0 &&
      doc.pages.every((p) => typeof p.pageNumber === 'number' && typeof p.text === 'string')
  );
}

function getReadingFontCss(font: DyslexiaFontFamily): string {
  switch (font) {
    case 'atkinson':
      return '"Atkinson Hyperlegible", "Inter", sans-serif';
    case 'lexend':
      return '"Lexend", "Inter", sans-serif';
    case 'opendyslexic':
      return '"OpenDyslexic", "Lexend", "Inter", sans-serif';
    default:
      return '"Inter", system-ui, -apple-system, sans-serif';
  }
}

export default function App() {
  const [theme, setTheme] = useState<ThemeMode>(() => loadTheme());
  const [sidebarSection, setSidebarSection] = useState<SidebarSection>('dashboard');
  const [previousSidebar, setPreviousSidebar] = useState<SidebarSection>('dashboard');
  const [settings, setSettings] = useState<AppSettings>(() => {
    const loaded = loadSettings();
    const savedLang = loadSelectedLanguage();
    return { ...loaded, defaultLanguage: savedLang };
  });
  const [targetLanguage, setTargetLanguage] = useState<TargetLanguage>(() =>
    loadSelectedLanguage()
  );
  const [displayLanguage, setDisplayLanguage] = useState<DisplayLanguage>(() => {
    const saved = loadSelectedLanguage();
    return saved === 'en-IN' ? 'en' : saved;
  });

  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [announcement, setAnnouncement] = useState('');
  const [spokenTranscript, setSpokenTranscript] = useState<SpokenTranscriptEntry[]>([]);
  const [hasUserGesture, setHasUserGesture] = useState(false);
  const [voiceTalkSignal, setVoiceTalkSignal] = useState(0);
  const [voiceFocusSignal, setVoiceFocusSignal] = useState(0);
  const [activeReaderSection, setActiveReaderSection] = useState<
    { index: number; total: number; pageNumber: number; label: string; text: string } | undefined
  >(undefined);
  const [walkthroughCommand, setWalkthroughCommand] = useState<BlindWalkthroughCommand>({
    seq: 0,
    action: 'read_current',
  });
  const [quizVoiceSignal, setQuizVoiceSignal] = useState<VoiceQuizActionSignal>({
    seq: 0,
    action: 'repeat_question',
  });

  const [storageReady, setStorageReady] = useState(false);
  const [missingLocalDocument, setMissingLocalDocument] = useState(false);
  const [documents, setDocuments] = useState<UploadedDocument[]>([]);
  const [activeDocId, setActiveDocId] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('notes');
  const [sourceDrawerOpen, setSourceDrawerOpen] = useState(false);
  const [showUploadBox, setShowUploadBox] = useState(false);
  const [accessibilityMenuOpen, setAccessibilityMenuOpen] = useState(false);
  const [blindVisualPanelOpen, setBlindVisualPanelOpen] = useState(false);

  // Accessibility & Multimodal Modals
  const [blindOnboardingOpen, setBlindOnboardingOpen] = useState(false);
  const [dyslexiaComfortOpen, setDyslexiaComfortOpen] = useState(false);
  const [pilotModalOpen, setPilotModalOpen] = useState(false);
  const [voicePaletteOpen, setVoicePaletteOpen] = useState(false);
  const [diagramModalState, setDiagramModalState] = useState<{ open: boolean; page?: number }>({
    open: false,
  });
  const [mathModalState, setMathModalState] = useState<{
    open: boolean;
    expression: string;
    contextText?: string;
  }>({ open: false, expression: '' });
  const [vocabModalState, setVocabModalState] = useState<{
    open: boolean;
    term?: string;
    contextSentence?: string;
  }>({ open: false });
  const [personalVocab, setPersonalVocab] = useState<VocabExplanation[]>(() =>
    loadPersonalVocab()
  );

  const [artifactsByDoc, setArtifactsByDoc] = useState<Record<string, DocumentLearningArtifacts>>({});
  const [reviewsByDoc, setReviewsByDoc] = useState<
    Record<string, Partial<Record<ReviewArtifactKey, boolean>>>
  >({});

  const [loadingMap, setLoadingMap] = useState<Record<string, boolean>>({});
  const [errorMap, setErrorMap] = useState<Record<string, string | null>>({});
  const [notesProgressByDoc, setNotesProgressByDoc] = useState<
    Record<string, NotesGenerationProgress | undefined>
  >({});
  const [missingEnvKeys, setMissingEnvKeys] = useState<{
    gemini: boolean;
    sarvam: boolean;
  }>({ gemini: false, sarvam: false });
  const [audioProgressByDoc, setAudioProgressByDoc] = useState<
    Record<string, { completed: number; total: number; statusMessage?: string | null } | undefined>
  >({});
  const [audioAutoPlaySignal, setAudioAutoPlaySignal] = useState(0);
  const [pageRangeByDoc, setPageRangeByDoc] = useState<
    Record<string, { start: number; end: number }>
  >({});

  const notesAbortRef = useRef<Record<string, AbortController>>({});
  const documentsRef = useRef<UploadedDocument[]>([]);
  const artifactsRef = useRef<Record<string, DocumentLearningArtifacts>>({});
  const reviewsRef = useRef<Record<string, Partial<Record<ReviewArtifactKey, boolean>>>>({});
  const autoTriggeredRef = useRef<Set<string>>(new Set());
  const lastSpokenSentenceRef = useRef<string>('');
  const entryGreetedRef = useRef(false);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const tabPanelRef = useRef<HTMLDivElement | null>(null);
  const choiceBtnRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const voiceOutputMode = settings.accessibility.voiceOutputMode ?? 'unset';
  const isAppVoiceActive = voiceOutputMode === 'app-voice';

  const appendTranscript = useCallback(
    (text: string, kind: SpokenTranscriptEntry['kind'] = 'system') => {
      const clean = text.trim();
      if (!clean) return;
      lastSpokenSentenceRef.current = clean;
      const timestamp = new Date().toTimeString().slice(0, 8);
      setSpokenTranscript((prev) => [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          text: clean,
          kind,
          timestamp,
        },
        ...prev.slice(0, 79),
      ]);
    },
    []
  );

  const announce = useCallback(
    (
      msg: string,
      speakIfAppVoice = false,
      opts?: { kind?: SpokenTranscriptEntry['kind']; rate?: number }
    ) => {
      setAnnouncement(msg);
      const isBlind = settings.accessibility.learningMode === 'blind';
      if (isAppVoiceActive && (speakIfAppVoice || isBlind)) {
        appendTranscript(msg, opts?.kind || 'system');
        speakBrowserUtterance({
          text: msg,
          lang: 'en-IN',
          rate: opts?.rate ?? settings.pace,
          allowCrossLocaleFallback: true,
        });
      }
    },
    [appendTranscript, isAppVoiceActive, settings.accessibility.learningMode, settings.pace]
  );

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    saveTheme(theme);
  }, [theme]);

  useEffect(() => {
    let active = true;
    fetch('/api/health')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data?.services) return;
        setMissingEnvKeys({
          gemini: data.services.geminiConfigured === false,
          sarvam: data.services.sarvamConfigured === false,
        });
      })
      .catch(() => {
        // Ignore transient startup/offline errors
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    if (hasUserGesture) return;
    const markGesture = () => setHasUserGesture(true);
    window.addEventListener('pointerdown', markGesture, { once: true, capture: true });
    window.addEventListener('keydown', markGesture, { once: true, capture: true });
    return () => {
      window.removeEventListener('pointerdown', markGesture, { capture: true });
      window.removeEventListener('keydown', markGesture, { capture: true });
    };
  }, [hasUserGesture]);

  const stopAllAppSpeech = useCallback(() => {
    stopBrowserUtterance();
    stopActiveAssistantSpeech();
    setWalkthroughCommand((p) => ({
      seq: p.seq + 1,
      action: 'stop',
      issuedAt: Date.now(),
    }));
  }, []);

  // Speak entry prompt once on revisit only when Blind mode AND App Voice mode were remembered
  useEffect(() => {
    if (!storageReady || entryGreetedRef.current) return;
    if (
      settings.accessibility.learningMode !== 'blind' ||
      settings.accessibility.voiceOutputMode !== 'app-voice'
    ) {
      entryGreetedRef.current = true;
      return;
    }
    entryGreetedRef.current = true;
    const greeting = 'LearnLens. Say help for commands.';
    setAnnouncement(greeting);
    appendTranscript(greeting, 'system');

    let gestureSpoken = false;
    const res = speakBrowserUtterance({
      text: greeting,
      lang: 'en-IN',
      rate: settings.pace,
      allowCrossLocaleFallback: true,
      onError: () => {
        // Fallback triggers on first user gesture below if autoplay was blocked
      },
    });
    if (res.started) {
      gestureSpoken = true;
    }

    const onFirstGesture = () => {
      if (gestureSpoken) return;
      gestureSpoken = true;
      speakBrowserUtterance({
        text: greeting,
        lang: 'en-IN',
        rate: settings.pace,
        allowCrossLocaleFallback: true,
      });
      window.removeEventListener('pointerdown', onFirstGesture);
      window.removeEventListener('keydown', onFirstGesture);
    };
    window.addEventListener('pointerdown', onFirstGesture, { once: true });
    window.addEventListener('keydown', onFirstGesture, { once: true });

    return () => {
      window.removeEventListener('pointerdown', onFirstGesture);
      window.removeEventListener('keydown', onFirstGesture);
    };
  }, [
    appendTranscript,
    settings.accessibility.learningMode,
    settings.accessibility.voiceOutputMode,
    settings.pace,
    storageReady,
  ]);

  useEffect(() => {
    let cancelled = false;
    void loadWorkspaceFromStorage().then(
      ({
        documents: loadedDocs,
        artifactsByDoc: loadedArtifacts,
        reviewsByDoc: loadedReviews,
      }) => {
        if (cancelled) return;
        documentsRef.current = loadedDocs;
        artifactsRef.current = loadedArtifacts;
        reviewsRef.current = loadedReviews;
        setDocuments(loadedDocs);
        setArtifactsByDoc(loadedArtifacts);
        setReviewsByDoc(loadedReviews);

        const rememberedId = loadActiveDocId();
        if (rememberedId) {
          const matched = loadedDocs.find((d) => d.id === rememberedId) ?? null;
          if (matched && hasValidLocalPages(matched)) {
            setActiveDocId(matched.id);
            setMissingLocalDocument(false);
          } else {
            setActiveDocId(matched?.id ?? null);
            setMissingLocalDocument(true);
          }
        } else if (loadedDocs.length > 0) {
          setActiveDocId(loadedDocs[0].id);
          saveActiveDocId(loadedDocs[0].id);
          setMissingLocalDocument(!hasValidLocalPages(loadedDocs[0]));
        }

        setStorageReady(true);
      }
    );

    return () => {
      cancelled = true;
    };
  }, []);

  const activeDocument = documents.find((d) => d.id === activeDocId) ?? null;
  const activeArtifacts = activeDocument ? artifactsByDoc[activeDocument.id] || {} : {};
  const activeReviews = activeDocument ? reviewsByDoc[activeDocument.id] || {} : {};
  const a11y = settings.accessibility;

  const updateSettings = useCallback((next: AppSettings) => {
    setSettings(next);
    saveSettings(next);
  }, []);

  const updateAccessibility = useCallback(
    (nextA11y: AccessibilityPreferences) => {
      const switchingIntoBlind =
        nextA11y.learningMode === 'blind' &&
        settings.accessibility.learningMode !== 'blind';
      const updated: AppSettings = { ...settings, accessibility: nextA11y };
      updateSettings(updated);
      const nextAppVoice = nextA11y.voiceOutputMode === 'app-voice';
      if (switchingIntoBlind) {
        setBlindVisualPanelOpen(false);
        const entryMsg = nextAppVoice
          ? 'LearnLens. Say help for commands.'
          : 'Blind mode enabled with silent screen reader live regions.';
        setAnnouncement(entryMsg);
        if (nextAppVoice) {
          appendTranscript(entryMsg, 'system');
          speakBrowserUtterance({
            text: entryMsg,
            lang: 'en-IN',
            rate: settings.pace,
            allowCrossLocaleFallback: true,
          });
        }
      } else if (nextA11y.learningMode !== 'blind') {
        stopBrowserUtterance();
        setAnnouncement(`Learning mode set to ${nextA11y.learningMode}.`);
      }
    },
    [appendTranscript, settings, updateSettings]
  );

  const handleSelectScreenReaderMode = useCallback(() => {
    stopAllAppSpeech();
    const updated: AppSettings = {
      ...settings,
      accessibility: {
        ...settings.accessibility,
        voiceOutputMode: 'screen-reader',
      },
    };
    updateSettings(updated);
    setAnnouncement(
      'Using your screen reader. App voice is silent and live regions remain active.'
    );
  }, [settings, stopAllAppSpeech, updateSettings]);

  const handleSelectAppVoiceMode = useCallback(() => {
    const updated: AppSettings = {
      ...settings,
      accessibility: {
        ...settings.accessibility,
        learningMode: 'blind',
        largeControls: true,
        voiceOutputMode: 'app-voice',
      },
    };
    updateSettings(updated);
    setBlindVisualPanelOpen(false);
    setHasUserGesture(true);
    const entryMsg = 'LearnLens. Say help for commands.';
    setAnnouncement(entryMsg);
    appendTranscript(entryMsg, 'system');
    speakBrowserUtterance({
      text: entryMsg,
      lang: 'en-IN',
      rate: settings.pace,
      allowCrossLocaleFallback: true,
    });
  }, [appendTranscript, settings, updateSettings]);

  const navigateSection = useCallback(
    (next: SidebarSection) => {
      setPreviousSidebar(sidebarSection);
      setSidebarSection(next);
      announce(`Opened ${next} view.`);
    },
    [announce, sidebarSection]
  );

  // Keyboard shortcuts: Alt+V always; 1-7 tab switching anywhere; T, V, N, P, +, -, R, Q, H in Blind mode
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && e.key.toLowerCase() === 'v') {
        e.preventDefault();
        setVoicePaletteOpen((v) => !v);
        return;
      }

      if (e.key === 'Escape' && accessibilityMenuOpen) {
        setAccessibilityMenuOpen(false);
        return;
      }

      if (
        blindOnboardingOpen ||
        dyslexiaComfortOpen ||
        pilotModalOpen ||
        voicePaletteOpen ||
        diagramModalState.open ||
        mathModalState.open ||
        vocabModalState.open ||
        sourceDrawerOpen
      ) {
        return;
      }

      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toUpperCase() || '';
      const inputType =
        tag === 'INPUT' ? ((target as HTMLInputElement).type || 'text').toLowerCase() : '';
      const isTextInput =
        tag === 'INPUT' &&
        !['checkbox', 'radio', 'range', 'button', 'submit', 'reset', 'file', 'color'].includes(
          inputType
        );
      const isTyping =
        isTextInput ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        Boolean(target?.isContentEditable);
      if (isTyping || e.ctrlKey || e.metaKey || e.altKey) return;

      // Global 1-7 tab switching from anywhere (works across all modes)
      if (e.key >= '1' && e.key <= '7') {
        const idx = Number(e.key) - 1;
        const matchedTab = TABS[idx];
        if (!matchedTab) return;
        e.preventDefault();
        if (!activeDocument || !hasValidLocalPages(activeDocument)) {
          announce('Open or upload a document first to switch study tabs.', true, {
            kind: 'command',
          });
          return;
        }
        setShowUploadBox(false);
        setMissingLocalDocument(false);
        setSidebarSection('dashboard');
        setActiveTab(matchedTab.id);

        const buildTabMsg = () => {
          switch (matchedTab.id) {
            case 'notes': {
              const count = activeArtifacts.notes?.sections?.length ?? 0;
              return count > 0
                ? `Notes. ${count} ${count === 1 ? 'section' : 'sections'}.`
                : 'Notes.';
            }
            case 'translate': {
              const count = activeArtifacts.translations?.[targetLanguage]?.sections?.length ?? 0;
              return count > 0
                ? `Translate. ${count} ${count === 1 ? 'section' : 'sections'}.`
                : 'Translate.';
            }
            case 'listen': {
              const audioCount = activeArtifacts.audio?.[targetLanguage]?.sections?.length ?? 0;
              const notesCount = activeArtifacts.notes?.sections?.length ?? 0;
              const count = audioCount || notesCount;
              return count > 0
                ? `Listen. ${count} ${count === 1 ? 'section' : 'sections'}.`
                : 'Listen.';
            }
            case 'mindmap': {
              const nodeCount = activeArtifacts.mindmap?.nodes?.length ?? 0;
              return nodeCount > 0
                ? `Mind map. ${nodeCount} ${nodeCount === 1 ? 'node' : 'nodes'}.`
                : 'Mind map.';
            }
            case 'quiz': {
              const count = activeArtifacts.quiz?.questions?.length ?? 0;
              return count > 0
                ? `Quiz. ${count} ${count === 1 ? 'question' : 'questions'}.`
                : 'Quiz.';
            }
            case 'tutor': {
              const count = activeArtifacts.tutorHistory?.length ?? 0;
              return count > 0
                ? `AI Tutor. ${count} ${count === 1 ? 'message' : 'messages'}.`
                : 'AI Tutor.';
            }
            case 'cards': {
              const count = activeArtifacts.learningCards?.length ?? 0;
              return count > 0
                ? `Cards. ${count} ${count === 1 ? 'card' : 'cards'}.`
                : 'Cards.';
            }
          }
        };

        announce(buildTabMsg(), true, { kind: 'command' });
        return;
      }

      if (a11y.learningMode !== 'blind') return;

      const keyLower = e.key.toLowerCase();

      if (keyLower === 'v') {
        e.preventDefault();
        setVoiceFocusSignal((n) => n + 1);
        announce('Voice command ready. Speak or type a command.', true, { kind: 'command' });
        return;
      }

      if (keyLower === 't') {
        e.preventDefault();
        setHasUserGesture(true);
        stopAllAppSpeech();
        setVoiceTalkSignal((n) => n + 1);
        return;
      }

      if (keyLower === 'n') {
        e.preventDefault();
        if (!activeDocument) {
          announce('No document is open.', true, { kind: 'command' });
          return;
        }
        if (activeTab === 'quiz') {
          setQuizVoiceSignal((p) => ({
            seq: p.seq + 1,
            action: 'next_question',
            issuedAt: Date.now(),
          }));
        } else {
          setSidebarSection('dashboard');
          setActiveTab('listen');
          setWalkthroughCommand((p) => ({
            seq: p.seq + 1,
            action: 'next_section',
            issuedAt: Date.now(),
          }));
        }
        return;
      }

      if (keyLower === 'p') {
        e.preventDefault();
        if (!activeDocument) {
          announce('No document is open.', true, { kind: 'command' });
          return;
        }
        if (activeTab === 'quiz') {
          setQuizVoiceSignal((p) => ({
            seq: p.seq + 1,
            action: 'previous_question',
            issuedAt: Date.now(),
          }));
        } else {
          setSidebarSection('dashboard');
          setActiveTab('listen');
          setWalkthroughCommand((p) => ({
            seq: p.seq + 1,
            action: 'prev_section',
            issuedAt: Date.now(),
          }));
        }
        return;
      }

      if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        const nextPace = Math.min(1.5, Number((settings.pace + 0.15).toFixed(2)));
        updateSettings({ ...settings, pace: nextPace });
        announce(`Speed ${nextPace}x.`, true, { kind: 'command', rate: nextPace });
        return;
      }

      if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        const nextPace = Math.max(0.75, Number((settings.pace - 0.15).toFixed(2)));
        updateSettings({ ...settings, pace: nextPace });
        announce(`Speed ${nextPace}x.`, true, { kind: 'command', rate: nextPace });
        return;
      }

      if (keyLower === 'r') {
        e.preventDefault();
        if (activeTab === 'quiz' && activeDocument) {
          setQuizVoiceSignal((p) => ({
            seq: p.seq + 1,
            action: 'repeat_question',
            issuedAt: Date.now(),
          }));
        } else if (activeDocument) {
          setSidebarSection('dashboard');
          setActiveTab('listen');
          setWalkthroughCommand((p) => ({
            seq: p.seq + 1,
            action: 'repeat_last_sentence',
            issuedAt: Date.now(),
          }));
        } else if (lastSpokenSentenceRef.current) {
          announce(lastSpokenSentenceRef.current, true, { kind: 'walkthrough' });
        }
        return;
      }

      if (keyLower === 'q') {
        e.preventDefault();
        if (!activeDocument) {
          announce('Open a document first before starting a quiz.', true, { kind: 'command' });
          return;
        }
        setSidebarSection('dashboard');
        setActiveTab('quiz');
        announce('Opened Practice Quiz.', true, { kind: 'command' });
        return;
      }

      if (keyLower === 'h') {
        e.preventDefault();
        setVoicePaletteOpen(true);
        announce(
          'Help. Press T to talk, or keys 1 to 7 to switch study tabs. Other shortcuts: N next section, P previous section, plus or minus speed, R repeat last sentence, Q start quiz, H help.',
          true,
          { kind: 'command' }
        );
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    a11y.learningMode,
    accessibilityMenuOpen,
    activeArtifacts.audio,
    activeArtifacts.learningCards,
    activeArtifacts.mindmap?.nodes?.length,
    activeArtifacts.notes?.sections?.length,
    activeArtifacts.quiz?.questions?.length,
    activeArtifacts.translations,
    activeArtifacts.tutorHistory?.length,
    activeDocument,
    activeTab,
    announce,
    blindOnboardingOpen,
    dyslexiaComfortOpen,
    pilotModalOpen,
    diagramModalState.open,
    mathModalState.open,
    settings,
    sourceDrawerOpen,
    stopAllAppSpeech,
    targetLanguage,
    updateSettings,
    vocabModalState.open,
    voicePaletteOpen,
  ]);

  const getDefaultRange = useCallback(
    (doc: UploadedDocument) => ({
      start: 1,
      end: Math.min(6, doc.pageCount),
    }),
    []
  );

  const activePageRange = activeDocument
    ? pageRangeByDoc[activeDocument.id] || {
        start: activeArtifacts.notes?.rangeStart ?? 1,
        end: activeArtifacts.notes?.rangeEnd ?? Math.min(6, activeDocument.pageCount),
      }
    : { start: 1, end: 6 };

  const updateDocArtifacts = useCallback(
    (docId: string, updater: (prev: DocumentLearningArtifacts) => DocumentLearningArtifacts) => {
      setArtifactsByDoc((prev) => {
        const nextForDoc = updater(prev[docId] || {});
        const targetDoc = documentsRef.current.find((d) => d.id === docId);
        // Keep compact < 50 KB offline Study Capsule up to date automatically
        if (targetDoc && (nextForDoc.notes?.sections?.length || nextForDoc.learningCards?.length)) {
          nextForDoc.studyCapsule = buildCompactStudyCapsule(targetDoc, nextForDoc);
        }
        const nextAll = { ...prev, [docId]: nextForDoc };
        artifactsRef.current = nextAll;
        if (targetDoc) {
          void persistDocumentRecord(targetDoc, nextForDoc, reviewsRef.current[docId] || {});
        }
        return nextAll;
      });
    },
    []
  );

  const setTaskLoading = (key: string, val: boolean) =>
    setLoadingMap((prev) => ({ ...prev, [key]: val }));

  const setTaskError = (key: string, msg: string | null) =>
    setErrorMap((prev) => ({ ...prev, [key]: msg }));

  const mergeUniqueSections = useCallback(
    (existing: SimplifiedSection[], incoming: SimplifiedSection[]): SimplifiedSection[] => {
      const seen = new Set<string>();
      const combined: SimplifiedSection[] = [];
      for (const sec of [...existing, ...incoming]) {
        const dedupeKey = `${sec.title.toLowerCase().trim()}::${sec.pageStart ?? sec.page}::${sec.pageEnd ?? sec.page}`;
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);
        combined.push(sec);
      }
      combined.sort((a, b) => {
        const aStart = a.pageStart ?? a.page;
        const bStart = b.pageStart ?? b.page;
        if (aStart !== bStart) return aStart - bStart;
        return a.page - b.page;
      });
      return combined.map((sec, idx) => ({ ...sec, id: `sec-${idx + 1}` }));
    },
    []
  );

  const runSimplify = useCallback(
    async (
      doc: UploadedDocument,
      options?: { pageStart?: number; pageEnd?: number; append?: boolean }
    ) => {
      const taskKey = `notes:${doc.id}`;
      if (!hasValidLocalPages(doc)) {
        setMissingLocalDocument(true);
        setTaskError(taskKey, 'Document pages are missing locally. Please re-upload the document.');
        return;
      }

      const def = getDefaultRange(doc);
      const reqStart = Math.max(1, Math.min(doc.pageCount, options?.pageStart ?? def.start));
      const reqEnd = Math.max(reqStart, Math.min(doc.pageCount, options?.pageEnd ?? def.end));
      const append = Boolean(options?.append);
      const rangePages = doc.pages.filter(
        (p) => p.pageNumber >= reqStart && p.pageNumber <= reqEnd
      );
      const docPageMap = new Map(rangePages.map((p) => [p.pageNumber, p]));
      const verifyIncoming = (items: SimplifiedSection[]) =>
        items.filter((s) => isNoteVerifiedForRange(s, docPageMap, reqStart, reqEnd));

      notesAbortRef.current[doc.id]?.abort();
      const controller = new AbortController();
      notesAbortRef.current[doc.id] = controller;

      setPageRangeByDoc((prev) => ({
        ...prev,
        [doc.id]: { start: reqStart, end: reqEnd },
      }));
      setTaskLoading(taskKey, true);
      setTaskError(taskKey, null);
      announce(`Generating study notes for pages ${reqStart} to ${reqEnd}.`);
      setNotesProgressByDoc((prev) => ({
        ...prev,
        [doc.id]: {
          completedChunks: 0,
          totalChunks: 0,
          statusMessage: `Preparing pages ${reqStart}–${reqEnd}...`,
          isRateLimited: false,
          rangeStart: reqStart,
          rangeEnd: reqEnd,
        },
      }));

      try {
        const res = await fetch('/api/learning/simplify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            documentId: doc.id,
            title: doc.title,
            pages: rangePages,
            totalPages: doc.pageCount,
            pageStart: reqStart,
            pageEnd: reqEnd,
            stream: true,
          }),
          signal: controller.signal,
        });

        const contentType = res.headers.get('content-type') || '';
        if (!res.ok || !contentType.includes('text/event-stream') || !res.body) {
          const data = (await res.json().catch(() => ({}))) as {
            notes?: SimplifiedNotesResult;
            error?: { message?: string };
          };
          if (res.ok && data.notes) {
            const verifiedIncoming = verifyIncoming(data.notes.sections);
            updateDocArtifacts(doc.id, (prev) => {
              const prevNotes = prev.notes;
              const nextSections =
                append && prevNotes
                  ? mergeUniqueSections(prevNotes.sections, verifiedIncoming)
                  : verifiedIncoming;
              return {
                ...prev,
                notes: {
                  ...data.notes!,
                  sections: nextSections,
                  rangeStart:
                    append && prevNotes?.rangeStart
                      ? Math.min(prevNotes.rangeStart, data.notes!.rangeStart ?? reqStart)
                      : data.notes!.rangeStart ?? reqStart,
                  rangeEnd:
                    append && prevNotes?.rangeEnd
                      ? Math.max(prevNotes.rangeEnd, data.notes!.rangeEnd ?? reqEnd)
                      : data.notes!.rangeEnd ?? reqEnd,
                },
              };
            });
            return;
          }
          throw new Error(data.error?.message || 'Could not generate simplified notes.');
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        const processEventBlock = (block: string) => {
          const lines = block.split(/\r?\n/);
          let eventName = 'message';
          const dataLines: string[] = [];
          for (const line of lines) {
            if (line.startsWith('event:')) {
              eventName = line.slice(6).trim();
            } else if (line.startsWith('data:')) {
              dataLines.push(line.slice(5).trim());
            }
          }
          if (dataLines.length === 0) return;
          const payload = JSON.parse(dataLines.join('\n')) as Record<string, unknown>;

          if (eventName === 'meta') {
            const totalChunks = Number(payload.totalChunks) || 0;
            const outline = Array.isArray(payload.outline)
              ? (payload.outline as ChapterOutlineItem[])
              : [];
            setNotesProgressByDoc((prev) => ({
              ...prev,
              [doc.id]: {
                completedChunks: 0,
                totalChunks,
                statusMessage:
                  totalChunks > 0
                    ? `Generated 0 of ${totalChunks} sections`
                    : `Checking pages ${reqStart}–${reqEnd}...`,
                isRateLimited: false,
                rangeStart: reqStart,
                rangeEnd: reqEnd,
              },
            }));
            updateDocArtifacts(doc.id, (prev) => ({
              ...prev,
              notes: {
                documentId: doc.id,
                insufficientContext: false,
                notice: '',
                outline: outline.length > 0 ? outline : prev.notes?.outline || [],
                sections: append && prev.notes ? prev.notes.sections : [],
                rangeStart:
                  append && prev.notes?.rangeStart
                    ? Math.min(prev.notes.rangeStart, reqStart)
                    : reqStart,
                rangeEnd:
                  append && prev.notes?.rangeEnd
                    ? Math.max(prev.notes.rangeEnd, reqEnd)
                    : reqEnd,
                totalPages: doc.pageCount,
                generatedAt: prev.notes?.generatedAt || new Date().toISOString(),
              },
            }));
          } else if (eventName === 'status') {
            const message = String(payload.message || '');
            setNotesProgressByDoc((prev) => ({
              ...prev,
              [doc.id]: {
                completedChunks: Number(payload.completedChunks) || 0,
                totalChunks: Number(payload.totalChunks) || 0,
                statusMessage: message,
                isRateLimited: message.toLowerCase().includes('rate limit'),
                rangeStart: reqStart,
                rangeEnd: reqEnd,
              },
            }));
          } else if (eventName === 'chunk') {
            const completedChunks = Number(payload.completedChunks) || 0;
            const totalChunks = Number(payload.totalChunks) || 0;
            const incomingSections = verifyIncoming(
              Array.isArray(payload.sections) ? (payload.sections as SimplifiedSection[]) : []
            );
            setNotesProgressByDoc((prev) => ({
              ...prev,
              [doc.id]: {
                completedChunks,
                totalChunks,
                statusMessage: `Generated ${completedChunks} of ${totalChunks} sections`,
                isRateLimited: false,
                rangeStart: reqStart,
                rangeEnd: reqEnd,
              },
            }));
            if (incomingSections.length > 0) {
              updateDocArtifacts(doc.id, (prev) => {
                const prevSections = prev.notes?.sections || [];
                const merged = mergeUniqueSections(prevSections, incomingSections);
                return {
                  ...prev,
                  notes: {
                    documentId: doc.id,
                    insufficientContext: false,
                    notice: prev.notes?.notice || '',
                    outline: prev.notes?.outline || [],
                    sections: merged,
                    rangeStart:
                      append && prev.notes?.rangeStart
                        ? Math.min(prev.notes.rangeStart, reqStart)
                        : reqStart,
                    rangeEnd:
                      append && prev.notes?.rangeEnd
                        ? Math.max(prev.notes.rangeEnd, reqEnd)
                        : reqEnd,
                    totalPages: doc.pageCount,
                    generatedAt: new Date().toISOString(),
                  },
                };
              });
            }
          } else if (eventName === 'done') {
            const finalNotes = payload.notes as SimplifiedNotesResult | undefined;
            if (finalNotes) {
              const verifiedFinal = verifyIncoming(finalNotes.sections);
              announce(`Study notes ready, ${verifiedFinal.length} sections.`);
              updateDocArtifacts(doc.id, (prev) => {
                const prevNotes = prev.notes;
                const nextSections =
                  append && prevNotes
                    ? mergeUniqueSections(prevNotes.sections, verifiedFinal)
                    : verifiedFinal;
                return {
                  ...prev,
                  notes: {
                    ...finalNotes,
                    sections: nextSections,
                    insufficientContext: nextSections.length === 0,
                    rangeStart:
                      append && prevNotes?.rangeStart
                        ? Math.min(prevNotes.rangeStart, finalNotes.rangeStart ?? reqStart)
                        : finalNotes.rangeStart ?? reqStart,
                    rangeEnd:
                      append && prevNotes?.rangeEnd
                        ? Math.max(prevNotes.rangeEnd, finalNotes.rangeEnd ?? reqEnd)
                        : finalNotes.rangeEnd ?? reqEnd,
                    totalPages: finalNotes.totalPages ?? doc.pageCount,
                  },
                };
              });
            }
          } else if (eventName === 'error') {
            throw new Error(String(payload.message || 'Could not generate simplified notes.'));
          }
        };

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const blocks = buffer.split(/\r?\n\r?\n/);
          buffer = blocks.pop() || '';
          for (const block of blocks) {
            if (block.trim()) processEventBlock(block);
          }
        }
        if (buffer.trim()) processEventBlock(buffer);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        const friendly = toFriendlyAiError(err);
        setTaskError(taskKey, friendly);
        announce(`Error generating notes: ${friendly}`, false, { kind: 'error' });
      } finally {
        if (notesAbortRef.current[doc.id] === controller) {
          setTaskLoading(taskKey, false);
          setNotesProgressByDoc((prev) => ({ ...prev, [doc.id]: undefined }));
        }
      }
    },
    [announce, getDefaultRange, mergeUniqueSections, updateDocArtifacts]
  );

  const runTranslate = useCallback(
    async (doc: UploadedDocument, lang: TargetLanguage) => {
      const taskKey = `translate:${doc.id}:${lang}`;
      if (!hasValidLocalPages(doc)) {
        setMissingLocalDocument(true);
        setTaskError(taskKey, 'Document pages are missing locally. Please re-upload the document.');
        return;
      }

      setTaskLoading(taskKey, true);
      setTaskError(taskKey, null);
      announce(`Translating study notes into ${lang}.`);

      try {
        const existingNotes = artifactsRef.current[doc.id]?.notes;
        const range = pageRangeByDoc[doc.id] || {
          start: existingNotes?.rangeStart ?? 1,
          end: existingNotes?.rangeEnd ?? Math.min(6, doc.pageCount),
        };
        const rangePages = existingNotes
          ? undefined
          : doc.pages.filter((p) => p.pageNumber >= range.start && p.pageNumber <= range.end);

        const res = await fetch('/api/learning/translate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            documentId: doc.id,
            title: doc.title,
            targetLanguage: lang,
            notes: existingNotes,
            pages: rangePages,
            totalPages: doc.pageCount,
            pageStart: range.start,
            pageEnd: range.end,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          notes?: SimplifiedNotesResult;
          translation?: TranslationResult;
          error?: { code?: string; message?: string };
        };
        if (!res.ok || !data.translation) {
          if (data.error?.code === 'MISSING_LOCAL_DOCUMENT') setMissingLocalDocument(true);
          throw new Error(data.error?.message || 'Could not translate notes.');
        }
        updateDocArtifacts(doc.id, (prev) => ({
          ...prev,
          ...(data.notes && !prev.notes ? { notes: data.notes } : {}),
          translations: { ...(prev.translations || {}), [lang]: data.translation },
        }));
        announce(`Translation to ${lang} complete.`);
      } catch (err) {
        const friendly = toFriendlyAiError(err);
        setTaskError(taskKey, friendly);
        announce(`Translation failed: ${friendly}`, false, { kind: 'error' });
      } finally {
        setTaskLoading(taskKey, false);
      }
    },
    [announce, pageRangeByDoc, updateDocArtifacts]
  );

  const inFlightAudioRef = useRef<Record<string, Promise<void> | undefined>>({});
  const ttsCooldownRef = useRef<{ untilMs: number; message: string } | null>(null);

  const runAudio = useCallback(
    async (
      doc: UploadedDocument,
      lang: TargetLanguage,
      options?: { force?: boolean; autoPlay?: boolean }
    ) => {
      const taskKey = `listen:${doc.id}:${lang}`;
      if (!hasValidLocalPages(doc)) {
        setMissingLocalDocument(true);
        setTaskError(taskKey, 'Document pages are missing locally. Please re-upload the document.');
        return;
      }

      if (inFlightAudioRef.current[taskKey]) {
        return inFlightAudioRef.current[taskKey];
      }

      const docArtifacts = artifactsRef.current[doc.id] || {};
      const existingAudio = docArtifacts.audio?.[lang];
      const existingTranslation = docArtifacts.translations?.[lang];
      const existingNotes = docArtifacts.notes;

      const sameSpeakerExisting =
        existingAudio &&
        existingAudio.targetLanguage === lang &&
        existingAudio.speaker === settings.speaker
          ? existingAudio.sections.filter(
              (s) => Array.isArray(s.audioChunks) && s.audioChunks.length > 0
            )
          : [];

      const cachedSectionMap = new Map(sameSpeakerExisting.map((s) => [s.sectionId, s]));
      const expectedSectionIds = existingTranslation
        ? existingTranslation.sections.map((s) => s.id)
        : existingNotes
          ? existingNotes.sections.map((s) => s.id)
          : null;

      const missingSectionIds =
        !options?.force && expectedSectionIds
          ? expectedSectionIds.filter((id) => !cachedSectionMap.has(id))
          : null;

      const isFullyCached = Boolean(
        !options?.force &&
          sameSpeakerExisting.length > 0 &&
          (expectedSectionIds ? missingSectionIds?.length === 0 : true)
      );

      if (isFullyCached) {
        setTaskError(taskKey, null);
        if (options?.autoPlay) {
          setAudioAutoPlaySignal((n) => n + 1);
        }
        return;
      }

      if (ttsCooldownRef.current && Date.now() < ttsCooldownRef.current.untilMs) {
        setTaskError(taskKey, ttsCooldownRef.current.message);
        return;
      }

      setTaskLoading(taskKey, true);
      setTaskError(taskKey, null);
      announce(`Generating audio narration in ${lang}.`);
      if (options?.autoPlay) {
        setAudioAutoPlaySignal((n) => n + 1);
      }

      setAudioProgressByDoc((prev) => ({
        ...prev,
        [taskKey]: {
          completed: sameSpeakerExisting.length,
          total: expectedSectionIds?.length || 0,
          statusMessage: 'Preparing audio sections...',
        },
      }));

      const work = (async () => {
        try {
          const range = pageRangeByDoc[doc.id] || {
            start: existingNotes?.rangeStart ?? 1,
            end: existingNotes?.rangeEnd ?? Math.min(6, doc.pageCount),
          };
          const rangePages =
            existingTranslation || existingNotes
              ? undefined
              : doc.pages.filter((p) => p.pageNumber >= range.start && p.pageNumber <= range.end);

          const mergeSectionsInOrder = (
            baseMap: Map<string, AudioSectionItem>,
            orderIds: string[] | null,
            incoming: AudioSectionItem
          ): AudioSectionItem[] => {
            baseMap.set(incoming.sectionId, incoming);
            if (!orderIds) return Array.from(baseMap.values());
            const ordered: AudioSectionItem[] = [];
            for (const id of orderIds) {
              const hit = baseMap.get(id);
              if (hit) ordered.push(hit);
            }
            for (const [id, item] of baseMap.entries()) {
              if (!orderIds.includes(id)) ordered.push(item);
            }
            return ordered;
          };

          const workingSectionMap = options?.force
            ? new Map<string, AudioSectionItem>()
            : new Map(cachedSectionMap);
          let orderIds: string[] | null = expectedSectionIds;
          let latestProvider: string | undefined = existingAudio?.providerUsed;
          let latestFallbackNotice: string | undefined = existingAudio?.fallbackNotice;

          const res = await fetch('/api/learning/audio', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              documentId: doc.id,
              title: doc.title,
              targetLanguage: lang,
              speaker: settings.speaker,
              pace: settings.pace,
              translation: existingTranslation,
              notes: existingTranslation ? undefined : existingNotes,
              pages: rangePages,
              totalPages: doc.pageCount,
              pageStart: range.start,
              pageEnd: range.end,
              requestedSectionIds:
                missingSectionIds && missingSectionIds.length > 0 ? missingSectionIds : undefined,
              stream: true,
            }),
          });

          const contentType = res.headers.get('content-type') || '';
          if (!res.ok || !contentType.includes('text/event-stream') || !res.body) {
            const data = (await res.json().catch(() => ({}))) as {
              notes?: SimplifiedNotesResult;
              translation?: TranslationResult;
              audio?: AudioResult;
              error?: { code?: string; message?: string };
            };
            if (!res.ok || !data.audio) {
              if (data.error?.code === 'MISSING_LOCAL_DOCUMENT') setMissingLocalDocument(true);
              const msg = data.error?.message || 'Could not generate audio narration.';
              if (res.status === 429 || data.error?.code === 'ALL_TTS_PROVIDERS_UNAVAILABLE') {
                ttsCooldownRef.current = {
                  untilMs: Date.now() + 5 * 60 * 1000,
                  message: msg,
                };
              }
              throw new Error(msg);
            }
            ttsCooldownRef.current = null;
            for (const sec of data.audio.sections) {
              mergeSectionsInOrder(workingSectionMap, orderIds, sec);
            }
            updateDocArtifacts(doc.id, (prev) => ({
              ...prev,
              ...(data.notes && !prev.notes ? { notes: data.notes } : {}),
              ...(data.translation
                ? { translations: { ...(prev.translations || {}), [lang]: data.translation } }
                : {}),
              audio: {
                ...(prev.audio || {}),
                [lang]: {
                  ...data.audio!,
                  sections: mergeSectionsInOrder(workingSectionMap, orderIds, data.audio!.sections[0] || ({} as AudioSectionItem)).filter((s) => Boolean(s.sectionId)),
                },
              },
            }));
            return;
          }

          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';
          let totalToSynthesize = missingSectionIds?.length || expectedSectionIds?.length || 0;

          const handleSseEvent = (block: string) => {
            const lines = block.split(/\r?\n/);
            let eventName = 'message';
            const dataLines: string[] = [];
            for (const line of lines) {
              if (line.startsWith('event:')) eventName = line.slice(6).trim();
              else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
            }
            if (dataLines.length === 0) return;
            const payload = JSON.parse(dataLines.join('\n')) as Record<string, unknown>;

            if (eventName === 'meta') {
              const incomingNotes = payload.notes as SimplifiedNotesResult | undefined;
              const incomingTranslation = payload.translation as TranslationResult | undefined;
              if (incomingTranslation) {
                orderIds = incomingTranslation.sections.map((s) => s.id);
              }
              totalToSynthesize = Number(payload.totalSections) || totalToSynthesize;
              if (incomingNotes || incomingTranslation) {
                updateDocArtifacts(doc.id, (prev) => ({
                  ...prev,
                  ...(incomingNotes && !prev.notes ? { notes: incomingNotes } : {}),
                  ...(incomingTranslation
                    ? { translations: { ...(prev.translations || {}), [lang]: incomingTranslation } }
                    : {}),
                }));
              }
              setAudioProgressByDoc((prev) => ({
                ...prev,
                [taskKey]: {
                  completed: workingSectionMap.size,
                  total: orderIds?.length || totalToSynthesize,
                  statusMessage:
                    totalToSynthesize > 0
                      ? `Generating section 1 of ${totalToSynthesize}...`
                      : 'Preparing audio...',
                },
              }));
            } else if (eventName === 'section') {
              ttsCooldownRef.current = null;
              const sec = payload.section as AudioSectionItem;
              const completedCount = Number(payload.completedCount) || 1;
              const totalCount = Number(payload.totalSections) || totalToSynthesize;
              if (typeof payload.providerUsed === 'string') latestProvider = payload.providerUsed;
              if (typeof payload.fallbackNotice === 'string') latestFallbackNotice = payload.fallbackNotice;

              const merged = mergeSectionsInOrder(workingSectionMap, orderIds, sec);
              const grandTotal = orderIds?.length || totalCount;

              updateDocArtifacts(doc.id, (prev) => ({
                ...prev,
                audio: {
                  ...(prev.audio || {}),
                  [lang]: {
                    documentId: doc.id,
                    targetLanguage: lang,
                    speaker: settings.speaker,
                    pace: settings.pace,
                    sections: merged,
                    providerUsed: latestProvider,
                    fallbackNotice: latestFallbackNotice,
                    generatedAt: new Date().toISOString(),
                  },
                },
              }));

              setAudioProgressByDoc((prev) => ({
                ...prev,
                [taskKey]: {
                  completed: merged.length,
                  total: grandTotal,
                  statusMessage:
                    completedCount < totalCount
                      ? `Section ${completedCount} ready · Generating section ${completedCount + 1} of ${totalCount} in background...`
                      : `All ${grandTotal} sections ready`,
                },
              }));
            } else if (eventName === 'done') {
              ttsCooldownRef.current = null;
              const finalAudio = payload.audio as AudioResult | undefined;
              if (finalAudio) {
                for (const s of finalAudio.sections) {
                  workingSectionMap.set(s.sectionId, s);
                }
                const ordered = orderIds
                  ? orderIds
                      .map((id) => workingSectionMap.get(id))
                      .filter((s): s is AudioSectionItem => Boolean(s))
                  : Array.from(workingSectionMap.values());
                updateDocArtifacts(doc.id, (prev) => ({
                  ...prev,
                  audio: {
                    ...(prev.audio || {}),
                    [lang]: {
                      ...finalAudio,
                      sections: ordered.length > 0 ? ordered : finalAudio.sections,
                    },
                  },
                }));
                announce(`Audio narration in ${lang} is ready.`);
              }
            } else if (eventName === 'error') {
              const code = typeof payload.code === 'string' ? payload.code : undefined;
              const statusCode = Number(payload.statusCode) || 0;
              const msg =
                typeof payload.message === 'string'
                  ? payload.message
                  : 'Audio generation failed.';
              if (statusCode === 429 || code === 'ALL_TTS_PROVIDERS_UNAVAILABLE') {
                ttsCooldownRef.current = {
                  untilMs: Date.now() + 5 * 60 * 1000,
                  message: msg,
                };
              }
              throw new Error(msg);
            }
          };

          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const blocks = buffer.split('\n\n');
            buffer = blocks.pop() || '';
            for (const b of blocks) {
              if (b.trim()) handleSseEvent(b);
            }
          }
          if (buffer.trim()) handleSseEvent(buffer);
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : 'Audio generation failed.';
          setTaskError(taskKey, errMsg);
          announce(`Audio error: ${errMsg}`, false, { kind: 'error' });
        } finally {
          setTaskLoading(taskKey, false);
          setAudioProgressByDoc((prev) => ({ ...prev, [taskKey]: undefined }));
          delete inFlightAudioRef.current[taskKey];
        }
      })();

      inFlightAudioRef.current[taskKey] = work;
      return work;
    },
    [announce, pageRangeByDoc, settings.pace, settings.speaker, updateDocArtifacts]
  );

  const runMindMap = useCallback(
    async (doc: UploadedDocument, force = false) => {
      const taskKey = `mindmap:${doc.id}:${MINDMAP_PROMPT_VERSION}`;
      if (!hasValidLocalPages(doc)) {
        setMissingLocalDocument(true);
        setTaskError(taskKey, 'Document pages are missing locally. Please re-upload the document.');
        return;
      }

      const docHash = computeDocumentContentHash(doc.pages);
      const pageRange = getMindMapPageRangeKey(doc.pages);

      if (!force) {
        const existing = artifactsRef.current[doc.id]?.mindmap;
        const meta = artifactsRef.current[doc.id]?.mindmapMeta;
        if (
          existing &&
          meta?.docHash === docHash &&
          meta?.pageRange === pageRange &&
          meta?.promptVersion === MINDMAP_PROMPT_VERSION
        ) {
          return;
        }
      }

      setTaskLoading(taskKey, true);
      setTaskError(taskKey, null);
      announce('Generating concept mind map.');
      if (force) {
        updateDocArtifacts(doc.id, (prev) => ({
          ...prev,
          mindmapTranslations: undefined,
        }));
      }

      try {
        const tGenStart = performance.now();
        const res = await fetch('/api/learning/mindmap', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            documentId: doc.id,
            title: doc.title,
            pages: doc.pages,
            targetLanguage: 'en-IN',
            promptVersion: MINDMAP_PROMPT_VERSION,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          mindmap?: MindMapResult;
          timing?: { geminiMapSec?: number };
          error?: { code?: string; message?: string };
        };
        if (!res.ok || !data.mindmap) {
          if (data.error?.code === 'MISSING_LOCAL_DOCUMENT') setMissingLocalDocument(true);
          throw new Error(data.error?.message || 'Could not generate mind map.');
        }
        const geminiMapSec =
          data.timing?.geminiMapSec ?? Number(((performance.now() - tGenStart) / 1000).toFixed(2));
        console.info(`[MindMap Timing] Gemini map generation: ${geminiMapSec}s`);
        updateDocArtifacts(doc.id, (prev) => ({
          ...prev,
          mindmap: data.mindmap,
          mindmapMeta: {
            docHash,
            pageRange,
            promptVersion: MINDMAP_PROMPT_VERSION,
            geminiMapSec,
          },
          ...(force ? { mindmapTranslations: undefined } : {}),
        }));
        announce(`Concept mind map ready with ${data.mindmap.nodes.length} topics.`);
      } catch (err) {
        const friendly = toFriendlyAiError(err);
        setTaskError(taskKey, friendly);
        announce(`Mind map error: ${friendly}`, false, { kind: 'error' });
      } finally {
        setTaskLoading(taskKey, false);
      }
    },
    [announce, updateDocArtifacts]
  );

  const runQuiz = useCallback(
    async (doc: UploadedDocument, lang: TargetLanguage = targetLanguage) => {
      const taskKey = `quiz:${doc.id}`;
      if (!hasValidLocalPages(doc)) {
        setMissingLocalDocument(true);
        setTaskError(taskKey, 'Document pages are missing locally. Please re-upload the document.');
        return;
      }

      setTaskLoading(taskKey, true);
      setTaskError(taskKey, null);
      announce('Generating practice quiz.');

      try {
        const res = await fetch('/api/learning/quiz', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            documentId: doc.id,
            title: doc.title,
            pages: doc.pages,
            targetLanguage: lang,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          quiz?: QuizResult;
          error?: { code?: string; message?: string };
        };
        if (!res.ok || !data.quiz) {
          if (data.error?.code === 'MISSING_LOCAL_DOCUMENT') setMissingLocalDocument(true);
          throw new Error(data.error?.message || 'Could not generate quiz.');
        }
        updateDocArtifacts(doc.id, (prev) => ({
          ...prev,
          quiz: { ...data.quiz!, targetLanguage: data.quiz!.targetLanguage || lang },
          quizAnswers: undefined,
          quizSubmission: undefined,
        }));
        announce(`Practice quiz ready with ${data.quiz.questions.length} questions.`);
      } catch (err) {
        const friendly = toFriendlyAiError(err);
        setTaskError(taskKey, friendly);
        announce(`Quiz error: ${friendly}`, false, { kind: 'error' });
      } finally {
        setTaskLoading(taskKey, false);
      }
    },
    [announce, targetLanguage, updateDocArtifacts]
  );

  const runLearningCards = useCallback(
    async (doc: UploadedDocument) => {
      const taskKey = `cards:${doc.id}`;
      if (!hasValidLocalPages(doc)) return;
      setTaskLoading(taskKey, true);
      setTaskError(taskKey, null);
      announce('Generating learning cards.');
      try {
        const res = await fetch('/api/learning/learning-cards', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            documentId: doc.id,
            title: doc.title,
            pages: doc.pages,
            totalPages: doc.pageCount,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          cards?: LearningCardItem[];
          error?: { message?: string };
        };
        if (!res.ok || !data.cards) {
          throw new Error(data.error?.message || 'Could not generate learning cards.');
        }
        updateDocArtifacts(doc.id, (prev) => ({ ...prev, learningCards: data.cards }));
        announce(`Learning cards ready, ${data.cards.length} cards.`);
      } catch (err) {
        const friendly = toFriendlyAiError(err);
        setTaskError(taskKey, friendly);
        announce(`Learning cards error: ${friendly}`, false, { kind: 'error' });
      } finally {
        setTaskLoading(taskKey, false);
      }
    },
    [announce, updateDocArtifacts]
  );

  const handleDocumentUploaded = (doc: UploadedDocument) => {
    const updated = [doc, ...documents.filter((d) => d.id !== doc.id)];
    documentsRef.current = updated;
    setDocuments(updated);
    setActiveDocId(doc.id);
    saveActiveDocId(doc.id);
    setMissingLocalDocument(false);
    setSidebarSection('dashboard');
    setActiveTab('notes');
    setShowUploadBox(false);
    void persistDocumentRecord(
      doc,
      artifactsRef.current[doc.id] || {},
      reviewsRef.current[doc.id] || {}
    );
    autoTriggeredRef.current.add(`notes:${doc.id}`);
    announce(`Uploaded ${doc.title} with ${doc.pageCount} pages. Generating notes.`, a11y.learningMode === 'blind');
    void runSimplify(doc);
  };

  const handleDocumentUpdated = (updatedDoc: UploadedDocument) => {
    notesAbortRef.current[updatedDoc.id]?.abort();
    for (const key of Array.from(autoTriggeredRef.current)) {
      if (key.includes(`:${updatedDoc.id}`)) autoTriggeredRef.current.delete(key);
    }
    const updatedList = documents.map((d) => (d.id === updatedDoc.id ? updatedDoc : d));
    documentsRef.current = updatedList;
    setDocuments(updatedList);
    updateDocArtifacts(updatedDoc.id, () => ({}));
  };

  const handleSelectDocument = (doc: UploadedDocument) => {
    setActiveDocId(doc.id);
    saveActiveDocId(doc.id);
    setMissingLocalDocument(!hasValidLocalPages(doc));
    setSidebarSection('dashboard');
    setShowUploadBox(false);
    announce(`Opened ${doc.title}.`);
  };

  const handleDeleteDocument = (docId: string) => {
    notesAbortRef.current[docId]?.abort();
    const remaining = documents.filter((d) => d.id !== docId);
    documentsRef.current = remaining;
    setDocuments(remaining);
    void deleteDocumentFromStorage(docId);
    if (activeDocId === docId) {
      const nextId = remaining[0]?.id ?? null;
      setActiveDocId(nextId);
      saveActiveDocId(nextId);
      setMissingLocalDocument(nextId ? !hasValidLocalPages(remaining[0]) : false);
    }
  };

  const handleToggleReviewed = (key: ReviewArtifactKey) => {
    if (!activeDocument) return;
    const current = reviewsRef.current[activeDocument.id] || {};
    const updated = { ...current, [key]: !current[key] };
    const nextAll = { ...reviewsRef.current, [activeDocument.id]: updated };
    reviewsRef.current = nextAll;
    setReviewsByDoc(nextAll);
    void persistDocumentRecord(
      activeDocument,
      artifactsRef.current[activeDocument.id] || {},
      updated
    );
  };

  const handleSelectDisplayLanguage = useCallback(
    (lang: DisplayLanguage, opts?: { silent?: boolean; liveOnly?: boolean }): boolean => {
      const isTargetEnglish = lang === 'en' || lang === 'en-IN';
      const normalizedTarget: TargetLanguage = isTargetEnglish
        ? 'en-IN'
        : isActiveTargetLanguage(lang)
          ? lang
          : 'en-IN';
      const currentTarget: TargetLanguage =
        displayLanguage === 'en' || displayLanguage === 'en-IN' ? 'en-IN' : targetLanguage;

      if (normalizedTarget === currentTarget) {
        return false;
      }

      setTargetLanguage(normalizedTarget);
      setDisplayLanguage(normalizedTarget === 'en-IN' ? 'en' : normalizedTarget);
      saveSelectedLanguage(normalizedTarget);
      setSettings((prev) => {
        const next: AppSettings = { ...prev, defaultLanguage: normalizedTarget };
        saveSettings(next);
        return next;
      });

      const langName = getClientLanguageMeta(normalizedTarget).name;
      if (!opts?.silent) {
        const msg = `Language changed to ${langName}.`;
        if (opts?.liveOnly) {
          setAnnouncement(msg);
        } else {
          announce(msg);
        }
      }
      return true;
    },
    [announce, displayLanguage, targetLanguage]
  );

  // Auto-generate active tab content once on first visit
  useEffect(() => {
    if (
      !storageReady ||
      !activeDocument ||
      !hasValidLocalPages(activeDocument) ||
      missingLocalDocument ||
      sidebarSection !== 'dashboard'
    ) {
      return;
    }

    if (
      activeTab === 'notes' &&
      !activeArtifacts.notes &&
      !loadingMap[`notes:${activeDocument.id}`] &&
      !autoTriggeredRef.current.has(`notes:${activeDocument.id}`)
    ) {
      autoTriggeredRef.current.add(`notes:${activeDocument.id}`);
      void runSimplify(activeDocument);
    } else if (
      activeTab === 'translate' &&
      displayLanguage !== 'en' &&
      !activeArtifacts.translations?.[targetLanguage] &&
      !loadingMap[`translate:${activeDocument.id}:${targetLanguage}`] &&
      !autoTriggeredRef.current.has(`translate:${activeDocument.id}:${targetLanguage}`)
    ) {
      autoTriggeredRef.current.add(`translate:${activeDocument.id}:${targetLanguage}`);
      void runTranslate(activeDocument, targetLanguage);
    } else if (
      activeTab === 'mindmap' &&
      !activeArtifacts.mindmap &&
      !loadingMap[`mindmap:${activeDocument.id}:${MINDMAP_PROMPT_VERSION}`] &&
      !autoTriggeredRef.current.has(`mindmap:${activeDocument.id}:${MINDMAP_PROMPT_VERSION}`)
    ) {
      autoTriggeredRef.current.add(`mindmap:${activeDocument.id}:${MINDMAP_PROMPT_VERSION}`);
      void runMindMap(activeDocument);
    } else if (
      activeTab === 'quiz' &&
      (!activeArtifacts.quiz || (activeArtifacts.quiz.targetLanguage || 'en-IN') !== targetLanguage) &&
      !loadingMap[`quiz:${activeDocument.id}`] &&
      !autoTriggeredRef.current.has(`quiz:${activeDocument.id}:${targetLanguage}`)
    ) {
      autoTriggeredRef.current.add(`quiz:${activeDocument.id}:${targetLanguage}`);
      void runQuiz(activeDocument, targetLanguage);
    } else if (
      activeTab === 'cards' &&
      !activeArtifacts.learningCards &&
      !loadingMap[`cards:${activeDocument.id}`] &&
      !autoTriggeredRef.current.has(`cards:${activeDocument.id}`)
    ) {
      autoTriggeredRef.current.add(`cards:${activeDocument.id}`);
      void runLearningCards(activeDocument);
    }
  }, [
    activeArtifacts.learningCards,
    activeArtifacts.mindmap,
    activeArtifacts.notes,
    activeArtifacts.quiz,
    activeArtifacts.translations,
    activeDocument,
    activeTab,
    displayLanguage,
    loadingMap,
    missingLocalDocument,
    runLearningCards,
    runMindMap,
    runQuiz,
    runSimplify,
    runTranslate,
    sidebarSection,
    storageReady,
    targetLanguage,
  ]);

  const getTabAnnouncement = useCallback(
    (tabId: WorkspaceTab): string => {
      switch (tabId) {
        case 'notes': {
          const count = activeArtifacts.notes?.sections?.length ?? 0;
          return count > 0
            ? `Notes. ${count} ${count === 1 ? 'section' : 'sections'}.`
            : 'Notes.';
        }
        case 'translate': {
          const count = activeArtifacts.translations?.[targetLanguage]?.sections?.length ?? 0;
          return count > 0
            ? `Translate. ${count} ${count === 1 ? 'section' : 'sections'}.`
            : 'Translate.';
        }
        case 'listen': {
          const audioCount = activeArtifacts.audio?.[targetLanguage]?.sections?.length ?? 0;
          const notesCount = activeArtifacts.notes?.sections?.length ?? 0;
          const count = audioCount || notesCount;
          return count > 0
            ? `Listen. ${count} ${count === 1 ? 'section' : 'sections'}.`
            : 'Listen.';
        }
        case 'mindmap': {
          const nodeCount = activeArtifacts.mindmap?.nodes?.length ?? 0;
          return nodeCount > 0
            ? `Mind map. ${nodeCount} ${nodeCount === 1 ? 'node' : 'nodes'}.`
            : 'Mind map.';
        }
        case 'quiz': {
          const count = activeArtifacts.quiz?.questions?.length ?? 0;
          return count > 0
            ? `Quiz. ${count} ${count === 1 ? 'question' : 'questions'}.`
            : 'Quiz.';
        }
        case 'tutor': {
          const count = activeArtifacts.tutorHistory?.length ?? 0;
          return count > 0
            ? `AI Tutor. ${count} ${count === 1 ? 'message' : 'messages'}.`
            : 'AI Tutor.';
        }
        case 'cards': {
          const count = activeArtifacts.learningCards?.length ?? 0;
          return count > 0
            ? `Cards. ${count} ${count === 1 ? 'card' : 'cards'}.`
            : 'Cards.';
        }
      }
    },
    [
      activeArtifacts.audio,
      activeArtifacts.learningCards?.length,
      activeArtifacts.mindmap?.nodes?.length,
      activeArtifacts.notes?.sections?.length,
      activeArtifacts.quiz?.questions?.length,
      activeArtifacts.translations,
      activeArtifacts.tutorHistory?.length,
      targetLanguage,
    ]
  );

  const selectWorkspaceTab = useCallback(
    (tabId: WorkspaceTab, opts?: { focusTabIdx?: number; focusPanel?: boolean; speak?: boolean }) => {
      setActiveTab(tabId);
      const summary = getTabAnnouncement(tabId);
      if (opts?.speak === false) {
        setAnnouncement(summary);
      } else {
        announce(summary, true, { kind: 'command' });
      }
      if (typeof opts?.focusTabIdx === 'number') {
        const idx = opts.focusTabIdx;
        requestAnimationFrame(() => {
          tabRefs.current[idx]?.focus();
        });
      } else if (opts?.focusPanel) {
        requestAnimationFrame(() => {
          tabPanelRef.current?.focus();
        });
      }
    },
    [announce, getTabAnnouncement]
  );

  // Conversational Voice Assistant plan dispatcher for Blind / Voice-First mode
  const executeVoiceAssistantPlan = useCallback(
    (plan: VoiceAssistantPlan): (() => void) | void => {
      // Automatically switch app language to match the user's spoken language (or requested change_language)
      const nextLang =
        plan.action === 'change_language' && plan.targetLanguage
          ? plan.targetLanguage
          : plan.spokenLanguage;
      const switchedLang = nextLang
        ? handleSelectDisplayLanguage(nextLang, { liveOnly: true })
        : false;
      if (switchedLang && nextLang) {
        const langName = getClientLanguageMeta(nextLang).name;
        const switchNotice = `Language changed to ${langName}.`;
        setAnnouncement(
          plan.action === 'change_language'
            ? switchNotice
            : `${switchNotice} ${plan.spokenReply}`
        );
      } else {
        setAnnouncement(plan.spokenReply);
      }

      switch (plan.action) {
        case 'open_tab': {
          const targetTab = plan.targetTab;
          if (!targetTab) return;
          if (!activeDocument || !hasValidLocalPages(activeDocument)) {
            setAnnouncement('Open or upload a document first.');
            return;
          }
          setShowUploadBox(false);
          setMissingLocalDocument(false);
          setSidebarSection('dashboard');
          setActiveTab(targetTab);
          setAnnouncement(getTabAnnouncement(targetTab));
          return;
        }

        case 'read_section': {
          if (!activeDocument) return;
          setSidebarSection('dashboard');
          setActiveTab('listen');
          const targetIdx = Math.max(0, (plan.sectionNumber || 1) - 1);
          return () => {
            setWalkthroughCommand((p) => ({
              seq: p.seq + 1,
              action: 'jump_to_section',
              sectionIndex: targetIdx,
              issuedAt: Date.now(),
            }));
          };
        }

        case 'next_section': {
          if (!activeDocument) return;
          if (activeTab === 'quiz') {
            return () => {
              setQuizVoiceSignal((p) => ({
                seq: p.seq + 1,
                action: 'next_question',
                issuedAt: Date.now(),
              }));
            };
          }
          setSidebarSection('dashboard');
          setActiveTab('listen');
          return () => {
            setWalkthroughCommand((p) => ({
              seq: p.seq + 1,
              action: 'next_section',
              issuedAt: Date.now(),
            }));
          };
        }

        case 'previous_section': {
          if (!activeDocument) return;
          if (activeTab === 'quiz') {
            return () => {
              setQuizVoiceSignal((p) => ({
                seq: p.seq + 1,
                action: 'previous_question',
                issuedAt: Date.now(),
              }));
            };
          }
          setSidebarSection('dashboard');
          setActiveTab('listen');
          return () => {
            setWalkthroughCommand((p) => ({
              seq: p.seq + 1,
              action: 'prev_section',
              issuedAt: Date.now(),
            }));
          };
        }

        case 'repeat': {
          if (activeTab === 'quiz' && activeDocument) {
            return () => {
              setQuizVoiceSignal((p) => ({
                seq: p.seq + 1,
                action: 'repeat_question',
                issuedAt: Date.now(),
              }));
            };
          }
          if (!activeDocument) return;
          setSidebarSection('dashboard');
          setActiveTab('listen');
          return () => {
            setWalkthroughCommand((p) => ({
              seq: p.seq + 1,
              action: 'repeat_last_sentence',
              issuedAt: Date.now(),
            }));
          };
        }

        case 'pause':
          setWalkthroughCommand((p) => ({
            seq: p.seq + 1,
            action: 'pause',
            issuedAt: Date.now(),
          }));
          return;

        case 'resume':
          if (!activeDocument) return;
          setSidebarSection('dashboard');
          setActiveTab('listen');
          return () => {
            setWalkthroughCommand((p) => ({
              seq: p.seq + 1,
              action: 'resume',
              issuedAt: Date.now(),
            }));
          };

        case 'speed': {
          const delta = plan.speedDirection === 'down' ? -0.15 : 0.15;
          const nextPace = Math.min(
            1.5,
            Math.max(0.75, Number((settings.pace + delta).toFixed(2)))
          );
          updateSettings({ ...settings, pace: nextPace });
          return;
        }

        case 'start_quiz':
          if (!activeDocument) return;
          setSidebarSection('dashboard');
          setActiveTab('quiz');
          return;

        case 'answer_quiz':
          if (!activeDocument) return;
          setSidebarSection('dashboard');
          setActiveTab('quiz');
          if (activeArtifacts.quiz && plan.optionIndex) {
            const idx = Math.min(3, Math.max(0, plan.optionIndex - 1));
            return () => {
              setQuizVoiceSignal((p) => ({
                seq: p.seq + 1,
                action: 'select_option',
                optionIndex: idx,
                issuedAt: Date.now(),
              }));
            };
          }
          return;

        case 'load_next_pages': {
          if (!activeDocument) return;
          const currentEnd = activeArtifacts.notes?.rangeEnd ?? activePageRange.end;
          if (currentEnd < activeDocument.pageCount) {
            const nextStart = Math.min(activeDocument.pageCount, currentEnd + 1);
            const nextEnd = Math.min(activeDocument.pageCount, nextStart + 5);
            void runSimplify(activeDocument, {
              pageStart: nextStart,
              pageEnd: nextEnd,
              append: true,
            });
          }
          return;
        }

        case 'stop_conversation':
          stopAllAppSpeech();
          return;

        case 'change_language':
        case 'explain_simply':
        case 'ask_question':
        case 'summarize_page':
        case 'what_can_you_do':
        default:
          // Grounded spokenReply is delivered aloud by VoiceCommandBar
          return;
      }
    },
    [
      activeArtifacts.notes?.rangeEnd,
      activeArtifacts.quiz,
      activeDocument,
      activePageRange.end,
      activeTab,
      displayLanguage,
      getTabAnnouncement,
      handleSelectDisplayLanguage,
      runSimplify,
      settings,
      stopAllAppSpeech,
      targetLanguage,
      updateSettings,
    ]
  );

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      const nextIdx = (idx + 1) % TABS.length;
      selectWorkspaceTab(TABS[nextIdx].id, { focusTabIdx: nextIdx });
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const prevIdx = (idx - 1 + TABS.length) % TABS.length;
      selectWorkspaceTab(TABS[prevIdx].id, { focusTabIdx: prevIdx });
    } else if (e.key === 'Home') {
      e.preventDefault();
      selectWorkspaceTab(TABS[0].id, { focusTabIdx: 0 });
    } else if (e.key === 'End') {
      e.preventDefault();
      const lastIdx = TABS.length - 1;
      selectWorkspaceTab(TABS[lastIdx].id, { focusTabIdx: lastIdx });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      selectWorkspaceTab(TABS[idx].id, { focusPanel: true });
    }
  };

  const showMissingDocumentNotice =
    storageReady &&
    sidebarSection === 'dashboard' &&
    !showUploadBox &&
    (missingLocalDocument || (Boolean(activeDocument) && !hasValidLocalPages(activeDocument)));

  const showingDocumentWorkspace =
    storageReady &&
    sidebarSection === 'dashboard' &&
    Boolean(activeDocument) &&
    hasValidLocalPages(activeDocument) &&
    !missingLocalDocument &&
    !showUploadBox;

  const rootPresetClass =
    a11y.colorPreset !== 'default' ? `ll-preset-${a11y.colorPreset}` : '';
  const rootClasses = [
    'min-h-screen bg-[var(--bg-page)] text-[var(--text-primary)] flex flex-col',
    rootPresetClass,
    a11y.highContrast ? 'll-high-contrast' : '',
    a11y.largeControls ? 'll-large-controls' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const rootStyle = {
    '--ll-font-size': `${a11y.fontSizePx}px`,
    '--ll-line-height': String(a11y.lineHeight),
    '--ll-letter-spacing': `${a11y.letterSpacingEm}em`,
    '--ll-word-spacing': `${a11y.wordSpacingEm}em`,
    '--ll-reading-font': getReadingFontCss(a11y.dyslexiaFont),
    ...(a11y.zoomPercent !== 100 ? { zoom: `${a11y.zoomPercent}%` } : {}),
  } as CSSProperties;

  return (
    <div className={rootClasses} style={rootStyle}>
      {/* Skip Navigation Link for Screen Readers & Keyboard Users */}
      <a href="#main-content" className="ll-skip-link">
        Skip to content
      </a>

      {/* Global Live Status Announcer */}
      <div role="status" aria-live="polite" className="sr-only">
        {announcement}
      </div>

      {/* Horizontal Reading Ruler Overlay (Low-Vision & Dyslexia Support, collapsed in Blind mode) */}
      <ReadingRulerOverlay enabled={a11y.learningMode !== 'blind' && a11y.readingRuler} />

      {/* Slim Sticky Top Bar */}
      <header className="sticky top-0 z-30 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)]">
        <div className="max-w-[1080px] mx-auto px-4 sm:px-6 min-h-[60px] py-2 flex flex-wrap items-center justify-between gap-3">
          {/* Left Zone: Logo & Document Name */}
          <div className="flex items-center gap-3 min-w-0">
            <a
              href="#top"
              onClick={(e) => {
                e.preventDefault();
                navigateSection('dashboard');
                setShowUploadBox(false);
              }}
              className="inline-flex items-center gap-2 min-h-[44px] pr-1 text-[var(--text-primary)] whitespace-nowrap shrink-0 rounded-lg"
            >
              <svg
                className="w-5 h-5 text-[var(--accent-teal)] shrink-0"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                aria-hidden="true"
              >
                <circle cx="11" cy="11" r="7" />
                <path d="M20 20l-3.5-3.5" strokeLinecap="round" />
                <path d="M8 11h6" strokeLinecap="round" />
              </svg>
              <span className="font-page-title text-[20px] font-semibold tracking-tight">LearnLens</span>
            </a>

            {!isOnline && (
              <span
                role="status"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--warning-text)] whitespace-nowrap shrink-0"
              >
                <WifiOff className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Offline</span>
              </span>
            )}

            {showingDocumentWorkspace && activeDocument && !a11y.distractionFree && (
              <div className="hidden sm:flex items-center gap-2 pl-3 border-l border-[var(--border-subtle)] min-w-0">
                <span className="text-sm font-medium text-[var(--text-primary)] truncate max-w-[180px] lg:max-w-[240px]">
                  {activeDocument.fileName}
                </span>
                <span className="text-[var(--text-secondary)] opacity-50" aria-hidden="true">
                  ·
                </span>
                <span className="text-xs text-[var(--text-secondary)] tabular-nums whitespace-nowrap shrink-0">
                  {activeDocument.pageCount} {activeDocument.pageCount === 1 ? 'page' : 'pages'}
                </span>
              </div>
            )}
          </div>

          {/* Right Zone: Language, Document Tools, My documents, Settings & Accessibility */}
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <div className="flex items-center gap-2">
              <label
                htmlFor="header-language-select"
                className="text-sm font-medium text-[var(--text-secondary)] whitespace-nowrap"
              >
                Language
              </label>
              <select
                id="header-language-select"
                value={targetLanguage}
                onChange={(e) => handleSelectDisplayLanguage(e.target.value as TargetLanguage)}
                className="min-h-[44px] px-3 py-2 text-sm font-medium rounded-[var(--radius-control)] border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] cursor-pointer hover:bg-[var(--bg-subtle)]/50 transition-colors"
              >
                {PRIMARY_LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.label}
                  </option>
                ))}
              </select>
            </div>

            {showingDocumentWorkspace && activeDocument && (
              <>
                <button
                  type="button"
                  onClick={() => setSourceDrawerOpen(true)}
                  aria-label="Source pages"
                  title="Source pages"
                  className="ll-btn-text !text-[var(--text-secondary)] hover:!text-[var(--text-primary)] !px-2.5 min-w-[44px] text-sm"
                >
                  <FileText className="w-4 h-4 text-[var(--accent-teal)] shrink-0" aria-hidden="true" />
                  <span className="hidden lg:inline">Source pages</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowUploadBox(true)}
                  aria-label="New document"
                  title="New document"
                  className="ll-btn-text !text-[var(--text-secondary)] hover:!text-[var(--text-primary)] !px-2.5 min-w-[44px] text-sm"
                >
                  <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="hidden xl:inline">New</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => navigateSection(sidebarSection === 'documents' ? 'dashboard' : 'documents')}
              aria-pressed={sidebarSection === 'documents'}
              aria-label="My documents"
              title="My documents"
              className={`ll-btn-secondary !px-3 !text-sm ${
                sidebarSection === 'documents'
                  ? '!bg-[var(--bg-callout)] !border-[var(--accent-teal)] !text-[var(--accent-teal-text)]'
                  : '!border-[var(--border-subtle)] !text-[var(--text-primary)]'
              }`}
            >
              <FolderOpen className="w-4 h-4 shrink-0 text-[var(--text-secondary)]" aria-hidden="true" />
              <span className="hidden lg:inline">My documents</span>
            </button>

            <button
              type="button"
              onClick={() => navigateSection(sidebarSection === 'settings' ? 'dashboard' : 'settings')}
              aria-pressed={sidebarSection === 'settings'}
              aria-label="Settings"
              title="Settings"
              className={`min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-[var(--radius-control)] border cursor-pointer transition-colors ${
                sidebarSection === 'settings'
                  ? 'bg-[var(--bg-callout)] border-[var(--accent-teal)] text-[var(--accent-teal-text)]'
                  : 'bg-[var(--bg-surface)] border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Settings className="w-4 h-4" aria-hidden="true" />
            </button>

            {/* Single Accessibility Menu Dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setAccessibilityMenuOpen((v) => !v)}
                aria-expanded={accessibilityMenuOpen}
                aria-label="Accessibility & Tools menu"
                title="Accessibility & Tools menu"
                className="ll-btn-secondary !px-3 !text-sm"
              >
                <Sliders className="w-4 h-4 text-[var(--accent-teal)] shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">Accessibility</span>
                <ChevronDown className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0" aria-hidden="true" />
              </button>

              {accessibilityMenuOpen && (
                <div
                  className="absolute right-0 mt-2 w-72 rounded-2xl p-3 border border-[var(--border-subtle)] z-50 space-y-1.5 bg-[var(--bg-surface)]"
                  style={{ boxShadow: 'var(--shadow-menu)' }}
                >
                  <div className="text-xs font-semibold px-2.5 py-1 text-[var(--text-secondary)]">
                    Learning mode
                  </div>
                  <div
                    role="group"
                    aria-label="Select learning experience mode"
                    className="grid grid-cols-3 gap-1 p-1 rounded-[var(--radius-control)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)]"
                  >
                    {(
                      [
                        { id: 'general', label: 'General' },
                        { id: 'blind', label: 'Blind' },
                        { id: 'dyslexia', label: 'Dyslexia' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        aria-pressed={a11y.learningMode === m.id}
                        onClick={() => {
                          const isFirstDyslexia =
                            m.id === 'dyslexia' && !a11y.dyslexiaOnboardingCompleted;
                          updateAccessibility({
                            ...a11y,
                            learningMode: m.id,
                            ...(m.id === 'dyslexia' && a11y.lineHeight < 1.8
                              ? { lineHeight: 1.9, wordSpacingEm: 0.08, narrowColumn: true }
                              : {}),
                            ...(m.id === 'blind' ? { largeControls: true } : {}),
                          });
                          setAccessibilityMenuOpen(false);
                          if (isFirstDyslexia) {
                            setDyslexiaComfortOpen(true);
                          }
                        }}
                        className={`min-h-[44px] px-2 py-1 text-xs font-semibold rounded-lg cursor-pointer transition-colors ${
                          a11y.learningMode === m.id
                            ? 'bg-[var(--accent-teal)] text-white'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  <div className="text-xs font-semibold px-2.5 pt-2 pb-0.5 text-[var(--text-secondary)]">
                    Display &amp; tools
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setTheme((t) => (t === 'light' ? 'dark' : 'light'));
                      setAccessibilityMenuOpen(false);
                    }}
                    className="w-full min-h-[44px] flex items-center justify-between px-3 py-2 text-sm text-[var(--text-primary)] rounded-[var(--radius-control)] hover:bg-[var(--bg-subtle)] cursor-pointer transition-colors"
                  >
                    <span>Theme: {theme === 'light' ? 'Light' : 'Dark'}</span>
                    {theme === 'light' ? (
                      <Sun className="w-4 h-4 text-[var(--accent-teal)]" aria-hidden="true" />
                    ) : (
                      <Moon className="w-4 h-4 text-[var(--accent-teal)]" aria-hidden="true" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      updateAccessibility({ ...a11y, highContrast: !a11y.highContrast });
                      setAccessibilityMenuOpen(false);
                    }}
                    className="w-full min-h-[44px] flex items-center justify-between px-3 py-2 text-sm text-[var(--text-primary)] rounded-[var(--radius-control)] hover:bg-[var(--bg-subtle)] cursor-pointer transition-colors"
                  >
                    <span>High contrast</span>
                    <span className="text-xs font-medium text-[var(--text-secondary)]">
                      {a11y.highContrast ? 'On' : 'Off'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      updateAccessibility({ ...a11y, readingRuler: !a11y.readingRuler });
                      setAccessibilityMenuOpen(false);
                    }}
                    className="w-full min-h-[44px] flex items-center justify-between px-3 py-2 text-sm text-[var(--text-primary)] rounded-[var(--radius-control)] hover:bg-[var(--bg-subtle)] cursor-pointer transition-colors"
                  >
                    <span>Reading ruler</span>
                    <span className="text-xs font-medium text-[var(--text-secondary)]">
                      {a11y.readingRuler ? 'On' : 'Off'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setBlindVisualPanelOpen((v) => !v);
                      setAccessibilityMenuOpen(false);
                    }}
                    className="w-full min-h-[44px] flex items-center justify-between px-3 py-2 text-sm text-[var(--text-primary)] rounded-[var(--radius-control)] hover:bg-[var(--bg-subtle)] cursor-pointer transition-colors"
                  >
                    <span>Visual sliders &amp; fonts</span>
                    <span className="text-xs font-medium text-[var(--text-secondary)]">
                      {blindVisualPanelOpen ? 'Open' : 'Hidden'}
                    </span>
                  </button>
                  {a11y.learningMode === 'dyslexia' && (
                    <button
                      type="button"
                      onClick={() => {
                        setDyslexiaComfortOpen(true);
                        setAccessibilityMenuOpen(false);
                      }}
                      className="w-full min-h-[44px] flex items-center justify-between px-3 py-2 text-sm text-[var(--text-primary)] rounded-[var(--radius-control)] hover:bg-[var(--bg-subtle)] cursor-pointer transition-colors"
                    >
                      <span>Reading comfort setup</span>
                      <span className="text-xs font-medium text-[var(--accent-teal-text)]">
                        Edit
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      if (voiceOutputMode === 'app-voice') {
                        handleSelectScreenReaderMode();
                      } else {
                        handleSelectAppVoiceMode();
                      }
                      setAccessibilityMenuOpen(false);
                    }}
                    className="w-full min-h-[44px] flex items-center justify-between px-3 py-2 text-sm text-[var(--text-primary)] rounded-[var(--radius-control)] hover:bg-[var(--bg-subtle)] cursor-pointer transition-colors"
                  >
                    <span>Voice feedback</span>
                    <span className="text-xs font-medium text-[var(--text-secondary)]">
                      {voiceOutputMode === 'app-voice' ? 'App voice' : 'Screen reader'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setVoicePaletteOpen(true);
                      setAccessibilityMenuOpen(false);
                    }}
                    className="w-full min-h-[44px] flex items-center justify-between px-3 py-2 text-sm text-[var(--text-primary)] rounded-[var(--radius-control)] hover:bg-[var(--bg-subtle)] cursor-pointer transition-colors"
                  >
                    <span>Voice &amp; keyboard commands</span>
                    <span className="text-xs font-mono text-[var(--text-secondary)]">Alt+V</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      navigateSection(sidebarSection === 'analytics' ? 'dashboard' : 'analytics');
                      setAccessibilityMenuOpen(false);
                    }}
                    className="w-full min-h-[44px] flex items-center justify-between px-3 py-2 text-sm text-[var(--text-primary)] rounded-[var(--radius-control)] hover:bg-[var(--bg-subtle)] cursor-pointer transition-colors"
                  >
                    <span>Learning stats &amp; capsules</span>
                    <BarChart3 className="w-4 h-4 text-[var(--accent-teal)]" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const nextOn = !a11y.pilotMode;
                      updateAccessibility({ ...a11y, pilotMode: nextOn });
                      setAccessibilityMenuOpen(false);
                      if (nextOn) {
                        setPilotModalOpen(true);
                      }
                    }}
                    aria-pressed={Boolean(a11y.pilotMode)}
                    className="w-full min-h-[44px] flex items-center justify-between px-3 py-2 text-sm text-[var(--text-primary)] rounded-[var(--radius-control)] hover:bg-[var(--bg-subtle)] cursor-pointer transition-colors"
                  >
                    <span>Pilot mode</span>
                    <span className="text-xs font-medium text-[var(--text-secondary)]">
                      {a11y.pilotMode ? 'On' : 'Off'}
                    </span>
                  </button>
                  {a11y.pilotMode && (
                    <button
                      type="button"
                      onClick={() => {
                        setPilotModalOpen(true);
                        setAccessibilityMenuOpen(false);
                      }}
                      className="w-full min-h-[44px] flex items-center justify-between px-3 py-2 text-sm text-[var(--accent-teal-text)] font-semibold rounded-[var(--radius-control)] hover:bg-[var(--bg-subtle)] cursor-pointer transition-colors"
                    >
                      <span>Open Pilot session</span>
                      <span className="text-xs font-medium">Local</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Collapsible Visual Accessibility Toolbar (Collapsed by default in Blind & General modes) */}
      {blindVisualPanelOpen && (
        <AccessibilityToolbar
          prefs={a11y}
          onUpdatePrefs={updateAccessibility}
          onOpenBlindOnboarding={() => setBlindOnboardingOpen(true)}
          onOpenVoiceHelp={() => setVoicePaletteOpen(true)}
        />
      )}

      {/* Compact Fixed Bottom Voice Assistant Dock (Blind / Voice-First Mode) */}
      <VoiceCommandBar
        visible={a11y.learningMode === 'blind'}
        hasMobileBottomNav={showingDocumentWorkspace}
        silentScreenReaderMode={voiceOutputMode !== 'app-voice'}
        onSwitchToAppVoice={handleSelectAppVoiceMode}
        userInteracted={hasUserGesture}
        paletteOpen={voicePaletteOpen}
        onClosePalette={() => setVoicePaletteOpen(false)}
        onExecuteAssistantPlan={executeVoiceAssistantPlan}
        onStopAllSpeech={stopAllAppSpeech}
        onSpokenUtterance={appendTranscript}
        onVoiceError={(msg) => setAnnouncement(msg)}
        transcriptLog={spokenTranscript}
        onClearTranscript={() => setSpokenTranscript([])}
        talkTriggerSignal={voiceTalkSignal}
        focusCommandSignal={voiceFocusSignal}
        languageHint={displayLanguage === 'en' ? 'en-IN' : targetLanguage}
        documentContext={
          activeDocument
            ? {
                id: activeDocument.id,
                title: activeDocument.title,
                totalPages: activeDocument.pageCount,
                pages: activeDocument.pages,
                loadedPageRange: activePageRange,
              }
            : undefined
        }
        currentSection={activeReaderSection}
        quizState={
          activeArtifacts.quiz
            ? {
                isOpen: activeTab === 'quiz',
                currentQuestionNumber: 1,
                totalQuestions: activeArtifacts.quiz.questions.length,
                questionPrompt: activeArtifacts.quiz.questions[0]?.question,
                options: activeArtifacts.quiz.questions[0]?.options,
              }
            : undefined
        }
        pace={settings.pace}
        speaker={settings.speaker}
      />

      {/* Main Content */}
      <main
        id="main-content"
        tabIndex={-1}
        className={`flex-1 w-full max-w-[960px] mx-auto px-4 sm:px-6 py-8 sm:py-10 outline-none ${
          a11y.learningMode === 'blind'
            ? showingDocumentWorkspace
              ? 'pb-44 md:pb-32'
              : 'pb-32'
            : showingDocumentWorkspace
              ? 'pb-24 md:pb-14'
              : 'pb-14'
        }`}
      >
        {(missingEnvKeys.gemini || missingEnvKeys.sarvam) && (
          <div
            role="status"
            className="mb-6 flex items-start gap-2.5 px-4 py-3 rounded-xl bg-[var(--warning-bg)] border border-[var(--warning-border)] text-sm text-[var(--warning-text)]"
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-0.5">
              {missingEnvKeys.gemini && (
                <p>Add your GEMINI_API_KEY to .env, then restart.</p>
              )}
              {missingEnvKeys.sarvam && (
                <p>
                  Add your SARVAM_API_KEY to .env, then restart (needed for Tamil, Malayalam, and
                  Hindi translation and voice).
                </p>
              )}
            </div>
          </div>
        )}
        {storageReady && voiceOutputMode === 'unset' && (
          <section
            aria-label="Choose voice feedback mode"
            className="mb-6 ll-card rounded-2xl p-4 sm:p-5 border border-[var(--accent-teal)]/35 bg-[var(--bg-surface)] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4"
          >
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                How should LearnLens give audio feedback?
              </h2>
              <p className="text-sm text-[var(--text-secondary)]">
                Choose your preferred option by keyboard or click. Your choice is remembered.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                ref={(el) => {
                  choiceBtnRefs.current[0] = el;
                }}
                type="button"
                onClick={handleSelectScreenReaderMode}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowRight') {
                    e.preventDefault();
                    choiceBtnRefs.current[1]?.focus();
                  }
                }}
                className="ll-btn-secondary"
              >
                Use my screen reader
              </button>
              <button
                ref={(el) => {
                  choiceBtnRefs.current[1] = el;
                }}
                type="button"
                onClick={handleSelectAppVoiceMode}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowLeft') {
                    e.preventDefault();
                    choiceBtnRefs.current[0]?.focus();
                  }
                }}
                className="ll-btn-primary"
              >
                Use app voice
              </button>
            </div>
          </section>
        )}

        {sidebarSection === 'documents' && (
          <DocumentsView
            documents={documents}
            activeDocumentId={activeDocId}
            onSelectDocument={handleSelectDocument}
            onDeleteDocument={handleDeleteDocument}
            onGoToUpload={() => {
              navigateSection('dashboard');
              setShowUploadBox(true);
            }}
          />
        )}

        {sidebarSection === 'analytics' && (
          <AnalyticsView
            documents={documents}
            artifactsByDoc={artifactsByDoc}
            activeDocument={activeDocument}
            onSelectDocument={handleSelectDocument}
            onOpenStudyTab={(tab) => {
              navigateSection('dashboard');
              setActiveTab(tab);
            }}
            onDeleteSavedAudio={(docId, lessonId) =>
              updateDocArtifacts(docId, (prev) => ({
                ...prev,
                savedAudioLessons: (prev.savedAudioLessons || []).filter((l) => l.id !== lessonId),
              }))
            }
          />
        )}

        {sidebarSection === 'settings' && (
          <SettingsView
            settings={settings}
            theme={theme}
            onToggleTheme={setTheme}
            onUpdateSettings={(next) => {
              const langChanged = next.defaultLanguage !== targetLanguage;
              updateSettings(next);
              if (langChanged) {
                handleSelectDisplayLanguage(next.defaultLanguage);
              }
            }}
            onClearLocalData={() => {
              void clearAllLocalData();
              documentsRef.current = [];
              artifactsRef.current = {};
              reviewsRef.current = {};
              setDocuments([]);
              setActiveDocId(null);
              setMissingLocalDocument(false);
              setArtifactsByDoc({});
              setReviewsByDoc({});
            }}
          />
        )}

        {sidebarSection === 'dashboard' && !storageReady && (
          <div className="max-w-3xl mx-auto py-8" aria-busy="true">
            <div className="ll-card p-8 space-y-4">
              <div className="ll-skeleton h-7 w-56" />
              <div className="ll-skeleton h-4 w-full max-w-md" />
              <div className="ll-skeleton h-28 w-full mt-2" />
              <p className="text-sm text-[var(--text-secondary)]">
                Loading your saved chapters and reading preferences…
              </p>
            </div>
          </div>
        )}

        {showMissingDocumentNotice && (
          <div
            role="alert"
            className="max-w-2xl mx-auto my-8 ll-card rounded-2xl p-8 text-center space-y-4 border-[var(--warning-border)]"
          >
            <AlertTriangle className="w-8 h-8 text-[var(--warning-amber)] mx-auto" aria-hidden="true" />
            <div className="space-y-1.5">
              <h2 className="font-display text-xl font-semibold text-[var(--text-primary)]">
                Document not found in local storage
              </h2>
              <p className="text-sm text-[var(--text-secondary)] max-w-lg mx-auto leading-relaxed">
                This chapter&apos;s extracted pages are missing from your browser&apos;s IndexedDB
                storage. Because nothing is stored on the server, please re-upload the file to
                continue studying.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => {
                  setMissingLocalDocument(false);
                  saveActiveDocId(null);
                  setShowUploadBox(true);
                }}
                className="ll-btn-primary"
              >
                <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Re-upload document</span>
              </button>
              {documents.some((d) => hasValidLocalPages(d)) && (
                <button
                  type="button"
                  onClick={() => {
                    setMissingLocalDocument(false);
                    navigateSection('documents');
                  }}
                  className="ll-btn-secondary"
                >
                  <FolderOpen className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Open from My documents</span>
                </button>
              )}
            </div>
          </div>
        )}

        {storageReady &&
          sidebarSection === 'dashboard' &&
          !showMissingDocumentNotice &&
          (!activeDocument || showUploadBox) && (
            <div className="max-w-3xl mx-auto space-y-10 py-4 sm:py-8">
              <div className="text-center space-y-4">
                <h1 className="font-page-title text-3xl sm:text-[2.625rem] font-semibold text-[var(--text-primary)] leading-tight text-balance">
                  Understand any textbook in your own language
                </h1>
                <p className="text-[17px] text-[var(--text-secondary)] max-w-[60ch] mx-auto leading-[1.7]">
                  Upload PDFs, PowerPoint slides, multi-page camera scans, or public educational links for accessible notes, multilingual audio, grounded AI tutoring, and adaptive quizzes.
                </p>
              </div>

              <div className="space-y-3">
                <UploadCard onDocumentUploaded={handleDocumentUploaded} />
                {activeDocument && hasValidLocalPages(activeDocument) && showUploadBox && (
                  <div className="flex justify-center">
                    <button
                      type="button"
                      onClick={() => setShowUploadBox(false)}
                      className="ll-btn-text"
                    >
                      Return to {activeDocument.title}
                    </button>
                  </div>
                )}
              </div>

              {!a11y.distractionFree && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-5 pt-2">
                  <div className="ll-card p-6 space-y-2.5">
                    <div className="w-9 h-9 rounded-[10px] bg-[var(--bg-callout)] flex items-center justify-center text-[var(--accent-teal)]">
                      <BookOpen className="w-4.5 h-4.5" aria-hidden="true" />
                    </div>
                    <h2 className="text-base font-semibold text-[var(--text-primary)]">Accessible notes</h2>
                    <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                      Original, dyslexia-simplified, or beginner examples with spoken math &amp; diagrams.
                    </p>
                  </div>

                  <div className="ll-card p-6 space-y-2.5">
                    <div className="w-9 h-9 rounded-[10px] bg-[var(--bg-callout)] flex items-center justify-center text-[var(--accent-teal)]">
                      <Languages className="w-4.5 h-4.5" aria-hidden="true" />
                    </div>
                    <h2 className="text-base font-semibold text-[var(--text-primary)]">Multilingual study</h2>
                    <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                      English, Tamil, Malayalam, and Hindi with English exam terms preserved beside translations.
                    </p>
                  </div>

                  <div className="ll-card p-6 space-y-2.5">
                    <div className="w-9 h-9 rounded-[10px] bg-[var(--bg-callout)] flex items-center justify-center text-[var(--accent-teal)]">
                      <Volume2 className="w-4.5 h-4.5" aria-hidden="true" />
                    </div>
                    <h2 className="text-base font-semibold text-[var(--text-primary)]">Voice-first &amp; tutor</h2>
                    <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                      Hands-free commands, structured textbook narration, and document-grounded tutoring.
                    </p>
                  </div>
                </div>
              )}
            </div>
          )}

        {showingDocumentWorkspace && activeDocument && (
          <div className="space-y-6">
            {a11y.learningMode === 'blind' ? (
              <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
                <div>
                  <h1 className="font-page-title text-2xl sm:text-3xl font-semibold text-[var(--text-primary)]">
                    {activeDocument.title}
                  </h1>
                  <p className="text-sm text-[var(--text-secondary)] mt-0.5 tabular-nums">
                    {activeDocument.pageCount} {activeDocument.pageCount === 1 ? 'page' : 'pages'} · Press T to talk
                  </p>
                </div>
              </div>
            ) : (
              <div>
                <h1 className="font-page-title text-xl sm:text-[1.875rem] font-semibold text-[var(--text-primary)] leading-snug">
                  {activeDocument.title}
                </h1>
              </div>
            )}

            <div className="sm:hidden flex items-center justify-between gap-2 text-sm text-[var(--text-secondary)]">
              <span className="font-medium text-[var(--text-primary)] truncate">
                {activeDocument.fileName}
              </span>
              <span className="tabular-nums shrink-0">
                {activeDocument.pageCount} {activeDocument.pageCount === 1 ? 'page' : 'pages'}
              </span>
            </div>

            {/* Single Clean Wrapping Tab Bar (Desktop / Tablet — zero horizontal scroll arrows) */}
            <div className="hidden md:block border-b border-[var(--border-subtle)]">
              <div
                role="tablist"
                aria-label="Study tools"
                className="flex flex-wrap items-center gap-x-1 gap-y-0.5"
              >
                {TABS.map((tab, idx) => {
                  const Icon = tab.icon;
                  const selected = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      ref={(el) => {
                        tabRefs.current[idx] = el;
                      }}
                      type="button"
                      role="tab"
                      id={`tab-${tab.id}`}
                      aria-selected={selected}
                      aria-controls={`panel-${tab.id}`}
                      tabIndex={selected ? 0 : -1}
                      onKeyDown={(e) => handleTabKeyDown(e, idx)}
                      onClick={() => selectWorkspaceTab(tab.id)}
                      className={`inline-flex items-center gap-2 min-h-[46px] px-3.5 lg:px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                        selected
                          ? 'border-[var(--accent-teal)] text-[var(--accent-teal-text)] font-semibold'
                          : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Active Tab Panel */}
            <div
              ref={tabPanelRef}
              role="tabpanel"
              id={`panel-${activeTab}`}
              aria-labelledby={`tab-${activeTab}`}
              tabIndex={-1}
              className="outline-none"
            >
              {activeTab === 'notes' && (
                <NotesTab
                  document={activeDocument}
                  notes={activeArtifacts.notes}
                  loading={Boolean(loadingMap[`notes:${activeDocument.id}`])}
                  progress={notesProgressByDoc[activeDocument.id]}
                  error={errorMap[`notes:${activeDocument.id}`] ?? null}
                  reviewed={Boolean(activeReviews.notes)}
                  pageRange={activePageRange}
                  learningMode={a11y.learningMode}
                  narrowColumn={a11y.narrowColumn}
                  sentenceHighlight={a11y.sentenceHighlight}
                  accessibilityPrefs={a11y}
                  targetLanguage={targetLanguage}
                  translatedSections={activeArtifacts.translations?.[targetLanguage]?.sections}
                  translationReviewed={Boolean(activeReviews[`translate-${targetLanguage}`])}
                  translationGlossaryConflicts={activeArtifacts.translations?.[targetLanguage]?.glossaryConflicts}
                  onOpenReadingComfort={() => setDyslexiaComfortOpen(true)}
                  dyslexiaSimplified={activeArtifacts.dyslexiaSimplified}
                  onSaveDyslexiaSimplified={(mode, result: DyslexiaSimplifiedResult) =>
                    updateDocArtifacts(activeDocument.id, (prev) => ({
                      ...prev,
                      dyslexiaSimplified: {
                        ...(prev.dyslexiaSimplified || {}),
                        [mode]: result,
                      },
                    }))
                  }
                  onOpenVocab={(term, contextSentence) =>
                    setVocabModalState({ open: true, term, contextSentence })
                  }
                  onOpenDiagram={(pageNum) =>
                    setDiagramModalState({ open: true, page: pageNum })
                  }
                  onExplainMath={(expression, contextText) =>
                    setMathModalState({ open: true, expression, contextText })
                  }
                  onChangePageRange={(next) =>
                    setPageRangeByDoc((prev) => ({ ...prev, [activeDocument.id]: next }))
                  }
                  onToggleReviewed={() => handleToggleReviewed('notes')}
                  onGenerate={() =>
                    void runSimplify(activeDocument, {
                      pageStart: activePageRange.start,
                      pageEnd: activePageRange.end,
                      append: false,
                    })
                  }
                  onGenerateRange={(range) =>
                    void runSimplify(activeDocument, {
                      pageStart: range.start,
                      pageEnd: range.end,
                      append: false,
                    })
                  }
                  onGenerateNextSections={() => {
                    const currentEnd = activeArtifacts.notes?.rangeEnd ?? activePageRange.end;
                    const nextStart = Math.min(activeDocument.pageCount, currentEnd + 1);
                    const nextEnd = Math.min(activeDocument.pageCount, nextStart + 5);
                    void runSimplify(activeDocument, {
                      pageStart: nextStart,
                      pageEnd: nextEnd,
                      append: true,
                    });
                  }}
                />
              )}

              {activeTab === 'translate' && (
                <TranslateTab
                  documentTitle={activeDocument.title}
                  fileName={activeDocument.fileName}
                  outline={activeArtifacts.notes?.outline}
                  displayLanguage={displayLanguage}
                  targetLanguage={targetLanguage}
                  translation={activeArtifacts.translations?.[targetLanguage]}
                  loading={Boolean(loadingMap[`translate:${activeDocument.id}:${targetLanguage}`])}
                  error={errorMap[`translate:${activeDocument.id}:${targetLanguage}`] ?? null}
                  reviewed={Boolean(activeReviews[`translate-${targetLanguage}`])}
                  onToggleReviewed={() => handleToggleReviewed(`translate-${targetLanguage}`)}
                  onGenerate={() => void runTranslate(activeDocument, targetLanguage)}
                  onExplainMath={(expression, contextText) =>
                    setMathModalState({ open: true, expression, contextText })
                  }
                />
              )}

              {activeTab === 'listen' && (
                <ListenTab
                  document={activeDocument}
                  displayLanguage={displayLanguage}
                  targetLanguage={targetLanguage}
                  pace={settings.pace}
                  speaker={settings.speaker}
                  readingProgress={activeArtifacts.readingProgress}
                  savedLessons={activeArtifacts.savedAudioLessons || []}
                  mathExplanations={activeArtifacts.mathExplanations}
                  diagramAnalyses={activeArtifacts.diagramAnalyses}
                  blindMode={a11y.learningMode === 'blind'}
                  walkthroughCommand={walkthroughCommand}
                  onSaveMathExplanation={(expr, res) =>
                    updateDocArtifacts(activeDocument.id, (prev) => ({
                      ...prev,
                      mathExplanations: {
                        ...(prev.mathExplanations || {}),
                        [expr]: res,
                      },
                    }))
                  }
                  onSaveDiagramAnalysis={(pageNum, analysis) =>
                    updateDocArtifacts(activeDocument.id, (prev) => ({
                      ...prev,
                      diagramAnalyses: {
                        ...(prev.diagramAnalyses || {}),
                        [pageNum]: analysis,
                      },
                    }))
                  }
                  onSpokenUtterance={appendTranscript}
                  onSaveProgress={(prog: ReadingProgressState) =>
                    updateDocArtifacts(activeDocument.id, (prev) => ({
                      ...prev,
                      readingProgress: prog,
                    }))
                  }
                  onSaveAudioLesson={(lesson: SavedAudioLesson) =>
                    updateDocArtifacts(activeDocument.id, (prev) => ({
                      ...prev,
                      savedAudioLessons: [
                        lesson,
                        ...(prev.savedAudioLessons || []).filter((l) => l.id !== lesson.id),
                      ],
                    }))
                  }
                  onChangePace={(nextPace) => updateSettings({ ...settings, pace: nextPace })}
                  onActiveSectionChange={setActiveReaderSection}
                  audio={activeArtifacts.audio?.[targetLanguage]}
                  loading={Boolean(loadingMap[`listen:${activeDocument.id}:${targetLanguage}`])}
                  error={errorMap[`listen:${activeDocument.id}:${targetLanguage}`] ?? null}
                  generatingProgress={audioProgressByDoc[`listen:${activeDocument.id}:${targetLanguage}`]}
                  autoPlaySignal={audioAutoPlaySignal}
                  reviewed={Boolean(activeReviews[`listen-${targetLanguage}`])}
                  onToggleReviewed={() => handleToggleReviewed(`listen-${targetLanguage}`)}
                  onGenerateAll={() => {
                    const hasFullOrPartialError = Boolean(
                      errorMap[`listen:${activeDocument.id}:${targetLanguage}`]
                    );
                    void runAudio(activeDocument, targetLanguage, {
                      force:
                        Boolean(activeArtifacts.audio?.[targetLanguage]) && !hasFullOrPartialError,
                      autoPlay: true,
                    });
                  }}
                />
              )}

              {activeTab === 'mindmap' && (
                <MindMapTab
                  documentTitle={activeDocument.title}
                  documentPages={activeDocument.pages}
                  mindmap={activeArtifacts.mindmap}
                  mindmapMeta={activeArtifacts.mindmapMeta}
                  cachedTranslations={activeArtifacts.mindmapTranslations}
                  loading={Boolean(
                    loadingMap[`mindmap:${activeDocument.id}:${MINDMAP_PROMPT_VERSION}`]
                  )}
                  error={
                    errorMap[`mindmap:${activeDocument.id}:${MINDMAP_PROMPT_VERSION}`] ?? null
                  }
                  reviewed={Boolean(activeReviews.mindmap)}
                  targetLanguage={targetLanguage}
                  theme={theme}
                  onToggleReviewed={() => handleToggleReviewed('mindmap')}
                  onGenerate={() => void runMindMap(activeDocument, true)}
                  onCacheTranslatedMindMap={(cacheKey, localizedMap) =>
                    updateDocArtifacts(activeDocument.id, (prev) => ({
                      ...prev,
                      mindmapTranslations: {
                        ...(prev.mindmapTranslations || {}),
                        [cacheKey]: localizedMap,
                      },
                    }))
                  }
                />
              )}

              {activeTab === 'quiz' && (
                <QuizTab
                  key={`${activeDocument.id}:${activeArtifacts.quiz?.generatedAt || 'empty'}`}
                  documentId={activeDocument.id}
                  document={activeDocument}
                  quiz={activeArtifacts.quiz}
                  selectedAnswers={activeArtifacts.quizAnswers || {}}
                  submission={activeArtifacts.quizSubmission}
                  loading={Boolean(loadingMap[`quiz:${activeDocument.id}`])}
                  error={errorMap[`quiz:${activeDocument.id}`] ?? null}
                  reviewed={Boolean(activeReviews.quiz)}
                  languageHint={displayLanguage === 'en' ? 'en-IN' : targetLanguage}
                  voiceActionSignal={quizVoiceSignal}
                  onVoiceFeedbackSpoken={appendTranscript}
                  onToggleReviewed={() => handleToggleReviewed('quiz')}
                  onGenerate={() => void runQuiz(activeDocument, targetLanguage)}
                  onSelectAnswer={(questionId: string, optionIndex: number) =>
                    updateDocArtifacts(activeDocument.id, (prev) => ({
                      ...prev,
                      quizAnswers: {
                        ...(prev.quizAnswers || {}),
                        [questionId]: optionIndex,
                      },
                    }))
                  }
                  onResetAnswers={(nextAnswers) =>
                    updateDocArtifacts(activeDocument.id, (prev) => ({
                      ...prev,
                      quizAnswers: nextAnswers,
                      quizSubmission: undefined,
                    }))
                  }
                  onSubmitted={(submission: QuizSubmitResponse, attempt?: QuizAttemptRecord) =>
                    updateDocArtifacts(activeDocument.id, (prev) => ({
                      ...prev,
                      quizSubmission: submission,
                      quizHistory: attempt
                        ? [attempt, ...(prev.quizHistory || [])].slice(0, 25)
                        : prev.quizHistory,
                    }))
                  }
                />
              )}

              {activeTab === 'tutor' && (
                <TutorTab
                  document={activeDocument}
                  targetLanguage={targetLanguage}
                  speechLanguage={displayLanguage === 'en' ? 'en-IN' : targetLanguage}
                  loadedPageRange={
                    activeArtifacts.notes
                      ? {
                          start: activeArtifacts.notes.rangeStart ?? 1,
                          end: activeArtifacts.notes.rangeEnd ?? activeDocument.pageCount,
                        }
                      : activePageRange
                  }
                  embeddings={activeArtifacts.embeddings}
                  history={activeArtifacts.tutorHistory || []}
                  reviewed={Boolean(activeReviews.tutor)}
                  onToggleReviewed={() => handleToggleReviewed('tutor')}
                  onSaveEmbeddings={(embs: EmbeddedChunkRecord[]) =>
                    updateDocArtifacts(activeDocument.id, (prev) => ({
                      ...prev,
                      embeddings: embs,
                    }))
                  }
                  onAppendMessages={(msgs: TutorMessage[]) =>
                    updateDocArtifacts(activeDocument.id, (prev) => ({
                      ...prev,
                      tutorHistory: [...(prev.tutorHistory || []), ...msgs],
                    }))
                  }
                  onClearHistory={() =>
                    updateDocArtifacts(activeDocument.id, (prev) => ({
                      ...prev,
                      tutorHistory: [],
                    }))
                  }
                  onLoadMorePages={() => {
                    const currentEnd = activeArtifacts.notes?.rangeEnd ?? activePageRange.end;
                    if (currentEnd < activeDocument.pageCount) {
                      const nextStart = Math.min(activeDocument.pageCount, currentEnd + 1);
                      const nextEnd = Math.min(activeDocument.pageCount, nextStart + 5);
                      setPageRangeByDoc((prev) => ({
                        ...prev,
                        [activeDocument.id]: { start: activePageRange.start, end: nextEnd },
                      }));
                      void runSimplify(activeDocument, {
                        pageStart: nextStart,
                        pageEnd: nextEnd,
                        append: true,
                      });
                    }
                  }}
                />
              )}

              {activeTab === 'cards' && (
                <LearningCardsTab
                  cards={activeArtifacts.learningCards}
                  loading={Boolean(loadingMap[`cards:${activeDocument.id}`])}
                  error={errorMap[`cards:${activeDocument.id}`] ?? null}
                  reviewed={Boolean(activeReviews.cards)}
                  onToggleReviewed={() => handleToggleReviewed('cards')}
                  onGenerate={() => void runLearningCards(activeDocument)}
                  onToggleMastered={(cardId) =>
                    updateDocArtifacts(activeDocument.id, (prev) => ({
                      ...prev,
                      learningCards: (prev.learningCards || []).map((c) =>
                        c.id === cardId ? { ...c, mastered: !c.mastered } : c
                      ),
                    }))
                  }
                />
              )}
            </div>
          </div>
        )}
      </main>

      {/* Mobile Bottom Tab Bar */}
      {showingDocumentWorkspace && (
        <nav
          aria-label="Mobile study tools"
          className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-[var(--bg-surface)] border-t border-[var(--border-subtle)] px-1 py-1 overflow-x-auto"
        >
          <div className="grid grid-cols-7 gap-0.5 min-w-[420px]">
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  aria-current={selected ? 'page' : undefined}
                  className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-lg text-[11px] font-medium cursor-pointer transition-colors ${
                    selected
                      ? 'text-[var(--accent-teal-text)] bg-[var(--bg-callout)] font-semibold'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="truncate max-w-full px-0.5">{tab.label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {/* Source Pages Drawer */}
      {activeDocument && (
        <SourcePagesDrawer
          open={sourceDrawerOpen}
          onClose={() => setSourceDrawerOpen(false)}
          document={activeDocument}
          onDocumentUpdated={handleDocumentUpdated}
        />
      )}

      {/* Blind & Visually Impaired Onboarding Assistant Modal */}
      <BlindOnboardingModal
        open={blindOnboardingOpen}
        selectedLanguage={targetLanguage}
        pace={settings.pace}
        onChangeLanguage={(lang) => handleSelectDisplayLanguage(lang)}
        onChangePace={(nextPace) => updateSettings({ ...settings, pace: nextPace })}
        onComplete={() => {
          setBlindOnboardingOpen(false);
          updateSettings({
            ...settings,
            accessibility: {
              ...settings.accessibility,
              blindOnboardingCompleted: true,
            },
          });
        }}
      />

      {/* 3-Step Dyslexia Reading Comfort Setup Modal */}
      <DyslexiaComfortModal
        open={dyslexiaComfortOpen}
        prefs={a11y}
        onSavePrefs={updateAccessibility}
        onClose={() => setDyslexiaComfortOpen(false)}
      />

      {/* Private Browser-Only Pilot Mode Modal */}
      <PilotModeModal
        open={pilotModalOpen}
        document={activeDocument}
        targetLanguage={targetLanguage}
        onClose={() => setPilotModalOpen(false)}
      />

      {/* Diagram-to-Audio & Spatial Breakdown Modal */}
      {activeDocument && (
        <DiagramExplainerModal
          open={diagramModalState.open}
          onClose={() => setDiagramModalState({ open: false })}
          document={activeDocument}
          targetLanguage={targetLanguage}
          cachedAnalyses={activeArtifacts.diagramAnalyses}
          onSaveAnalysis={(pageNumber: number, analysis: DiagramAnalysisResult) =>
            updateDocArtifacts(activeDocument.id, (prev) => ({
              ...prev,
              diagramAnalyses: {
                ...(prev.diagramAnalyses || {}),
                [pageNumber]: analysis,
              },
            }))
          }
        />
      )}

      {/* Math Audio + MathML Explainer Modal */}
      <MathExplainerModal
        open={mathModalState.open}
        expression={mathModalState.expression}
        contextText={mathModalState.contextText}
        targetLanguage={targetLanguage}
        onClose={() => setMathModalState({ open: false, expression: '' })}
      />

      {/* Vocabulary Assistant & Personal Glossary Modal */}
      <VocabAssistantModal
        open={vocabModalState.open}
        initialTerm={vocabModalState.term}
        contextSentence={vocabModalState.contextSentence}
        targetLanguage={targetLanguage}
        savedVocab={personalVocab}
        onSaveVocab={(item) => {
          const next = [item, ...personalVocab.filter((v) => v.term.toLowerCase() !== item.term.toLowerCase())];
          setPersonalVocab(next);
          savePersonalVocab(next);
          if (activeDocument) {
            updateDocArtifacts(activeDocument.id, (prev) => ({
              ...prev,
              vocabGlossary: [
                item,
                ...(prev.vocabGlossary || []).filter(
                  (v) => v.term.toLowerCase() !== item.term.toLowerCase()
                ),
              ],
            }));
          }
        }}
        onRemoveVocab={(term) => {
          const next = personalVocab.filter((v) => v.term.toLowerCase() !== term.toLowerCase());
          setPersonalVocab(next);
          savePersonalVocab(next);
        }}
        onClose={() => setVocabModalState({ open: false })}
      />
    </div>
  );
}
