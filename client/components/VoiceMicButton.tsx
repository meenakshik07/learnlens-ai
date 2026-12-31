import { Mic, MicOff } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  getSpeechRecognitionConstructor,
  resolveSpeechRecognitionLang,
  speakBrowserUtterance,
  type SpeechRecognitionLike,
} from '../utils/voice';

const KEYBOARD_FALLBACK_HELP =
  'Use keyboard shortcuts instead: press V to type a command, Space to play or pause, N for next section, P for previous section, plus or minus for speed, R to repeat the last sentence, Q to start quiz, and H for help.';
const NO_SPEECH_MESSAGE = "I didn't hear anything. Try again.";

interface VoiceMicButtonProps {
  onTranscript: (text: string) => void;
  label?: string;
  lang?: string;
  onUnsupported?: (message: string) => void;
  speakErrors?: boolean;
  triggerSignal?: number;
  className?: string;
}

export function VoiceMicButton({
  onTranscript,
  label = 'Speak',
  lang = 'en-IN',
  onUnsupported,
  speakErrors = false,
  triggerSignal = 0,
  className = '',
}: VoiceMicButtonProps) {
  const [listening, setListening] = useState(false);
  const [heardText, setHeardText] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const langRef = useRef(resolveSpeechRecognitionLang(lang));
  langRef.current = resolveSpeechRecognitionLang(lang);
  const lastTriggerRef = useRef(triggerSignal);
  const retriedEnglishRef = useRef(false);
  const noSpeechTimerRef = useRef<number | null>(null);
  const heardAnyRef = useRef(false);
  const finalSubmittedRef = useRef(false);
  const latestHeardRef = useRef('');
  const manualStopRef = useRef(false);
  const silenceHandledRef = useRef(false);
  const supported = Boolean(getSpeechRecognitionConstructor());

  const clearNoSpeechTimer = useCallback(() => {
    if (noSpeechTimerRef.current !== null) {
      window.clearTimeout(noSpeechTimerRef.current);
      noSpeechTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearNoSpeechTimer();
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore cleanup errors
      }
    };
  }, [clearNoSpeechTimer]);

  const reportVoiceError = useCallback(
    (msg: string, forceSpeak = false) => {
      setStatusMessage(msg);
      if ((speakErrors || forceSpeak) && !onUnsupported) {
        speakBrowserUtterance({ text: msg, lang: 'en-IN', allowCrossLocaleFallback: true });
      }
      onUnsupported?.(msg);
    },
    [onUnsupported, speakErrors]
  );

  const handleSilenceTimeout = useCallback(() => {
    if (silenceHandledRef.current || heardAnyRef.current || manualStopRef.current) return;
    silenceHandledRef.current = true;
    clearNoSpeechTimer();
    setListening(false);
    try {
      recognitionRef.current?.stop();
    } catch {
      // Ignore stop errors
    }
    reportVoiceError(NO_SPEECH_MESSAGE, true);
  }, [clearNoSpeechTimer, reportVoiceError]);

  const startRecognition = useCallback(
    (overrideLang?: string) => {
      const SpeechRecognitionCtor = getSpeechRecognitionConstructor();
      if (!SpeechRecognitionCtor) {
        const msg = `Voice recognition is not supported in this browser. ${KEYBOARD_FALLBACK_HELP}`;
        reportVoiceError(msg);
        return;
      }

      clearNoSpeechTimer();
      const activeLang = resolveSpeechRecognitionLang(overrideLang || langRef.current);
      setStatusMessage(null);
      setHeardText(null);
      heardAnyRef.current = false;
      finalSubmittedRef.current = false;
      latestHeardRef.current = '';
      manualStopRef.current = false;
      silenceHandledRef.current = false;

      const recognition = new SpeechRecognitionCtor();
      recognition.lang = activeLang;
      recognition.interimResults = true;
      recognition.continuous = false;
      recognition.maxAlternatives = 1;

      recognition.onresult = (event) => {
        const parts: string[] = [];
        let hasFinal = false;
        for (let i = 0; i < event.results.length; i++) {
          const resItem = event.results[i];
          const text = resItem?.[0]?.transcript;
          if (text) parts.push(text);
          if (resItem && resItem.isFinal !== false) {
            hasFinal = true;
          }
        }
        const combined = parts.join(' ').replace(/\s+/g, ' ').trim();
        if (!combined) return;

        heardAnyRef.current = true;
        clearNoSpeechTimer();
        latestHeardRef.current = combined;
        setHeardText(combined);

        if (hasFinal && !finalSubmittedRef.current) {
          finalSubmittedRef.current = true;
          onTranscript(combined);
        }
      };

      recognition.onerror = (event) => {
        clearNoSpeechTimer();
        setListening(false);
        if (event.error === 'language-not-supported' && activeLang !== 'en-IN' && !retriedEnglishRef.current) {
          retriedEnglishRef.current = true;
          const fallbackMsg = `Speech recognition for ${activeLang} is unavailable; switching to English voice fallback.`;
          setStatusMessage(fallbackMsg);
          startRecognition('en-IN');
          return;
        }
        if (event.error === 'no-speech') {
          handleSilenceTimeout();
          return;
        }
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          const msg = `Microphone permission was denied. Allow microphone access in browser settings, or ${KEYBOARD_FALLBACK_HELP.charAt(0).toLowerCase()}${KEYBOARD_FALLBACK_HELP.slice(1)}`;
          reportVoiceError(msg);
        } else if (event.error === 'audio-capture') {
          const msg = `No microphone was detected. ${KEYBOARD_FALLBACK_HELP}`;
          reportVoiceError(msg);
        } else if (event.error && event.error !== 'aborted') {
          const msg = `Voice input error (${event.error}). ${KEYBOARD_FALLBACK_HELP}`;
          reportVoiceError(msg);
        }
      };

      recognition.onend = () => {
        clearNoSpeechTimer();
        setListening(false);
        if (!finalSubmittedRef.current && latestHeardRef.current) {
          finalSubmittedRef.current = true;
          onTranscript(latestHeardRef.current);
          return;
        }
        if (!heardAnyRef.current && !manualStopRef.current && !silenceHandledRef.current) {
          handleSilenceTimeout();
        }
      };

      recognitionRef.current = recognition;
      setListening(true);
      noSpeechTimerRef.current = window.setTimeout(() => {
        handleSilenceTimeout();
      }, 5000);

      try {
        recognition.start();
      } catch {
        clearNoSpeechTimer();
        setListening(false);
        const msg = `Could not start voice recognition. ${KEYBOARD_FALLBACK_HELP}`;
        reportVoiceError(msg);
      }
    },
    [clearNoSpeechTimer, handleSilenceTimeout, onTranscript, reportVoiceError]
  );

  const handleToggle = useCallback(() => {
    const SpeechRecognitionCtor = getSpeechRecognitionConstructor();
    if (!SpeechRecognitionCtor) {
      const msg = `Voice recognition is not supported in this browser. ${KEYBOARD_FALLBACK_HELP}`;
      reportVoiceError(msg);
      return;
    }

    if (listening && recognitionRef.current) {
      manualStopRef.current = true;
      clearNoSpeechTimer();
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    retriedEnglishRef.current = false;
    startRecognition(langRef.current);
  }, [clearNoSpeechTimer, listening, reportVoiceError, startRecognition]);

  useEffect(() => {
    if (triggerSignal !== lastTriggerRef.current) {
      lastTriggerRef.current = triggerSignal;
      handleToggle();
    }
  }, [triggerSignal, handleToggle]);

  return (
    <div className="inline-flex flex-col items-start gap-1">
      <button
        type="button"
        onClick={handleToggle}
        aria-pressed={listening}
        aria-label={
          supported
            ? listening
              ? 'Stop voice input'
              : label
            : `${label} (voice unsupported in this browser)`
        }
        title={supported ? label : 'Voice input not supported in this browser'}
        className={`inline-flex items-center gap-2 min-h-[44px] px-4 py-2 text-sm font-medium rounded-lg border transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
          listening
            ? 'bg-[var(--accent-teal)] border-[var(--accent-teal)] text-white hover:bg-[var(--accent-teal-hover)]'
            : supported
              ? 'bg-[var(--bg-surface)] border-[var(--border-strong)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
              : 'bg-[var(--bg-subtle)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
        } ${className}`}
      >
        {listening && (
          <span
            className="w-2.5 h-2.5 rounded-full bg-white shrink-0"
            aria-hidden="true"
          />
        )}
        {supported ? (
          <Mic className="w-4 h-4 shrink-0" aria-hidden="true" />
        ) : (
          <MicOff className="w-4 h-4 shrink-0" aria-hidden="true" />
        )}
        <span>{listening ? 'Listening…' : label}</span>
      </button>
      {listening && (
        <p role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent-teal-text)]">
          <span className="w-2 h-2 rounded-full bg-[var(--accent-teal)]" aria-hidden="true" />
          <span>Listening…</span>
        </p>
      )}
      {heardText && (
        <p className="text-xs text-[var(--text-primary)]" aria-live="polite">
          <span className="font-semibold text-[var(--accent-teal-text)]">Heard:</span> {heardText}
        </p>
      )}
      {statusMessage && (
        <p className="text-xs text-[var(--warning-text)] max-w-md" role="alert">
          {statusMessage}
        </p>
      )}
    </div>
  );
}
