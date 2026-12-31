import {
  ChevronDown,
  ChevronUp,
  Command,
  Keyboard,
  MessageSquareText,
  Mic,
  Send,
  Square,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ExtractedPage,
  SpokenTranscriptEntry,
  VoiceAssistantPlan,
  VoiceConversationTurn,
  VoiceErrorType,
  VoiceFallbackMode,
  VoiceSelfCheckResult,
  VoiceStepTiming,
  VoiceSupportedLanguage,
} from '../types';
import { matchLocalVoiceCommand } from '../utils/localVoiceCommands';
import {
  getLocalizedHelpCommands,
  getSpeechRecognitionConstructor,
  resolveSpeechRecognitionLang,
  type SpeechRecognitionLike,
} from '../utils/voice';
import {
  getHonestPlannerFailurePrefix,
  getUncaughtVoiceMessage,
  isAppSpeaking,
  loadLocalVoiceTiming,
  normalizeClientVoiceLanguage,
  playVoiceBeep,
  recordLocalVoiceFailure,
  reportVoiceFailureToServer,
  saveLocalVoiceTiming,
  speakAssistantReply,
  stopActiveAssistantSpeech,
} from '../utils/voiceAssistantClient';

interface VoiceCommandBarProps {
  visible: boolean;
  hasMobileBottomNav?: boolean;
  silentScreenReaderMode?: boolean;
  userInteracted?: boolean;
  paletteOpen: boolean;
  onClosePalette: () => void;
  onSwitchToAppVoice?: () => void;
  onExecuteAssistantPlan: (
    plan: VoiceAssistantPlan,
    rawTranscript: string
  ) => Promise<(() => void) | void> | (() => void) | void;
  onStopAllSpeech?: () => void;
  onSpokenUtterance?: (text: string, kind?: 'system' | 'command' | 'walkthrough' | 'error') => void;
  onVoiceError?: (message: string) => void;
  transcriptLog?: SpokenTranscriptEntry[];
  onClearTranscript?: () => void;
  talkTriggerSignal?: number;
  focusCommandSignal?: number;
  languageHint?: string;
  documentContext?: {
    id?: string;
    title?: string;
    totalPages?: number;
    pages?: ExtractedPage[];
    loadedPageRange?: { start: number; end: number };
  };
  currentSection?: {
    index: number;
    total: number;
    pageNumber: number;
    label: string;
    text: string;
  };
  quizState?: {
    isOpen: boolean;
    currentQuestionNumber: number;
    totalQuestions: number;
    questionPrompt?: string;
    options?: string[];
  };
  pace?: number;
  speaker?: string;
}

const KEYBOARD_SHORTCUTS: Array<{ keyLabel: string; action: string }> = [
  { keyLabel: '1 – 7', action: 'Switch tab (1 Notes, 2 Translate, 3 Listen, 4 Mind map, 5 Quiz, 6 AI Tutor, 7 Cards)' },
  { keyLabel: '← / →', action: 'Move between study tabs (Home / End for first or last; Enter to focus panel)' },
  { keyLabel: 'T', action: 'Press T to talk (start or stop hands-free conversation)' },
  { keyLabel: 'N', action: 'Next section' },
  { keyLabel: 'P', action: 'Previous section' },
  { keyLabel: '+ / -', action: 'Increase or decrease reading speed' },
  { keyLabel: 'R', action: 'Repeat last spoken sentence' },
  { keyLabel: 'Q', action: 'Start or open Practice Quiz' },
  { keyLabel: 'H', action: 'Help (open Commands panel)' },
  { keyLabel: 'Alt + V', action: 'Open or close Commands panel' },
];

const MULTILINGUAL_VOICE_EXAMPLES = [
  {
    lang: 'English (en-IN)',
    phrases:
      'Open notes · Open mind map · Open quiz · Go to listen · Next one please · Read section 3 · Explain this simply · Slower · Option two',
  },
  {
    lang: 'Tamil (ta-IN)',
    phrases:
      'குறிப்புகள் திற · மன வரைபடம் திற · வினாடி வினா திற · கேள் பகுதிக்கு செல் · இதை எளிமையா சொல்லு · அடுத்த பகுதி · மெதுவாக படி',
  },
  {
    lang: 'Malayalam (ml-IN)',
    phrases:
      'നോട്ട്സ് തുറക്കൂ · മൈൻഡ് മാപ്പ് തുറക്കൂ · ക്വിസ് തുറക്കൂ · കേൾക്കുക തുറക്കൂ · അടുത്തത് വായിക്കൂ · ഇതിനെ ലളിതമായി പറയൂ · പതുക്കെ വായിക്കുക',
  },
  {
    lang: 'Hindi (hi-IN)',
    phrases:
      'आगे पढ़ो · इसे आसान भाषा में समझाओ · धीरे पढ़ो · इस पेज का सारांश बताओ · क्विज़ शुरू करो · विकल्प दो',
  },
];

const SILENCE_STOP_MS = 1500;
const INITIAL_NO_SPEECH_TIMEOUT_MS = 8000;
const MAX_RECORDING_MS = 30000;
const SILENCE_RMS_THRESHOLD = 0.018;

const HANDS_FREE_INITIAL_PROMPT =
  'What would you like to do? You can say read, explain, quiz, or ask a question.';
const HANDS_FREE_FOLLOWUP_PROMPT = 'Anything else?';
const HANDS_FREE_SILENCE_REMINDER = "I'm still here. Say help, or say stop.";
const HANDS_FREE_SECOND_SILENCE_STOP = 'Press T to start again.';

export function VoiceCommandBar({
  visible,
  hasMobileBottomNav = false,
  silentScreenReaderMode = false,
  userInteracted = false,
  paletteOpen,
  onClosePalette,
  onSwitchToAppVoice,
  onExecuteAssistantPlan,
  onStopAllSpeech,
  onSpokenUtterance,
  onVoiceError,
  transcriptLog = [],
  onClearTranscript,
  talkTriggerSignal = 0,
  focusCommandSignal = 0,
  languageHint = 'en-IN',
  documentContext,
  currentSection,
  quizState,
  pace = 1.0,
  speaker = 'shubh',
}: VoiceCommandBarProps) {
  const [phase, setPhase] = useState<'idle' | 'starting' | 'recording' | 'processing' | 'speaking'>('idle');
  const [conversationActive, setConversationActive] = useState(false);
  const [selfCheckCompleted, setSelfCheckCompleted] = useState(false);
  const [commandInput, setCommandInput] = useState('');
  const [heardText, setHeardText] = useState<string | null>(null);
  const [assistantReply, setAssistantReply] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [selfCheckSummary, setSelfCheckSummary] = useState<string | null>(null);
  const [fallbackMode, setFallbackMode] = useState<VoiceFallbackMode>('sarvam-stt');
  const [lastTiming, setLastTiming] = useState<VoiceStepTiming | null>(() => loadLocalVoiceTiming());
  const [transcriptOpen, setTranscriptOpen] = useState(false);

  const commandInputRef = useRef<HTMLInputElement | null>(null);
  const closePaletteBtnRef = useRef<HTMLButtonElement | null>(null);
  const lastTalkSignalRef = useRef(talkTriggerSignal);
  const lastFocusSignalRef = useRef(focusCommandSignal);
  const lastUsedLanguageRef = useRef<VoiceSupportedLanguage>(normalizeClientVoiceLanguage(languageHint));
  const historyRef = useRef<VoiceConversationTurn[]>([]);
  const mountedRef = useRef(true);
  const hasRunSelfCheckRef = useRef(false);
  const initialLoopPromptedRef = useRef(false);
  const phaseRef = useRef(phase);
  const conversationActiveRef = useRef(false);
  const fallbackModeRef = useRef<VoiceFallbackMode>('sarvam-stt');
  const loopTurnGenRef = useRef(0);
  const silenceStrikeRef = useRef(0);
  const lastOfferWasLoadNextRef = useRef(false);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  const setLoopActive = useCallback((active: boolean) => {
    conversationActiveRef.current = active;
    setConversationActive(active);
  }, []);

  const updateFallbackMode = useCallback((mode: VoiceFallbackMode) => {
    fallbackModeRef.current = mode;
    setFallbackMode(mode);
  }, []);

  // Active recording refs
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const silenceAudioCtxRef = useRef<AudioContext | null>(null);
  const silenceIntervalRef = useRef<number | null>(null);
  const maxDurationTimeoutRef = useRef<number | null>(null);
  const recordedChunksRef = useRef<BlobPart[]>([]);
  const recordStartedAtRef = useRef<number>(0);
  const stopInProgressRef = useRef(false);
  const activeRecognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const recSafetyTimerRef = useRef<number | null>(null);

  // Keep last used language synced when user manually clicks a language tab
  useEffect(() => {
    lastUsedLanguageRef.current = normalizeClientVoiceLanguage(languageHint);
  }, [languageHint]);

  const cleanupRecorderResources = useCallback(() => {
    if (silenceIntervalRef.current !== null) {
      window.clearInterval(silenceIntervalRef.current);
      silenceIntervalRef.current = null;
    }
    if (maxDurationTimeoutRef.current !== null) {
      window.clearTimeout(maxDurationTimeoutRef.current);
      maxDurationTimeoutRef.current = null;
    }
    if (mediaRecorderRef.current) {
      mediaRecorderRef.current.onstop = null;
      mediaRecorderRef.current.ondataavailable = null;
      if (mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // Ignore stop errors
        }
      }
      mediaRecorderRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    if (silenceAudioCtxRef.current) {
      void silenceAudioCtxRef.current.close().catch(() => {});
      silenceAudioCtxRef.current = null;
    }
    recordedChunksRef.current = [];
  }, []);

  const cancelActiveListeningSilently = useCallback(() => {
    if (recSafetyTimerRef.current !== null) {
      window.clearTimeout(recSafetyTimerRef.current);
      recSafetyTimerRef.current = null;
    }
    if (activeRecognitionRef.current) {
      const rec = activeRecognitionRef.current;
      activeRecognitionRef.current = null;
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        rec.stop();
      } catch {
        // Ignore
      }
    }
    stopInProgressRef.current = false;
    cleanupRecorderResources();
  }, [cleanupRecorderResources]);

  const waitUntilAppSilent = useCallback(async (expectedGen: number): Promise<boolean> => {
    let waited = 0;
    while (waited < 60000) {
      if (!mountedRef.current || expectedGen !== loopTurnGenRef.current) {
        return false;
      }
      if (!isAppSpeaking()) {
        // Short echo tail guard after audio stops before re-arming microphone
        await new Promise((r) => setTimeout(r, 180));
        if (!mountedRef.current || expectedGen !== loopTurnGenRef.current) {
          return false;
        }
        if (!isAppSpeaking()) return true;
      }
      await new Promise((r) => setTimeout(r, 140));
      waited += 140;
    }
    return mountedRef.current && expectedGen === loopTurnGenRef.current && !isAppSpeaking();
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      loopTurnGenRef.current += 1;
      conversationActiveRef.current = false;
      cancelActiveListeningSilently();
      stopActiveAssistantSpeech();
    };
  }, [cancelActiveListeningSilently]);

  const syncVoiceTimingToServer = useCallback(async (timing: VoiceStepTiming) => {
    saveLocalVoiceTiming(timing);
    setLastTiming(loadLocalVoiceTiming() || timing);
    try {
      await fetch('/api/learning/voice-timing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(timing),
      });
    } catch {
      // Local timing already saved
    }
  }, []);

  const logVoiceFailure = useCallback(
    async (
      stage: 'microphone' | 'stt' | 'planner' | 'tts' | 'self-check',
      errorType: VoiceErrorType,
      cause: string
    ) => {
      const local = recordLocalVoiceFailure({ stage, errorType, cause });
      setLastTiming(local);
      await reportVoiceFailureToServer({ stage, errorType, cause });
    },
    []
  );

  const announceAssistantMessage = useCallback(
    async (
      text: string,
      lang: VoiceSupportedLanguage = lastUsedLanguageRef.current,
      kind: 'system' | 'error' = 'system'
    ): Promise<{ aborted: boolean }> => {
      // Never leave microphone active while speaking
      cancelActiveListeningSilently();
      setStatusNote(text);
      onSpokenUtterance?.(text, kind);
      if (silentScreenReaderMode) {
        if (mountedRef.current) {
          setPhase('idle');
        }
        return { aborted: false };
      }
      setPhase('speaking');
      const res = await speakAssistantReply({
        text,
        lang,
        pace,
        speaker,
        documentId: documentContext?.id,
        onSarvamTtsFailed: (info) => {
          void logVoiceFailure('tts', info.errorType, info.cause);
          onSpokenUtterance?.(info.notice, 'error');
        },
      });
      if (mountedRef.current) {
        setPhase('idle');
      }
      return { aborted: Boolean(res.aborted) };
    },
    [
      cancelActiveListeningSilently,
      documentContext?.id,
      logVoiceFailure,
      onSpokenUtterance,
      pace,
      silentScreenReaderMode,
      speaker,
    ]
  );

  // Quick Blind-mode self-check on load: microphone, speech service, AI planner, voice output
  useEffect(() => {
    if (!visible) {
      hasRunSelfCheckRef.current = false;
      initialLoopPromptedRef.current = false;
      setSelfCheckCompleted(false);
      loopTurnGenRef.current += 1;
      setLoopActive(false);
      cancelActiveListeningSilently();
      return;
    }
    if (hasRunSelfCheckRef.current) return;
    hasRunSelfCheckRef.current = true;
    setSelfCheckCompleted(false);

    let cancelled = false;

    const runSelfCheck = async () => {
      try {
        // Wait for initial Blind entry greeting ("LearnLens. Say help for commands.") to finish
        await new Promise((r) => setTimeout(r, 2300));
        if (cancelled || !mountedRef.current) return;
        if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
          let waited = 0;
          while (window.speechSynthesis.speaking && waited < 2500 && !cancelled) {
            await new Promise((r) => setTimeout(r, 250));
            waited += 250;
          }
        }
        if (cancelled || !mountedRef.current) return;

        // 1. Check microphone & browser SpeechRecognition
        const hasMediaDevices =
          typeof navigator !== 'undefined' &&
          Boolean(navigator.mediaDevices?.getUserMedia) &&
          typeof MediaRecorder !== 'undefined';
        const hasBrowserSpeech = Boolean(getSpeechRecognitionConstructor());
        const hasBrowserVoiceOutput =
          typeof window !== 'undefined' && 'speechSynthesis' in window;

        let micPermission: 'granted' | 'prompt' | 'denied' | 'unknown' = 'unknown';
        try {
          if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
            const perm = await navigator.permissions.query({
              name: 'microphone' as PermissionName,
            });
            if (perm?.state === 'granted' || perm?.state === 'prompt' || perm?.state === 'denied') {
              micPermission = perm.state;
            }
          }
        } catch {
          micPermission = 'unknown';
        }

        const micCapable = (hasMediaDevices || hasBrowserSpeech) && micPermission !== 'denied';

        // 2. Check server STT, AI planner, TTS
        let serverCheck: VoiceSelfCheckResult | null = null;
        let serverNetworkError: string | null = null;
        try {
          const controller = new AbortController();
          const timer = window.setTimeout(() => controller.abort(), 4500);
          const res = await fetch('/api/learning/voice-self-check', {
            signal: controller.signal,
          });
          window.clearTimeout(timer);
          if (res.ok) {
            serverCheck = (await res.json()) as VoiceSelfCheckResult;
          } else {
            serverNetworkError = `Self-check returned HTTP ${res.status}`;
          }
        } catch (err) {
          serverNetworkError =
            err instanceof Error ? err.message : 'Network error checking voice services';
        }

        if (cancelled || !mountedRef.current) return;

        const parts: string[] = [];

        // Voice input clause (mic + STT)
        if (!micCapable) {
          const reason =
            micPermission === 'denied'
              ? 'Microphone permission is blocked.'
              : 'Microphone is unavailable in this browser.';
          parts.push(`${reason} Use the typed command box.`);
          updateFallbackMode('typed');
          void logVoiceFailure('microphone', 'stt_failed', reason);
        } else if (serverNetworkError) {
          if (hasBrowserSpeech) {
            parts.push('Voice input works with browser recognition.');
            updateFallbackMode('browser-stt');
          } else {
            parts.push('Speech server is unreachable over the network.');
            updateFallbackMode('typed');
          }
        } else if (serverCheck?.stt.ok) {
          parts.push('Voice input works.');
          updateFallbackMode('sarvam-stt');
        } else {
          const sttCause = serverCheck?.stt.reason || 'Sarvam speech service is unavailable.';
          void logVoiceFailure(
            'stt',
            serverCheck?.stt.errorType || 'stt_failed',
            sttCause
          );
          if (hasBrowserSpeech) {
            parts.push('Voice input works using browser recognition.');
            updateFallbackMode('browser-stt');
          } else {
            parts.push(`${sttCause} Use the typed command box.`);
            updateFallbackMode('typed');
          }
        }

        // AI planner clause
        if (serverNetworkError) {
          parts.push('AI tutor is unreachable over the network, using basic commands.');
          void logVoiceFailure('self-check', 'network', serverNetworkError);
        } else if (serverCheck?.planner.ok) {
          parts.push('AI tutor is ready.');
        } else {
          const pType = serverCheck?.planner.errorType || 'planner_failed';
          parts.push(
            pType === 'model_busy'
              ? 'AI tutor is busy, using basic commands.'
              : pType === 'no_credits'
                ? 'AI tutor is out of credits, using basic commands.'
                : 'AI tutor is unavailable, using basic commands.'
          );
          void logVoiceFailure(
            'planner',
            pType,
            serverCheck?.planner.reason || 'Planner failed self-check'
          );
        }

        // Voice output clause
        if (!serverNetworkError && serverCheck?.tts.ok) {
          parts.push('Voice output is ready.');
        } else if (hasBrowserVoiceOutput) {
          if (serverCheck && !serverCheck.tts.ok) {
            parts.push('Sarvam voice output is unavailable, using browser voice.');
            void logVoiceFailure(
              'tts',
              serverCheck.tts.errorType || 'tts_failed',
              serverCheck.tts.reason || 'Sarvam TTS unavailable'
            );
          } else {
            parts.push('Browser voice output is ready.');
          }
        } else {
          parts.push('Audio voice output is unavailable; read the transcript.');
          void logVoiceFailure('tts', 'tts_failed', 'Browser SpeechSynthesis is not supported');
        }

        const summary = parts.join(' ');
        setSelfCheckSummary(summary);
        onSpokenUtterance?.(`Self-check: ${summary}`, 'system');

        // Speak self-check result if app voice is enabled and the user hasn't started another turn
        if (!silentScreenReaderMode && phaseRef.current === 'idle' && !initialLoopPromptedRef.current) {
          setPhase('speaking');
          await speakAssistantReply({
            text: summary,
            lang: 'en-IN',
            pace,
            speaker,
            documentId: documentContext?.id,
          });
          if (mountedRef.current) {
            setPhase((prev) => (prev === 'speaking' ? 'idle' : prev));
          }
        }
      } finally {
        if (!cancelled && mountedRef.current) {
          setSelfCheckCompleted(true);
        }
      }
    };

    void runSelfCheck();
    return () => {
      cancelled = true;
    };
    // Run once when Blind mode becomes visible
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const startRecordingRef = useRef<
    ((opts?: { autoLoop?: boolean; expectedGen?: number }) => Promise<void>) | null
  >(null);

  const scheduleNextListeningTurn = useCallback(
    async ({
      sayAnythingElse,
      expectedGen,
    }: {
      sayAnythingElse: boolean;
      expectedGen: number;
    }) => {
      if (
        silentScreenReaderMode ||
        !mountedRef.current ||
        !conversationActiveRef.current ||
        expectedGen !== loopTurnGenRef.current ||
        fallbackModeRef.current === 'typed'
      ) {
        return;
      }

      const silentBeforePrompt = await waitUntilAppSilent(expectedGen);
      if (!silentBeforePrompt || !conversationActiveRef.current) return;

      if (sayAnythingElse) {
        const promptRes = await announceAssistantMessage(
          HANDS_FREE_FOLLOWUP_PROMPT,
          lastUsedLanguageRef.current,
          'system'
        );
        if (
          promptRes.aborted ||
          !mountedRef.current ||
          !conversationActiveRef.current ||
          expectedGen !== loopTurnGenRef.current
        ) {
          return;
        }
        const silentAfterPrompt = await waitUntilAppSilent(expectedGen);
        if (!silentAfterPrompt || !conversationActiveRef.current) return;
      }

      if (startRecordingRef.current) {
        await startRecordingRef.current({ autoLoop: true, expectedGen });
      }
    },
    [announceAssistantMessage, silentScreenReaderMode, waitUntilAppSilent]
  );

  // Hands-free startup once user makes their first key press or click & self-check finishes (app voice mode only)
  useEffect(() => {
    if (
      !visible ||
      silentScreenReaderMode ||
      !userInteracted ||
      !selfCheckCompleted ||
      initialLoopPromptedRef.current
    ) {
      return;
    }

    let cancelled = false;
    const startInitialHandsFreeConversation = async () => {
      const gen = ++loopTurnGenRef.current;
      const silent = await waitUntilAppSilent(gen);
      if (cancelled || !silent || !mountedRef.current || initialLoopPromptedRef.current) return;
      if (phaseRef.current !== 'idle' || fallbackModeRef.current === 'typed') return;

      initialLoopPromptedRef.current = true;
      setLoopActive(true);
      silenceStrikeRef.current = 0;

      const spoken = await announceAssistantMessage(HANDS_FREE_INITIAL_PROMPT, 'en-IN', 'system');
      if (
        cancelled ||
        spoken.aborted ||
        !mountedRef.current ||
        !conversationActiveRef.current ||
        gen !== loopTurnGenRef.current
      ) {
        return;
      }

      await scheduleNextListeningTurn({ sayAnythingElse: false, expectedGen: gen });
    };

    void startInitialHandsFreeConversation();
    return () => {
      cancelled = true;
    };
  }, [
    announceAssistantMessage,
    scheduleNextListeningTurn,
    selfCheckCompleted,
    setLoopActive,
    silentScreenReaderMode,
    userInteracted,
    visible,
    waitUntilAppSilent,
  ]);

  const handleUncaughtVoice = useCallback(async () => {
    const lang = lastUsedLanguageRef.current;
    const msg = getUncaughtVoiceMessage(lang);
    setAssistantReply(msg);
    await announceAssistantMessage(msg, lang, 'system');
  }, [announceAssistantMessage]);

  const handleSilenceTimeout = useCallback(
    async (expectedGen: number) => {
      if (!mountedRef.current || expectedGen !== loopTurnGenRef.current) return;
      cancelActiveListeningSilently();
      if (mountedRef.current) {
        setPhase('idle');
      }

      if (!conversationActiveRef.current) {
        await handleUncaughtVoice();
        return;
      }

      silenceStrikeRef.current += 1;
      if (silenceStrikeRef.current === 1) {
        const res = await announceAssistantMessage(
          HANDS_FREE_SILENCE_REMINDER,
          lastUsedLanguageRef.current,
          'system'
        );
        if (
          res.aborted ||
          !mountedRef.current ||
          !conversationActiveRef.current ||
          expectedGen !== loopTurnGenRef.current
        ) {
          return;
        }
        await scheduleNextListeningTurn({ sayAnythingElse: false, expectedGen });
        return;
      }

      // Second silence: stop the loop and instruct user to press T
      setLoopActive(false);
      silenceStrikeRef.current = 0;
      await announceAssistantMessage(
        HANDS_FREE_SECOND_SILENCE_STOP,
        lastUsedLanguageRef.current,
        'system'
      );
    },
    [
      announceAssistantMessage,
      cancelActiveListeningSilently,
      handleUncaughtVoice,
      scheduleNextListeningTurn,
      setLoopActive,
    ]
  );

  const executeLocalOfflineFallback = useCallback(
    async (params: {
      cleanTranscript: string;
      detectedLanguage?: string | null;
      recordSec: number;
      speechToTextSec: number;
      sttProvider: string;
      plannerErrorType: VoiceErrorType;
      plannerCause: string;
      turnGen: number;
    }) => {
      const prefix = getHonestPlannerFailurePrefix(params.plannerErrorType);
      const affirmativeLoadNext =
        lastOfferWasLoadNextRef.current &&
        /^(yes|yeah|yep|yup|ok|okay|sure|please|go ahead|load|load them|ஆம்|சரி|അതെ|ശരി|हाँ)$/i.test(
          params.cleanTranscript.trim()
        );

      const localPlan: VoiceAssistantPlan | null = affirmativeLoadNext
        ? {
            action: 'load_next_pages',
            spokenLanguage: lastUsedLanguageRef.current,
            spokenReply: 'Loading the next pages.',
            citedPages: [],
            groundedInDocument: true,
          }
        : matchLocalVoiceCommand(params.cleanTranscript, lastUsedLanguageRef.current);

      if (!localPlan) {
        const range = documentContext?.loadedPageRange;
        const total = documentContext?.totalPages || 0;
        const isPartial =
          Boolean(range) &&
          total > 0 &&
          ((range?.start ?? 1) > 1 || (range?.end ?? total) < total);
        const scopeSentence =
          isPartial && range
            ? ` Based on pages ${range.start} to ${range.end}.`
            : '';
        const noAiMsg = `${prefix}${scopeSentence} Natural questions need the AI tutor. You can still say read, pause, next section, previous, repeat, slower, faster, start quiz, option 1 to 4, help, or stop.`;
        setAssistantReply(noAiMsg);
        onVoiceError?.(noAiMsg);
        const res = await announceAssistantMessage(noAiMsg, 'en-IN', 'error');
        if (
          !res.aborted &&
          conversationActiveRef.current &&
          params.turnGen === loopTurnGenRef.current
        ) {
          await scheduleNextListeningTurn({
            sayAnythingElse: true,
            expectedGen: params.turnGen,
          });
        }
        return;
      }

      lastUsedLanguageRef.current = localPlan.spokenLanguage;
      if (localPlan.action === 'stop_conversation') {
        setLoopActive(false);
        silenceStrikeRef.current = 0;
        lastOfferWasLoadNextRef.current = false;
      }
      if (localPlan.action === 'load_next_pages') {
        lastOfferWasLoadNextRef.current = false;
      }

      const combinedReply = `${prefix} ${localPlan.spokenReply}`;
      setAssistantReply(combinedReply);
      setStatusNote(prefix);

      historyRef.current = [
        ...historyRef.current,
        {
          role: 'user' as const,
          text: params.cleanTranscript,
          language: normalizeClientVoiceLanguage(
            params.detectedLanguage || localPlan.spokenLanguage
          ),
        },
        {
          role: 'assistant' as const,
          text: localPlan.spokenReply,
          language: localPlan.spokenLanguage,
          action: localPlan.action,
        },
      ].slice(-10);

      const afterSpeechCallback = await onExecuteAssistantPlan(
        localPlan,
        params.cleanTranscript
      );

      onSpokenUtterance?.(combinedReply, 'system');
      const speechResult = silentScreenReaderMode
        ? { speechSec: 0, ttsProvider: 'screen-reader (live-region)', aborted: false }
        : await (async () => {
            setPhase('speaking');
            return await speakAssistantReply({
              text: combinedReply,
              lang: localPlan.spokenLanguage,
              pace,
              speaker,
              documentId: documentContext?.id,
              onSarvamTtsFailed: (info) => {
                void logVoiceFailure('tts', info.errorType, info.cause);
                onSpokenUtterance?.(info.notice, 'error');
                setStatusNote(info.notice);
              },
            });
          })();

      const combinedTiming: VoiceStepTiming = {
        recordSec: Number(params.recordSec.toFixed(2)),
        speechToTextSec: Number(params.speechToTextSec.toFixed(2)),
        geminiSec: 0,
        speechSec: Number(speechResult.speechSec.toFixed(2)),
        sttProvider: params.sttProvider,
        ttsProvider: speechResult.ttsProvider,
        modelUsed: `local-fallback (${params.plannerErrorType})`,
        updatedAt: new Date().toISOString(),
      };
      await syncVoiceTimingToServer(combinedTiming);

      if (mountedRef.current) {
        setPhase('idle');
      }
      if (typeof afterSpeechCallback === 'function') {
        afterSpeechCallback();
      }

      if (
        !silentScreenReaderMode &&
        !speechResult.aborted &&
        localPlan.action !== 'stop_conversation' &&
        conversationActiveRef.current &&
        params.turnGen === loopTurnGenRef.current
      ) {
        await new Promise((r) => setTimeout(r, 240));
        await scheduleNextListeningTurn({
          sayAnythingElse: true,
          expectedGen: params.turnGen,
        });
      }
    },
    [
      announceAssistantMessage,
      documentContext?.id,
      documentContext?.loadedPageRange,
      documentContext?.totalPages,
      logVoiceFailure,
      onExecuteAssistantPlan,
      onSpokenUtterance,
      onVoiceError,
      pace,
      scheduleNextListeningTurn,
      setLoopActive,
      silentScreenReaderMode,
      speaker,
      syncVoiceTimingToServer,
    ]
  );

  const processTranscriptWithAssistant = useCallback(
    async (params: {
      transcript: string;
      detectedLanguage?: string | null;
      recordSec: number;
      speechToTextSec: number;
      sttProvider: string;
      expectedGen?: number;
    }) => {
      const turnGen = params.expectedGen ?? loopTurnGenRef.current;
      const cleanTranscript = params.transcript.trim();
      if (!cleanTranscript) {
        await handleSilenceTimeout(turnGen);
        return;
      }

      // User spoke successfully: reset silence strike counter
      silenceStrikeRef.current = 0;
      setHeardText(cleanTranscript);
      onSpokenUtterance?.(`Heard: ${cleanTranscript}`, 'command');
      setPhase('processing');
      setStatusNote('Thinking…');

      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 9000);

      try {
        const response = await fetch('/api/learning/voice-assistant', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            transcript: cleanTranscript,
            detectedLanguage: params.detectedLanguage || null,
            lastUsedLanguage: lastUsedLanguageRef.current,
            documentId: documentContext?.id,
            title: documentContext?.title,
            totalPages: documentContext?.totalPages,
            loadedPageRange: documentContext?.loadedPageRange,
            pages: documentContext?.pages || [],
            currentSection,
            quizState,
            history: historyRef.current.slice(-10),
          }),
        });
        window.clearTimeout(timeoutId);

        if (!mountedRef.current || turnGen !== loopTurnGenRef.current) return;

        const payload = (await response.json().catch(() => ({}))) as {
          plan?: VoiceAssistantPlan;
          geminiSec?: number;
          modelUsed?: string;
          error?: { errorType?: VoiceErrorType; code?: string; message?: string };
        };

        if (!response.ok || !payload.plan) {
          const errorType: VoiceErrorType =
            payload.error?.errorType ||
            (response.status === 402
              ? 'no_credits'
              : response.status === 429 || response.status === 503
                ? 'model_busy'
                : 'planner_failed');
          const cause =
            payload.error?.message ||
            `HTTP ${response.status} (${payload.error?.code || 'PLANNER_FAILED'})`;

          await logVoiceFailure('planner', errorType, cause);
          await executeLocalOfflineFallback({
            cleanTranscript,
            detectedLanguage: params.detectedLanguage,
            recordSec: params.recordSec,
            speechToTextSec: params.speechToTextSec,
            sttProvider: params.sttProvider,
            plannerErrorType: errorType,
            plannerCause: cause,
            turnGen,
          });
          return;
        }

        const plan = payload.plan;
        lastUsedLanguageRef.current = plan.spokenLanguage;
        if (plan.action === 'stop_conversation') {
          setLoopActive(false);
          silenceStrikeRef.current = 0;
          lastOfferWasLoadNextRef.current = false;
        } else if (plan.action === 'load_next_pages') {
          lastOfferWasLoadNextRef.current = false;
        } else {
          lastOfferWasLoadNextRef.current =
            /load the next pages|load next pages|next \d+ pages|அடுத்த .*பக்க|അടുത്ത .*പേജ്|अगले पेज/i.test(
              plan.spokenReply
            );
        }

        setAssistantReply(plan.spokenReply);
        setStatusNote(null);

        // Save last 5 turns (= 10 messages) for conversational memory ("explain that again", "slower", etc.)
        historyRef.current = [
          ...historyRef.current,
          {
            role: 'user' as const,
            text: cleanTranscript,
            language: normalizeClientVoiceLanguage(params.detectedLanguage || plan.spokenLanguage),
          },
          {
            role: 'assistant' as const,
            text: plan.spokenReply,
            language: plan.spokenLanguage,
            action: plan.action,
          },
        ].slice(-10);

        const afterSpeechCallback = await onExecuteAssistantPlan(plan, cleanTranscript);

        onSpokenUtterance?.(plan.spokenReply, 'system');
        const speechResult = silentScreenReaderMode
          ? { speechSec: 0, ttsProvider: 'screen-reader (live-region)', aborted: false }
          : await (async () => {
              setPhase('speaking');
              return await speakAssistantReply({
                text: plan.spokenReply,
                lang: plan.spokenLanguage,
                pace,
                speaker,
                documentId: documentContext?.id,
                onSarvamTtsFailed: (info) => {
                  void logVoiceFailure('tts', info.errorType, info.cause);
                  onSpokenUtterance?.(info.notice, 'error');
                  setStatusNote(info.notice);
                },
              });
            })();

        const combinedTiming: VoiceStepTiming = {
          recordSec: Number(params.recordSec.toFixed(2)),
          speechToTextSec: Number(params.speechToTextSec.toFixed(2)),
          geminiSec: Number((payload.geminiSec || 0).toFixed(2)),
          speechSec: Number(speechResult.speechSec.toFixed(2)),
          sttProvider: params.sttProvider,
          ttsProvider: speechResult.ttsProvider,
          modelUsed: payload.modelUsed,
          updatedAt: new Date().toISOString(),
        };
        await syncVoiceTimingToServer(combinedTiming);

        if (mountedRef.current) {
          setPhase('idle');
        }
        if (typeof afterSpeechCallback === 'function') {
          afterSpeechCallback();
        }

        if (
          !silentScreenReaderMode &&
          !speechResult.aborted &&
          plan.action !== 'stop_conversation' &&
          conversationActiveRef.current &&
          turnGen === loopTurnGenRef.current
        ) {
          await new Promise((r) => setTimeout(r, 240));
          await scheduleNextListeningTurn({
            sayAnythingElse: true,
            expectedGen: turnGen,
          });
        }
      } catch (err) {
        window.clearTimeout(timeoutId);
        if (!mountedRef.current || turnGen !== loopTurnGenRef.current) return;
        const cause =
          err instanceof Error
            ? err.name === 'AbortError'
              ? 'Voice planner request timed out'
              : err.message
            : 'Network error reaching voice assistant';
        await logVoiceFailure('planner', 'network', cause);
        await executeLocalOfflineFallback({
          cleanTranscript,
          detectedLanguage: params.detectedLanguage,
          recordSec: params.recordSec,
          speechToTextSec: params.speechToTextSec,
          sttProvider: params.sttProvider,
          plannerErrorType: 'network',
          plannerCause: cause,
          turnGen,
        });
      }
    },
    [
      currentSection,
      documentContext?.id,
      documentContext?.loadedPageRange,
      documentContext?.pages,
      documentContext?.title,
      documentContext?.totalPages,
      executeLocalOfflineFallback,
      handleSilenceTimeout,
      logVoiceFailure,
      onExecuteAssistantPlan,
      onSpokenUtterance,
      pace,
      quizState,
      scheduleNextListeningTurn,
      setLoopActive,
      silentScreenReaderMode,
      speaker,
      syncVoiceTimingToServer,
    ]
  );

  const runBrowserSpeechRecognitionFallback = useCallback(
    async (announcement: string | null, expectedGen: number) => {
      updateFallbackMode('browser-stt');
      const SpeechCtor = getSpeechRecognitionConstructor();
      if (!SpeechCtor) {
        updateFallbackMode('typed');
        setLoopActive(false);
        await logVoiceFailure(
          'stt',
          'stt_failed',
          'Browser SpeechRecognition API is unavailable in this browser'
        );
        await announceAssistantMessage(
          'Browser speech recognition is unavailable here. Typed command box is active below.',
          'en-IN',
          'error'
        );
        commandInputRef.current?.focus();
        return;
      }

      if (announcement) {
        const announceRes = await announceAssistantMessage(announcement, 'en-IN', 'system');
        if (announceRes.aborted || expectedGen !== loopTurnGenRef.current) return;
      }

      const silent = await waitUntilAppSilent(expectedGen);
      if (!silent || !mountedRef.current || expectedGen !== loopTurnGenRef.current) return;

      if (!silentScreenReaderMode) {
        await playVoiceBeep('start');
      }
      if (!mountedRef.current || expectedGen !== loopTurnGenRef.current) return;

      setPhase('recording');
      setStatusNote('Listening via browser voice recognition…');
      const recStartedAt = performance.now();

      try {
        const recog = new SpeechCtor();
        activeRecognitionRef.current = recog;
        recog.lang = resolveSpeechRecognitionLang(lastUsedLanguageRef.current);
        recog.interimResults = false;
        recog.continuous = false;
        recog.maxAlternatives = 1;

        let settled = false;
        const safetyTimer = window.setTimeout(() => {
          if (!settled) {
            try {
              recog.stop();
            } catch {
              // Ignore
            }
          }
        }, INITIAL_NO_SPEECH_TIMEOUT_MS);
        recSafetyTimerRef.current = safetyTimer;

        recog.onresult = (ev) => {
          if (settled || expectedGen !== loopTurnGenRef.current) return;
          settled = true;
          activeRecognitionRef.current = null;
          window.clearTimeout(safetyTimer);
          recSafetyTimerRef.current = null;
          if (!silentScreenReaderMode) {
            void playVoiceBeep('stop');
          }
          const transcript = ev.results?.[0]?.[0]?.transcript?.trim() || '';
          const elapsed = Number(((performance.now() - recStartedAt) / 1000).toFixed(2));
          if (!transcript) {
            void handleSilenceTimeout(expectedGen);
            return;
          }
          void processTranscriptWithAssistant({
            transcript,
            detectedLanguage: recog.lang,
            recordSec: elapsed,
            speechToTextSec: 0,
            sttProvider: 'browser-speech-recognition',
            expectedGen,
          });
        };

        recog.onerror = async (ev) => {
          if (settled || expectedGen !== loopTurnGenRef.current) return;
          settled = true;
          activeRecognitionRef.current = null;
          window.clearTimeout(safetyTimer);
          recSafetyTimerRef.current = null;
          const errCode = ev?.error || 'unknown';
          if (errCode === 'no-speech' || errCode === 'aborted') {
            await handleSilenceTimeout(expectedGen);
            return;
          }
          const isNetwork = errCode === 'network';
          const isMicPerm = errCode === 'not-allowed' || errCode === 'service-not-allowed';
          const isMicHardware = errCode === 'audio-capture';
          await logVoiceFailure(
            isMicPerm || isMicHardware ? 'microphone' : 'stt',
            isNetwork ? 'network' : 'stt_failed',
            `Browser SpeechRecognition error: ${errCode}`
          );
          updateFallbackMode('typed');
          setLoopActive(false);
          const honestMsg = isMicPerm
            ? 'Microphone permission was denied. Typed command box is now active.'
            : isMicHardware
              ? 'No microphone input was detected. Typed command box is now active.'
              : isNetwork
                ? 'Browser speech recognition failed due to a network error. Typed command box is now active.'
                : `Browser speech recognition failed (${errCode}). Typed command box is now active.`;
          await announceAssistantMessage(honestMsg, 'en-IN', 'error');
          commandInputRef.current?.focus();
        };

        recog.onend = () => {
          window.clearTimeout(safetyTimer);
          recSafetyTimerRef.current = null;
          if (activeRecognitionRef.current === recog) {
            activeRecognitionRef.current = null;
          }
          if (!settled && mountedRef.current && expectedGen === loopTurnGenRef.current) {
            settled = true;
            void handleSilenceTimeout(expectedGen);
          }
        };

        recog.start();
      } catch (err) {
        activeRecognitionRef.current = null;
        const cause = err instanceof Error ? err.message : 'Browser SpeechRecognition start threw';
        await logVoiceFailure('stt', 'stt_failed', cause);
        updateFallbackMode('typed');
        setLoopActive(false);
        await announceAssistantMessage(
          'Browser speech recognition could not start. Typed command box is now active.',
          'en-IN',
          'error'
        );
        commandInputRef.current?.focus();
      }
    },
    [
      announceAssistantMessage,
      handleSilenceTimeout,
      logVoiceFailure,
      processTranscriptWithAssistant,
      setLoopActive,
      silentScreenReaderMode,
      updateFallbackMode,
      waitUntilAppSilent,
    ]
  );

  const stopRecordingAndTranscribe = useCallback(
    async (expectedGenParam?: number) => {
      const turnGen = expectedGenParam ?? loopTurnGenRef.current;
      if (stopInProgressRef.current) return;
      stopInProgressRef.current = true;

      const recorder = mediaRecorderRef.current;
      const recordSec = Number(
        ((performance.now() - (recordStartedAtRef.current || performance.now())) / 1000).toFixed(2)
      );

      if (silenceIntervalRef.current !== null) {
        window.clearInterval(silenceIntervalRef.current);
        silenceIntervalRef.current = null;
      }
      if (maxDurationTimeoutRef.current !== null) {
        window.clearTimeout(maxDurationTimeoutRef.current);
        maxDurationTimeoutRef.current = null;
      }

      if (!recorder || recorder.state === 'inactive') {
        cleanupRecorderResources();
        stopInProgressRef.current = false;
        setPhase('idle');
        return;
      }

      const stoppedBlob = await new Promise<Blob>((resolve) => {
        const mimeType = recorder.mimeType || 'audio/webm';
        recorder.onstop = () => {
          const blob = new Blob(recordedChunksRef.current, { type: mimeType });
          recordedChunksRef.current = [];
          resolve(blob);
        };
        try {
          recorder.stop();
        } catch {
          resolve(new Blob(recordedChunksRef.current, { type: mimeType }));
        }
      });

      cleanupRecorderResources();
      if (!silentScreenReaderMode) {
        await playVoiceBeep('stop');
      }

      if (!mountedRef.current || turnGen !== loopTurnGenRef.current) {
        stopInProgressRef.current = false;
        return;
      }

      if (stoppedBlob.size < 200) {
        stopInProgressRef.current = false;
        await handleSilenceTimeout(turnGen);
        return;
      }

      setPhase('processing');
      setStatusNote('Thinking…');

      try {
        const form = new FormData();
        form.append('audio', stoppedBlob, 'voice-query.webm');
        form.append('languageCode', 'unknown');
        form.append('recordSec', String(recordSec));
        form.append('mimeType', stoppedBlob.type || 'audio/webm');

        const sttRes = await fetch('/api/learning/voice-stt', {
          method: 'POST',
          body: form,
        });

        const sttData = (await sttRes.json().catch(() => ({}))) as {
          transcript?: string;
          languageCode?: string | null;
          sttSec?: number;
          modelUsed?: string;
          error?: { errorType?: VoiceErrorType; code?: string; message?: string };
        };

        stopInProgressRef.current = false;
        if (!mountedRef.current || turnGen !== loopTurnGenRef.current) return;

        if (!sttRes.ok) {
          const errCode = sttData.error?.code || '';
          const errType: VoiceErrorType =
            sttData.error?.errorType ||
            (sttRes.status === 402
              ? 'no_credits'
              : sttRes.status === 429 || sttRes.status === 503
                ? 'model_busy'
                : 'stt_failed');
          const cause =
            sttData.error?.message || `HTTP ${sttRes.status} (${errCode || 'STT_FAILED'})`;

          await logVoiceFailure('stt', errType, cause);

          const honestReason =
            errType === 'no_credits'
              ? 'Sarvam speech credits are exhausted. Switching to browser voice recognition.'
              : errType === 'network'
                ? 'Could not reach Sarvam speech service over the network. Switching to browser voice recognition.'
                : errType === 'model_busy'
                  ? 'Sarvam speech service is busy. Switching to browser voice recognition.'
                  : 'Sarvam speech recognition failed. Switching to browser voice recognition.';

          await runBrowserSpeechRecognitionFallback(honestReason, turnGen);
          return;
        }

        updateFallbackMode('sarvam-stt');
        const transcript = typeof sttData.transcript === 'string' ? sttData.transcript.trim() : '';
        if (!transcript) {
          await handleSilenceTimeout(turnGen);
          return;
        }

        await processTranscriptWithAssistant({
          transcript,
          detectedLanguage: sttData.languageCode || null,
          recordSec,
          speechToTextSec: typeof sttData.sttSec === 'number' ? sttData.sttSec : 0,
          sttProvider: `sarvam (${sttData.modelUsed || 'saaras:v3'})`,
          expectedGen: turnGen,
        });
      } catch (err) {
        stopInProgressRef.current = false;
        if (!mountedRef.current || turnGen !== loopTurnGenRef.current) return;
        const cause = err instanceof Error ? err.message : 'Network error calling /api/learning/voice-stt';
        await logVoiceFailure('stt', 'network', cause);
        await runBrowserSpeechRecognitionFallback(
          'Could not reach Sarvam speech service over the network. Switching to browser voice recognition.',
          turnGen
        );
      }
    },
    [
      cleanupRecorderResources,
      handleSilenceTimeout,
      logVoiceFailure,
      processTranscriptWithAssistant,
      runBrowserSpeechRecognitionFallback,
      silentScreenReaderMode,
      updateFallbackMode,
    ]
  );

  const startRecordingFlow = useCallback(
    async (opts?: { autoLoop?: boolean; expectedGen?: number }) => {
      if (phaseRef.current === 'starting' || phaseRef.current === 'processing') return;

      const gen = opts?.expectedGen ?? ++loopTurnGenRef.current;

      // Never listen while app or walkthrough is speaking
      stopActiveAssistantSpeech();
      const silent = await waitUntilAppSilent(gen);
      if (!silent || !mountedRef.current || gen !== loopTurnGenRef.current) return;

      stopInProgressRef.current = false;

      if (fallbackModeRef.current === 'browser-stt') {
        await runBrowserSpeechRecognitionFallback(null, gen);
        return;
      }

      if (fallbackModeRef.current === 'typed') {
        setLoopActive(false);
        commandInputRef.current?.focus();
        return;
      }

      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices?.getUserMedia ||
        typeof MediaRecorder === 'undefined'
      ) {
        await logVoiceFailure(
          'microphone',
          'stt_failed',
          'MediaRecorder or getUserMedia not supported in browser'
        );
        await runBrowserSpeechRecognitionFallback(
          'Audio recording is not supported in this browser. Switching to browser voice recognition.',
          gen
        );
        return;
      }

      setPhase('starting');
      setStatusNote('Starting microphone…');

      if (!silentScreenReaderMode) {
        await playVoiceBeep('start');
      }
      if (!mountedRef.current || gen !== loopTurnGenRef.current) return;

      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (!mountedRef.current || gen !== loopTurnGenRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        mediaStreamRef.current = stream;

        const preferredTypes = [
          'audio/webm;codecs=opus',
          'audio/webm',
          'audio/mp4',
          'audio/ogg;codecs=opus',
        ];
        const chosenMime = preferredTypes.find((t) => MediaRecorder.isTypeSupported?.(t));
        const recorder = chosenMime
          ? new MediaRecorder(stream, { mimeType: chosenMime })
          : new MediaRecorder(stream);

        recordedChunksRef.current = [];
        recorder.ondataavailable = (event) => {
          if (event.data && event.data.size > 0) {
            recordedChunksRef.current.push(event.data);
          }
        };

        mediaRecorderRef.current = recorder;
        recordStartedAtRef.current = performance.now();
        recorder.start(250);
        setPhase('recording');
        setStatusNote(
          opts?.autoLoop
            ? 'Listening… Speak now, or say "stop" to pause'
            : 'Listening… Speak now (press T to stop)'
        );

        // Monitor Web Audio RMS volume: 8s initial no-speech timeout OR 1.5s silence after speech
        const AudioCtxCtor =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtxCtor) {
          const audioCtx = new AudioCtxCtor();
          silenceAudioCtxRef.current = audioCtx;
          const source = audioCtx.createMediaStreamSource(stream);
          const analyser = audioCtx.createAnalyser();
          analyser.fftSize = 1024;
          source.connect(analyser);

          const dataArray = new Uint8Array(analyser.fftSize);
          const startedAt = performance.now();
          let lastSoundAt = startedAt;
          let hasDetectedSpeech = false;
          const noiseFloorSamples: number[] = [];
          let dynamicThreshold = SILENCE_RMS_THRESHOLD;

          silenceIntervalRef.current = window.setInterval(() => {
            if (
              !mediaRecorderRef.current ||
              mediaRecorderRef.current.state !== 'recording' ||
              gen !== loopTurnGenRef.current
            ) {
              return;
            }
            analyser.getByteTimeDomainData(dataArray);
            let sumSq = 0;
            for (let i = 0; i < dataArray.length; i++) {
              const normalized = (dataArray[i] - 128) / 128;
              sumSq += normalized * normalized;
            }
            const rms = Math.sqrt(sumSq / dataArray.length);
            const now = performance.now();

            if (noiseFloorSamples.length < 4) {
              noiseFloorSamples.push(rms);
              const avgNoise =
                noiseFloorSamples.reduce((a, b) => a + b, 0) / noiseFloorSamples.length;
              dynamicThreshold = Math.max(SILENCE_RMS_THRESHOLD, avgNoise * 1.9);
            }

            if (rms >= dynamicThreshold) {
              hasDetectedSpeech = true;
              lastSoundAt = now;
            }

            if (!hasDetectedSpeech && now - startedAt >= INITIAL_NO_SPEECH_TIMEOUT_MS) {
              cancelActiveListeningSilently();
              void handleSilenceTimeout(gen);
              return;
            }

            if (hasDetectedSpeech && now - lastSoundAt >= SILENCE_STOP_MS) {
              void stopRecordingAndTranscribe(gen);
            }
          }, 120);
        }

        maxDurationTimeoutRef.current = window.setTimeout(() => {
          if (mediaRecorderRef.current?.state === 'recording' && gen === loopTurnGenRef.current) {
            void stopRecordingAndTranscribe(gen);
          }
        }, MAX_RECORDING_MS);
      } catch (err) {
        cleanupRecorderResources();
        if (!mountedRef.current || gen !== loopTurnGenRef.current) return;
        const errName = err instanceof DOMException ? err.name : '';
        const errMsg = err instanceof Error ? err.message : 'Microphone access error';
        await logVoiceFailure('microphone', 'stt_failed', `${errName || 'MicError'}: ${errMsg}`);

        if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
          updateFallbackMode('typed');
          setLoopActive(false);
          await announceAssistantMessage(
            'Microphone permission was denied. Typed command box is active below.',
            'en-IN',
            'error'
          );
          commandInputRef.current?.focus();
          return;
        }

        if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
          updateFallbackMode('typed');
          setLoopActive(false);
          await announceAssistantMessage(
            'No microphone was found on this device. Typed command box is active below.',
            'en-IN',
            'error'
          );
          commandInputRef.current?.focus();
          return;
        }

        await runBrowserSpeechRecognitionFallback(
          'Microphone recording failed to open. Switching to browser voice recognition.',
          gen
        );
      }
    },
    [
      announceAssistantMessage,
      cancelActiveListeningSilently,
      cleanupRecorderResources,
      handleSilenceTimeout,
      logVoiceFailure,
      runBrowserSpeechRecognitionFallback,
      setLoopActive,
      silentScreenReaderMode,
      stopRecordingAndTranscribe,
      updateFallbackMode,
      waitUntilAppSilent,
    ]
  );

  startRecordingRef.current = startRecordingFlow;

  const handleToggleTalk = useCallback(() => {
    initialLoopPromptedRef.current = true;
    onStopAllSpeech?.();
    stopActiveAssistantSpeech();

    if (
      conversationActiveRef.current ||
      phaseRef.current === 'recording' ||
      phaseRef.current === 'starting'
    ) {
      loopTurnGenRef.current += 1;
      setLoopActive(false);
      silenceStrikeRef.current = 0;
      cancelActiveListeningSilently();
      setPhase('idle');
      setStatusNote('Paused. Press T to start again.');
      onSpokenUtterance?.('Paused. Press T to start again.', 'system');
      return;
    }

    const gen = ++loopTurnGenRef.current;
    setLoopActive(true);
    silenceStrikeRef.current = 0;
    void startRecordingFlow({ autoLoop: true, expectedGen: gen });
  }, [
    cancelActiveListeningSilently,
    onSpokenUtterance,
    onStopAllSpeech,
    setLoopActive,
    startRecordingFlow,
  ]);

  useEffect(() => {
    if (talkTriggerSignal !== lastTalkSignalRef.current) {
      lastTalkSignalRef.current = talkTriggerSignal;
      if (visible) {
        handleToggleTalk();
      }
    }
  }, [handleToggleTalk, talkTriggerSignal, visible]);

  useEffect(() => {
    if (focusCommandSignal !== lastFocusSignalRef.current) {
      lastFocusSignalRef.current = focusCommandSignal;
      if (visible) {
        commandInputRef.current?.focus();
      }
    }
  }, [focusCommandSignal, visible]);

  useEffect(() => {
    if (!paletteOpen) return;
    closePaletteBtnRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClosePalette();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [paletteOpen, onClosePalette]);

  const runTypedTranscript = (raw: string) => {
    const clean = raw.trim();
    if (!clean) return;
    void processTranscriptWithAssistant({
      transcript: clean,
      detectedLanguage: null,
      recordSec: 0,
      speechToTextSec: 0,
      sttProvider: 'typed',
      expectedGen: loopTurnGenRef.current,
    });
  };

  const visibleVoiceState: 'Listening' | 'Thinking' | 'Speaking' | 'Paused' =
    phase === 'recording' || phase === 'starting'
      ? 'Listening'
      : phase === 'processing'
        ? 'Thinking'
        : phase === 'speaking'
          ? 'Speaking'
          : 'Paused';

  const stateDotClass =
    visibleVoiceState === 'Listening'
      ? 'bg-[var(--danger-solid)]'
      : visibleVoiceState === 'Thinking'
        ? 'bg-[var(--warning-amber)]'
        : visibleVoiceState === 'Speaking'
          ? 'bg-[var(--accent-teal)]'
          : 'bg-[var(--border-strong)]';

  const dockActive = conversationActive || phase === 'recording';
  const lastPreviewText = heardText
    ? `Heard: ${heardText}`
    : statusNote
      ? statusNote
      : silentScreenReaderMode
        ? 'Screen reader mode · App voice muted'
        : 'Press T to talk';

  return (
    <>
      {visible && (
        <section
          aria-label="Conversational Voice Assistant"
          className={`fixed inset-x-0 z-30 ll-voice-dock ${
            hasMobileBottomNav ? 'bottom-[57px] md:bottom-0' : 'bottom-0'
          }`}
        >
          {/* Expandable Transcript & Command Drawer (collapsed by default) */}
          {transcriptOpen && (
            <div
              id="voice-dock-drawer"
              aria-label="Voice transcript and typed command panel"
              className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] max-h-[48vh] overflow-y-auto"
            >
              <div className="max-w-[1080px] mx-auto px-4 sm:px-6 py-4 space-y-3">
                {/* Typed command input */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    runTypedTranscript(commandInput);
                    setCommandInput('');
                  }}
                  className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
                >
                  <label htmlFor="global-voice-command-input" className="sr-only">
                    Type a question or command in Tamil, Malayalam, Hindi, or English
                  </label>
                  <input
                    ref={commandInputRef}
                    id="global-voice-command-input"
                    type="text"
                    value={commandInput}
                    onChange={(e) => setCommandInput(e.target.value)}
                    placeholder='Type a command or question (e.g. "explain this page", "next section", "stop")'
                    className="flex-1 min-h-[44px] px-3.5 py-2 rounded-[var(--radius-control)] border border-[var(--border-strong)] bg-[var(--bg-page)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/70"
                  />
                  <button
                    type="submit"
                    aria-label="Send message to voice assistant"
                    className="ll-btn-primary"
                  >
                    <Send className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Send</span>
                  </button>
                </form>

                {/* Status, fallback & self-check details */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
                  <span>
                    {fallbackMode === 'sarvam-stt'
                      ? 'Auto-detect: English, Tamil, Malayalam, Hindi · Say "stop" to pause'
                      : fallbackMode === 'browser-stt'
                        ? 'Fallback active: Browser voice recognition'
                        : 'Fallback active: Typed command box'}
                  </span>
                  {fallbackMode !== 'sarvam-stt' && (
                    <button
                      type="button"
                      onClick={() => updateFallbackMode('sarvam-stt')}
                      className="ll-btn-text !min-h-[44px] !text-xs !px-2"
                    >
                      Retry Sarvam mic
                    </button>
                  )}
                </div>

                {(selfCheckSummary || assistantReply || lastTiming) && (
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-page)] px-4 py-3 space-y-1.5 text-sm">
                    {selfCheckSummary && (
                      <p className="text-[var(--text-secondary)]">
                        <strong className="font-semibold text-[var(--text-primary)]">Self-check:</strong>{' '}
                        {selfCheckSummary}
                      </p>
                    )}
                    {assistantReply && (
                      <p className="text-[var(--text-primary)]">
                        <strong className="font-semibold">Assistant:</strong> {assistantReply}
                      </p>
                    )}
                    {lastTiming && (
                      <p className="font-mono text-xs text-[var(--text-secondary)] tabular-nums pt-0.5">
                        record {lastTiming.recordSec}s · stt {lastTiming.speechToTextSec}s · ai {lastTiming.geminiSec}s · speech {lastTiming.speechSec}s
                        {lastTiming.modelUsed ? ` · ${lastTiming.modelUsed}` : ''}
                        {lastTiming.failures && lastTiming.failures.length > 0
                          ? ` · last issue: ${lastTiming.failures[0].stage} (${lastTiming.failures[0].errorType})`
                          : ''}
                      </p>
                    )}
                  </div>
                )}

                {/* Spoken transcript list */}
                <div aria-label="Text transcript of everything spoken" className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--text-secondary)]">
                      Spoken transcript ({transcriptLog.length})
                    </span>
                    {transcriptLog.length > 0 && onClearTranscript && (
                      <button
                        type="button"
                        onClick={onClearTranscript}
                        className="ll-btn-text !min-h-[44px] !text-xs !px-2"
                      >
                        Clear transcript
                      </button>
                    )}
                  </div>
                  {transcriptLog.length === 0 ? (
                    <p className="text-sm text-[var(--text-secondary)]">
                      What you say, confirmations, and walkthrough narration will appear here.
                    </p>
                  ) : (
                    <ol className="max-h-40 overflow-y-auto space-y-1.5 text-sm pr-1">
                      {transcriptLog.slice(0, 25).map((entry) => (
                        <li
                          key={entry.id}
                          className={`flex items-start gap-2.5 ${
                            entry.kind === 'error'
                              ? 'text-[var(--danger-text)] font-medium'
                              : entry.kind === 'walkthrough'
                                ? 'text-[var(--text-primary)]'
                                : entry.kind === 'command'
                                  ? 'text-[var(--accent-teal-text)] font-medium'
                                  : 'text-[var(--text-secondary)]'
                          }`}
                        >
                          <span className="font-mono text-xs shrink-0 opacity-75 tabular-nums pt-0.5">
                            {entry.timestamp}
                          </span>
                          <span className="flex-1 leading-relaxed">{entry.text}</span>
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Compact Fixed Bottom Dock Bar */}
          <div className="max-w-[1080px] mx-auto px-4 sm:px-6 py-2 flex items-center justify-between gap-3 min-h-[64px]">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              {/* Round Talk (T) Button */}
              <button
                type="button"
                onClick={handleToggleTalk}
                aria-pressed={dockActive}
                aria-label={
                  dockActive
                    ? 'Stop voice conversation (Press T to stop)'
                    : 'Talk to voice assistant (Press T to start)'
                }
                title={dockActive ? 'Stop (T)' : 'Talk (T)'}
                className={`w-12 h-12 min-w-[48px] min-h-[48px] rounded-full inline-flex items-center justify-center text-white shrink-0 cursor-pointer transition-colors ${
                  dockActive
                    ? 'bg-[var(--danger-solid)] hover:bg-[var(--danger-solid-hover)]'
                    : 'bg-[var(--accent-teal)] hover:bg-[var(--accent-teal-hover)]'
                }`}
              >
                {dockActive ? (
                  <Square className="w-5 h-5 fill-current" aria-hidden="true" />
                ) : (
                  <Mic className="w-5 h-5" aria-hidden="true" />
                )}
              </button>

              {/* State + Last Heard Phrase */}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <div
                    role="status"
                    aria-live="polite"
                    aria-atomic="true"
                    className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]"
                  >
                    <span
                      aria-hidden="true"
                      className={`w-2.5 h-2.5 rounded-full shrink-0 ${stateDotClass}`}
                    />
                    <span>{visibleVoiceState}</span>
                    <span className="sr-only">
                      .{' '}
                      {conversationActive
                        ? 'Hands-free conversation active.'
                        : 'Hands-free conversation paused. Press T to start.'}
                    </span>
                  </div>
                  <span className="text-[var(--text-secondary)] opacity-45" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-xs font-medium text-[var(--text-secondary)] whitespace-nowrap">
                    {dockActive ? 'Stop (T)' : 'Talk (T)'}
                  </span>
                </div>
                <p className="text-sm text-[var(--text-secondary)] truncate max-w-full">
                  {lastPreviewText}
                </p>
              </div>
            </div>

            {/* Right Controls: Screen reader switch + Collapsed Transcript Toggle */}
            <div className="flex items-center gap-2 shrink-0">
              {silentScreenReaderMode && onSwitchToAppVoice && (
                <button
                  type="button"
                  onClick={onSwitchToAppVoice}
                  className="hidden sm:inline-flex ll-btn-text !text-xs !px-2.5"
                >
                  Use app voice
                </button>
              )}

              <button
                type="button"
                aria-expanded={transcriptOpen}
                aria-controls="voice-dock-drawer"
                onClick={() => setTranscriptOpen((v) => !v)}
                className="ll-btn-secondary !px-3 !text-sm"
              >
                <MessageSquareText className="w-4 h-4 text-[var(--accent-teal)] shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">Transcript</span>
                {transcriptLog.length > 0 && (
                  <span className="tabular-nums text-xs text-[var(--text-secondary)]">
                    ({transcriptLog.length})
                  </span>
                )}
                {transcriptOpen ? (
                  <ChevronDown className="w-4 h-4 text-[var(--text-secondary)] shrink-0" aria-hidden="true" />
                ) : (
                  <ChevronUp className="w-4 h-4 text-[var(--text-secondary)] shrink-0" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Keyboard / Voice Command Palette Modal (Alt+V or Commands button) */}
      {paletteOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#14213d]/45">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="voice-palette-title"
            className="w-full max-w-2xl ll-card p-6 space-y-5 max-h-[85vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between gap-4 border-b border-[var(--border-subtle)] pb-3">
              <div className="flex items-center gap-2">
                <Command className="w-5 h-5 text-[var(--accent-teal)]" aria-hidden="true" />
                <h2 id="voice-palette-title" className="text-xl font-semibold text-[var(--text-primary)]">
                  Voice Assistant &amp; Keyboard Shortcuts
                </h2>
              </div>
              <button
                ref={closePaletteBtnRef}
                type="button"
                onClick={onClosePalette}
                aria-label="Close command reference"
                title="Close command reference"
                className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-[var(--radius-control)] border border-[var(--border-subtle)] hover:bg-[var(--bg-subtle)] cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  onClosePalette();
                  handleToggleTalk();
                }}
                className="ll-btn-primary"
              >
                <Mic className="w-4 h-4" aria-hidden="true" />
                <span>Talk now</span>
              </button>
              <span className="text-sm text-[var(--text-secondary)]">
                Press T to talk from anywhere on the page (press T again to stop). Speak naturally in Tamil, Malayalam, Hindi, or English—the assistant switches language automatically and answers strictly from your uploaded pages.
              </span>
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text-primary)]">
                <Keyboard className="w-4 h-4 text-[var(--accent-teal)]" aria-hidden="true" />
                <h3>Keyboard Shortcuts</h3>
              </div>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                {KEYBOARD_SHORTCUTS.map((sc) => (
                  <div
                    key={sc.keyLabel}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)]"
                  >
                    <dt className="text-[var(--text-primary)] font-medium">{sc.action}</dt>
                    <dd className="shrink-0">
                      <kbd className="px-2 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-strong)] font-mono font-semibold text-[var(--accent-teal-text)]">
                        {sc.keyLabel}
                      </kbd>
                    </dd>
                  </div>
                ))}
              </dl>
            </div>

            {(() => {
              const localized = getLocalizedHelpCommands(languageHint);
              return (
                <div className="space-y-2.5">
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                    Quick Examples ({localized.languageLabel}) — Click to try
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {localized.commands.map((item) => (
                      <button
                        key={item.phrase}
                        type="button"
                        onClick={() => {
                          runTypedTranscript(item.phrase);
                          onClosePalette();
                        }}
                        className="text-left px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/70 hover:border-[var(--accent-teal)] hover:bg-[var(--bg-callout)] text-xs transition-colors cursor-pointer flex items-center justify-between gap-2"
                      >
                        <span className="font-semibold text-[var(--accent-teal-text)] flex items-center gap-1.5">
                          <Mic className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>{item.phrase}</span>
                        </span>
                        <span className="text-[var(--text-secondary)] text-right">{item.action}</span>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })()}

            <div className="space-y-2">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Natural Conversational Examples (EN / TA / ML / HI)
              </h3>
              <div className="space-y-1.5 text-xs bg-[var(--bg-subtle)]/70 p-3 rounded-xl border border-[var(--border-subtle)]">
                {MULTILINGUAL_VOICE_EXAMPLES.map((ex) => (
                  <p key={ex.lang} className="leading-relaxed">
                    <strong className="text-[var(--accent-teal-text)]">{ex.lang}:</strong> {ex.phrases}
                  </p>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
