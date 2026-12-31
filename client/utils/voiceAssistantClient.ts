import type {
  VoiceErrorType,
  VoiceFailureEntry,
  VoiceStepTiming,
  VoiceSupportedLanguage,
} from '../types';
import { speakBrowserUtterance, stopBrowserUtterance } from './voice';

export const VOICE_TIMING_STORAGE_KEY = 'learnlens:voice-timing';

let sharedBeepCtx: AudioContext | null = null;
let activeAssistantAudio: HTMLAudioElement | null = null;
let activeSpeechAbort = false;
let pendingSpeechAbortResolver: (() => void) | null = null;
const externalSpeechSources = new Set<string>();

export function setExternalSpeechActive(sourceId: string, active: boolean): void {
  if (active) {
    externalSpeechSources.add(sourceId);
  } else {
    externalSpeechSources.delete(sourceId);
  }
}

export function isAppSpeaking(): boolean {
  if (externalSpeechSources.size > 0) return true;
  if (activeAssistantAudio && !activeAssistantAudio.paused) return true;
  if (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    (window.speechSynthesis.speaking || window.speechSynthesis.pending)
  ) {
    return true;
  }
  return false;
}

function getBeepAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedBeepCtx || sharedBeepCtx.state === 'closed') {
    sharedBeepCtx = new Ctor();
  }
  if (sharedBeepCtx.state === 'suspended') {
    void sharedBeepCtx.resume().catch(() => {});
  }
  return sharedBeepCtx;
}

/**
 * Plays a short non-intrusive acoustic beep on start/stop recording.
 */
export async function playVoiceBeep(kind: 'start' | 'stop'): Promise<void> {
  const ctx = getBeepAudioContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';

    if (kind === 'start') {
      osc.frequency.setValueAtTime(640, now);
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.09);
    } else {
      osc.frequency.setValueAtTime(740, now);
      osc.frequency.exponentialRampToValueAtTime(480, now + 0.11);
    }

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.14, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.15);

    await new Promise<void>((resolve) => setTimeout(resolve, 145));
  } catch {
    // Ignore audio cue failures gracefully
  }
}

export function stopActiveAssistantSpeech(): void {
  activeSpeechAbort = true;
  stopBrowserUtterance();
  if (activeAssistantAudio) {
    activeAssistantAudio.pause();
    activeAssistantAudio.currentTime = 0;
    activeAssistantAudio.onended = null;
    activeAssistantAudio.onerror = null;
    activeAssistantAudio = null;
  }
  if (pendingSpeechAbortResolver) {
    const resolveNow = pendingSpeechAbortResolver;
    pendingSpeechAbortResolver = null;
    resolveNow();
  }
}

export function getUncaughtVoiceMessage(lang: VoiceSupportedLanguage): string {
  switch (lang) {
    case 'ta-IN':
      return 'என்னால் தெளிவாகக் கேட்க முடியவில்லை. தயவுசெய்து Talk பொத்தானை அழுத்தி மீண்டும் முயற்சிக்கவும்.';
    case 'ml-IN':
      return 'എനിക്ക് വ്യക്തമായി കേൾക്കാൻ കഴിഞ്ഞില്ല. ദയവായി Talk ബട്ടൺ അമർത്തി വീണ്ടും ശ്രമിക്കുക.';
    case 'hi-IN':
      return 'मुझे ठीक से सुनाई नहीं दिया। कृपया Talk बटन दबाकर फिर से प्रयास करें।';
    default:
      return "I didn't catch that. Please press Talk and try again.";
  }
}

export function getHonestPlannerFailurePrefix(errorType: VoiceErrorType): string {
  switch (errorType) {
    case 'no_credits':
      return "The AI service has no credits left, I'll use basic commands instead.";
    case 'network':
      return "Can't reach the AI service over the network, I'll use basic commands instead.";
    case 'model_busy':
      return "The AI service is busy, I'll use basic commands instead.";
    default:
      return "The AI service is unavailable, I'll use basic commands instead.";
  }
}

export function getHonestTtsFallbackNotice(errorType: VoiceErrorType): string {
  switch (errorType) {
    case 'no_credits':
      return 'Sarvam voice output is out of credits, using browser voice instead.';
    case 'network':
      return 'Could not reach Sarvam voice output over the network, using browser voice instead.';
    case 'model_busy':
      return 'Sarvam voice output is busy, using browser voice instead.';
    default:
      return 'Sarvam voice output failed, using browser voice instead.';
  }
}

export function normalizeClientVoiceLanguage(raw?: string | null): VoiceSupportedLanguage {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'ta' || val === 'ta-in') return 'ta-IN';
  if (val === 'ml' || val === 'ml-in') return 'ml-IN';
  if (val === 'hi' || val === 'hi-in') return 'hi-IN';
  return 'en-IN';
}

export async function speakShortCue(text: string, lang: VoiceSupportedLanguage = 'en-IN'): Promise<void> {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  await new Promise<void>((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    const timer = setTimeout(done, 950);
    const res = speakBrowserUtterance({
      text,
      lang,
      rate: 1.05,
      allowCrossLocaleFallback: true,
      onEnd: () => {
        clearTimeout(timer);
        done();
      },
      onError: () => {
        clearTimeout(timer);
        done();
      },
    });
    if (!res.started) {
      clearTimeout(timer);
      done();
    }
  });
}

async function playAudioChunksSequential(chunks: string[], mimeType: string): Promise<void> {
  for (const chunk of chunks) {
    if (activeSpeechAbort || !chunk) return;
    await new Promise<void>((resolve, reject) => {
      const audio = new Audio(`data:${mimeType || 'audio/wav'};base64,${chunk}`);
      activeAssistantAudio = audio;
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        if (pendingSpeechAbortResolver === done) {
          pendingSpeechAbortResolver = null;
        }
        if (activeAssistantAudio === audio) {
          activeAssistantAudio = null;
        }
        resolve();
      };
      pendingSpeechAbortResolver = done;
      audio.onended = done;
      audio.onerror = () => {
        if (settled) return;
        settled = true;
        if (pendingSpeechAbortResolver === done) {
          pendingSpeechAbortResolver = null;
        }
        if (activeAssistantAudio === audio) {
          activeAssistantAudio = null;
        }
        reject(new Error('Audio chunk playback failed'));
      };
      void audio.play().catch((err) => {
        if (settled) return;
        settled = true;
        if (pendingSpeechAbortResolver === done) {
          pendingSpeechAbortResolver = null;
        }
        if (activeAssistantAudio === audio) {
          activeAssistantAudio = null;
        }
        reject(err);
      });
    });
  }
}

async function speakViaBrowserAsync(
  text: string,
  lang: VoiceSupportedLanguage,
  pace: number
): Promise<boolean> {
  if (activeSpeechAbort) return false;
  return await new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (pendingSpeechAbortResolver === abortFinish) {
        pendingSpeechAbortResolver = null;
      }
      resolve(ok);
    };
    const abortFinish = () => finish(false);
    pendingSpeechAbortResolver = abortFinish;

    const wordsCount = Math.max(4, text.split(/\s+/).length);
    const timeoutMs = Math.min(24000, Math.max(3500, wordsCount * 700));
    const timer = setTimeout(() => finish(true), timeoutMs);

    const res = speakBrowserUtterance({
      text,
      lang,
      rate: pace || 1.0,
      allowCrossLocaleFallback: true,
      onEnd: () => finish(true),
      onError: () => finish(false),
    });
    if (!res.started) {
      finish(false);
    }
  });
}

/**
 * Speaks the assistant's reply aloud in the same language the user spoke.
 * Uses server Sarvam/Gemini TTS for Tamil/Malayalam/Hindi (for authentic natural Indic speech)
 * with automatic fallback to browser speech synthesis, and Web Speech for English.
 */
export async function speakAssistantReply(params: {
  text: string;
  lang: VoiceSupportedLanguage;
  pace?: number;
  speaker?: string;
  documentId?: string;
  onSarvamTtsFailed?: (info: {
    errorType: VoiceErrorType;
    notice: string;
    cause: string;
  }) => void;
}): Promise<{
  speechSec: number;
  ttsProvider: string;
  ttsFallbackReason?: string;
  aborted?: boolean;
}> {
  const clean = params.text.trim();
  if (!clean) return { speechSec: 0, ttsProvider: 'none' };

  stopActiveAssistantSpeech();
  activeSpeechAbort = false;
  const startedAt = performance.now();
  const safePace = Math.min(2.0, Math.max(0.5, params.pace || 1.0));
  let sarvamFallbackNotice: string | undefined;

  // For Indic languages, prefer server /api/learning/speak-text (Sarvam Bulbul / Gemini TTS)
  if (params.lang !== 'en-IN') {
    try {
      const response = await fetch('/api/learning/speak-text', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          documentId: params.documentId || 'voice-assistant',
          sectionId: 'voice-reply',
          title: 'Voice Assistant Reply',
          page: 1,
          text: clean,
          targetLanguage: params.lang,
          speaker: params.speaker || 'shubh',
          pace: safePace,
          stream: false,
        }),
      });
      if (response.ok && !activeSpeechAbort) {
        const data = (await response.json().catch(() => ({}))) as {
          audio?: {
            provider?: string;
            sections?: Array<{ audioChunks: string[]; mimeType: string }>;
          };
        };
        const sec = data.audio?.sections?.[0];
        if (sec && Array.isArray(sec.audioChunks) && sec.audioChunks.length > 0) {
          await playAudioChunksSequential(sec.audioChunks, sec.mimeType || 'audio/wav');
          return {
            speechSec: Number(((performance.now() - startedAt) / 1000).toFixed(2)),
            ttsProvider: data.audio?.provider || 'sarvam-tts',
          };
        }
        const emptyNotice = getHonestTtsFallbackNotice('tts_failed');
        sarvamFallbackNotice = emptyNotice;
        params.onSarvamTtsFailed?.({
          errorType: 'tts_failed',
          notice: emptyNotice,
          cause: 'Server returned empty TTS audio chunks',
        });
      } else if (!response.ok) {
        const errPayload = (await response.json().catch(() => ({}))) as {
          error?: { errorType?: VoiceErrorType; message?: string; code?: string };
        };
        const errorType: VoiceErrorType =
          errPayload.error?.errorType || (response.status === 402 ? 'no_credits' : 'tts_failed');
        const notice = getHonestTtsFallbackNotice(errorType);
        sarvamFallbackNotice = notice;
        params.onSarvamTtsFailed?.({
          errorType,
          notice,
          cause: errPayload.error?.message || `HTTP ${response.status} (${errPayload.error?.code || 'TTS_ERROR'})`,
        });
      }
    } catch (err) {
      const cause = err instanceof Error ? err.message : 'Network error calling /api/learning/speak-text';
      const notice = getHonestTtsFallbackNotice('network');
      sarvamFallbackNotice = notice;
      params.onSarvamTtsFailed?.({
        errorType: 'network',
        notice,
        cause,
      });
    }
  }

  // English primary OR honest Indic fallback via browser speechSynthesis
  if (activeSpeechAbort) {
    return {
      speechSec: Number(((performance.now() - startedAt) / 1000).toFixed(2)),
      ttsProvider: 'aborted',
      ttsFallbackReason: sarvamFallbackNotice,
      aborted: true,
    };
  }
  const spokenViaBrowser = sarvamFallbackNotice ? `${sarvamFallbackNotice} ${clean}` : clean;
  const ok = await speakViaBrowserAsync(spokenViaBrowser, params.lang, safePace);
  if (ok) {
    return {
      speechSec: Number(((performance.now() - startedAt) / 1000).toFixed(2)),
      ttsProvider: sarvamFallbackNotice ? 'browser-tts (fallback)' : 'browser-tts',
      ttsFallbackReason: sarvamFallbackNotice,
      aborted: activeSpeechAbort,
    };
  }

  // Last resort if English Web Speech failed: try /api/learning/speak-text
  if (params.lang === 'en-IN' && !activeSpeechAbort) {
    try {
      const response = await fetch('/api/learning/speak-text', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          documentId: params.documentId || 'voice-assistant',
          sectionId: 'voice-reply-en',
          title: 'Voice Assistant Reply',
          page: 1,
          text: clean,
          targetLanguage: 'en-IN',
          speaker: params.speaker || 'shubh',
          pace: safePace,
          stream: false,
        }),
      });
      if (response.ok && !activeSpeechAbort) {
        const data = (await response.json().catch(() => ({}))) as {
          audio?: {
            provider?: string;
            sections?: Array<{ audioChunks: string[]; mimeType: string }>;
          };
        };
        const sec = data.audio?.sections?.[0];
        if (sec && sec.audioChunks.length > 0) {
          await playAudioChunksSequential(sec.audioChunks, sec.mimeType || 'audio/wav');
          return {
            speechSec: Number(((performance.now() - startedAt) / 1000).toFixed(2)),
            ttsProvider: data.audio?.provider || 'server-tts',
            aborted: activeSpeechAbort,
          };
        }
      }
    } catch {
      // Ignore
    }
  }

  return {
    speechSec: Number(((performance.now() - startedAt) / 1000).toFixed(2)),
    ttsProvider: activeSpeechAbort ? 'aborted' : 'transcript-only',
    ttsFallbackReason: sarvamFallbackNotice,
    aborted: activeSpeechAbort,
  };
}

export function saveLocalVoiceTiming(timing: VoiceStepTiming): void {
  if (typeof window === 'undefined') return;
  try {
    const existing = loadLocalVoiceTiming();
    const mergedFailures =
      timing.failures && timing.failures.length > 0
        ? timing.failures.slice(0, 10)
        : existing?.failures || [];
    const payload: VoiceStepTiming = {
      ...timing,
      failures: mergedFailures,
    };
    localStorage.setItem(VOICE_TIMING_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }
}

export function recordLocalVoiceFailure(
  entry: Omit<VoiceFailureEntry, 'timestamp'>
): VoiceStepTiming {
  const existing = loadLocalVoiceTiming();
  const nextEntry: VoiceFailureEntry = {
    ...entry,
    timestamp: new Date().toISOString(),
  };
  const nextFailures = [nextEntry, ...(existing?.failures || [])].slice(0, 10);
  const updated: VoiceStepTiming = {
    recordSec: existing?.recordSec || 0,
    speechToTextSec: existing?.speechToTextSec || 0,
    geminiSec: existing?.geminiSec || 0,
    speechSec: existing?.speechSec || 0,
    sttProvider: existing?.sttProvider,
    ttsProvider: existing?.ttsProvider,
    modelUsed: existing?.modelUsed,
    failures: nextFailures,
    updatedAt: nextEntry.timestamp,
  };
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(VOICE_TIMING_STORAGE_KEY, JSON.stringify(updated));
    } catch {
      // Ignore quota errors
    }
  }
  return updated;
}

export async function reportVoiceFailureToServer(
  entry: Omit<VoiceFailureEntry, 'timestamp'>
): Promise<VoiceStepTiming> {
  const local = recordLocalVoiceFailure(entry);
  try {
    await fetch('/api/learning/voice-timing', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ failure: entry }),
    });
  } catch {
    // Already persisted locally
  }
  return local;
}

export function loadLocalVoiceTiming(): VoiceStepTiming | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(VOICE_TIMING_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<VoiceStepTiming>;
    if (
      typeof parsed.geminiSec !== 'number' &&
      typeof parsed.speechSec !== 'number' &&
      !Array.isArray(parsed.failures)
    ) {
      return null;
    }
    return {
      recordSec: Number(parsed.recordSec) || 0,
      speechToTextSec: Number(parsed.speechToTextSec) || 0,
      geminiSec: Number(parsed.geminiSec) || 0,
      speechSec: Number(parsed.speechSec) || 0,
      sttProvider: parsed.sttProvider,
      ttsProvider: parsed.ttsProvider,
      modelUsed: parsed.modelUsed,
      failures: Array.isArray(parsed.failures) ? parsed.failures.slice(0, 10) : [],
      updatedAt: parsed.updatedAt,
    };
  } catch {
    return null;
  }
}
