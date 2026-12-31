import { Check, Moon, Sun, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type {
  AppSettings,
  TargetLanguage,
  ThemeMode,
  VoiceFailureEntry,
  VoiceStepTiming,
} from '../types';
import { PRIMARY_LANGUAGES } from '../utils/languages';
import { loadLocalVoiceTiming } from '../utils/voiceAssistantClient';

interface SettingsViewProps {
  settings: AppSettings;
  theme: ThemeMode;
  onToggleTheme: (next: ThemeMode) => void;
  onUpdateSettings: (next: AppSettings) => void;
  onClearLocalData: () => void;
}

const SPEAKER_OPTIONS = [
  { id: 'shubh', label: 'Shubh (Clear neutral voice)' },
  { id: 'ritu', label: 'Ritu (Warm female voice)' },
  { id: 'priya', label: 'Priya (Steady female voice)' },
  { id: 'aditya', label: 'Aditya (Steady male voice)' },
  { id: 'gokul', label: 'Gokul (South Indian male voice)' },
  { id: 'kavitha', label: 'Kavitha (South Indian female voice)' },
];

export function SettingsView({
  settings,
  theme,
  onToggleTheme,
  onUpdateSettings,
  onClearLocalData,
}: SettingsViewProps) {
  const [cleared, setCleared] = useState(false);
  const [timings, setTimings] = useState<{
    pdfExtractionSec: number;
    geminiSec: number;
    sarvamTranslateSec: number;
    sarvamTtsSec: number;
    totalSec: number;
    lastModel?: string | null;
    voiceTiming?: VoiceStepTiming;
    requestModels?: Array<{
      request: string;
      model: string;
      durationSec: number;
      timestamp: string;
    }>;
  }>({
    pdfExtractionSec: 0,
    geminiSec: 0,
    sarvamTranslateSec: 0,
    sarvamTtsSec: 0,
    totalSec: 0,
    lastModel: null,
    voiceTiming: loadLocalVoiceTiming() || undefined,
    requestModels: [],
  });

  const mergeVoiceFailures = (
    serverFailures?: VoiceFailureEntry[],
    localFailures?: VoiceFailureEntry[]
  ): VoiceFailureEntry[] => {
    const combined = [...(serverFailures || []), ...(localFailures || [])];
    const seen = new Set<string>();
    const deduped: VoiceFailureEntry[] = [];
    combined
      .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))
      .forEach((item) => {
        const key = `${item.stage}|${item.errorType}|${item.cause}|${item.timestamp.slice(0, 19)}`;
        if (!seen.has(key)) {
          seen.add(key);
          deduped.push(item);
        }
      });
    return deduped.slice(0, 10);
  };

  const refreshTimings = () => {
    const localVoice = loadLocalVoiceTiming();
    fetch('/api/timing')
      .then((res) => res.json())
      .then((data) => {
        if (data?.timings) {
          const serverVoice = data.timings.voiceTiming as VoiceStepTiming | undefined;
          const mergedFailures = mergeVoiceFailures(serverVoice?.failures, localVoice?.failures);
          const mergedVoice: VoiceStepTiming | undefined = serverVoice || localVoice
            ? {
                recordSec: serverVoice?.recordSec ?? localVoice?.recordSec ?? 0,
                speechToTextSec: serverVoice?.speechToTextSec ?? localVoice?.speechToTextSec ?? 0,
                geminiSec: serverVoice?.geminiSec ?? localVoice?.geminiSec ?? 0,
                speechSec: serverVoice?.speechSec ?? localVoice?.speechSec ?? 0,
                sttProvider: serverVoice?.sttProvider ?? localVoice?.sttProvider,
                ttsProvider: serverVoice?.ttsProvider ?? localVoice?.ttsProvider,
                modelUsed: serverVoice?.modelUsed ?? localVoice?.modelUsed,
                failures: mergedFailures,
                updatedAt: serverVoice?.updatedAt ?? localVoice?.updatedAt,
              }
            : undefined;
          setTimings({
            ...data.timings,
            voiceTiming: mergedVoice,
          });
        }
      })
      .catch(() => {
        if (localVoice) {
          setTimings((prev) => ({ ...prev, voiceTiming: localVoice }));
        }
      });
  };

  useEffect(() => {
    refreshTimings();
  }, []);

  const handleLanguageChange = (lang: TargetLanguage) => {
    onUpdateSettings({ ...settings, defaultLanguage: lang });
  };

  return (
    <section aria-label="Workspace settings" className="max-w-2xl space-y-6">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[var(--text-primary)]">
          Settings
        </h1>
        <p className="text-base text-[var(--text-secondary)] mt-1">
          Configure your preferred study language, appearance, audio voice, accessibility profile, and local storage.
        </p>
      </div>

      <div className="ll-card rounded-2xl p-6 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-lg font-semibold text-[var(--text-primary)]">
            Timing (Last Run per Stage)
          </h2>
          <button
            type="button"
            onClick={refreshTimings}
            className="px-3 py-1 text-xs font-medium rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-primary)] hover:border-[var(--accent-teal)] cursor-pointer"
          >
            Refresh
          </button>
        </div>
        <p className="text-xs text-[var(--text-secondary)] font-mono bg-[var(--bg-subtle)] p-3 rounded-xl border border-[var(--border-subtle)]">
          PDF Extraction: {timings.pdfExtractionSec}s | Gemini Calls: {timings.geminiSec}s | Sarvam Translate: {timings.sarvamTranslateSec}s | Sarvam TTS: {timings.sarvamTtsSec}s (Total: {timings.totalSec}s)
          {timings.lastModel ? ` | Last Model: ${timings.lastModel}` : ''}
        </p>
        {timings.voiceTiming && (
          <p className="text-xs text-[var(--text-secondary)] font-mono bg-[var(--bg-subtle)] p-3 rounded-xl border border-[var(--border-subtle)]">
            Voice Assistant: record: {timings.voiceTiming.recordSec}s | speech-to-text: {timings.voiceTiming.speechToTextSec}s | gemini: {timings.voiceTiming.geminiSec}s | speech: {timings.voiceTiming.speechSec}s
            {timings.voiceTiming.sttProvider ? ` (${timings.voiceTiming.sttProvider})` : ''}
            {timings.voiceTiming.ttsProvider ? ` | tts: ${timings.voiceTiming.ttsProvider}` : ''}
            {timings.voiceTiming.modelUsed ? ` | model: ${timings.voiceTiming.modelUsed}` : ''}
          </p>
        )}
        {timings.voiceTiming?.failures && timings.voiceTiming.failures.length > 0 && (
          <div className="text-xs font-mono bg-[var(--danger-bg)]/40 p-3 rounded-xl border border-[var(--danger-border)]/50 space-y-1 text-[var(--text-secondary)]">
            <p className="font-semibold text-[var(--danger-text)]">
              Voice Failure Log
            </p>
            <ul className="space-y-0.5">
              {timings.voiceTiming.failures.slice(0, 10).map((f, idx) => (
                <li key={`${f.timestamp}-${idx}`}>
                  [{new Date(f.timestamp).toLocaleTimeString()}] {f.stage} ({f.errorType}): {f.cause}
                </li>
              ))}
            </ul>
          </div>
        )}
        {timings.requestModels && timings.requestModels.length > 0 && (
          <div className="text-xs font-mono bg-[var(--bg-subtle)] p-3 rounded-xl border border-[var(--border-subtle)] space-y-1 text-[var(--text-secondary)]">
            <p className="font-semibold text-[var(--text-primary)]">
              Recent Model Responses
            </p>
            <ul className="space-y-0.5">
              {timings.requestModels.slice(0, 6).map((entry, idx) => (
                <li key={`${entry.timestamp}-${idx}`}>
                  {entry.request}: {entry.model} ({entry.durationSec}s)
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div className="ll-card rounded-2xl p-6 space-y-6">
        <div className="space-y-2">
          <span className="block text-sm font-semibold text-[var(--text-primary)]">
            Appearance theme
          </span>
          <div className="inline-flex p-1 bg-[var(--bg-subtle)] rounded-xl border border-[var(--border-subtle)]">
            <button
              type="button"
              aria-pressed={theme === 'light'}
              onClick={() => onToggleTheme('light')}
              className={`inline-flex items-center gap-2 min-h-[40px] px-4 py-1.5 text-sm font-medium rounded-lg cursor-pointer ${
                theme === 'light'
                  ? 'bg-[var(--bg-surface)] text-[var(--accent-teal-text)] shadow-xs'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              <Sun className="w-4 h-4" aria-hidden="true" />
              <span>Warm light</span>
            </button>
            <button
              type="button"
              aria-pressed={theme === 'dark'}
              onClick={() => onToggleTheme('dark')}
              className={`inline-flex items-center gap-2 min-h-[40px] px-4 py-1.5 text-sm font-medium rounded-lg cursor-pointer ${
                theme === 'dark'
                  ? 'bg-[var(--bg-surface)] text-[var(--accent-teal-text)] shadow-xs'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              <Moon className="w-4 h-4" aria-hidden="true" />
              <span>Deep navy dark</span>
            </button>
          </div>
        </div>

        <div className="space-y-2">
          <label htmlFor="settings-default-lang" className="block text-sm font-semibold text-[var(--text-primary)]">
            Language
          </label>
          <select
            id="settings-default-lang"
            value={settings.defaultLanguage}
            onChange={(e) => handleLanguageChange(e.target.value as TargetLanguage)}
            className="w-full min-h-[44px] rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-sm"
          >
            {PRIMARY_LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>
                {l.label}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-2">
          <label htmlFor="sarvam-speaker-select" className="block text-sm font-semibold text-[var(--text-primary)]">
            Audio narration voice
          </label>
          <select
            id="sarvam-speaker-select"
            value={settings.speaker}
            onChange={(e) => onUpdateSettings({ ...settings, speaker: e.target.value })}
            className="w-full min-h-[44px] rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-sm"
          >
            {SPEAKER_OPTIONS.map((sp) => (
              <option key={sp.id} value={sp.id}>
                {sp.label}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-2">
          <label htmlFor="sarvam-pace-select" className="block text-sm font-semibold text-[var(--text-primary)]">
            Default audio speaking pace
          </label>
          <select
            id="sarvam-pace-select"
            value={String(settings.pace)}
            onChange={(e) => onUpdateSettings({ ...settings, pace: Number(e.target.value) })}
            className="w-full min-h-[44px] rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-sm"
          >
            <option value="0.85">0.85x (Slower for careful listening)</option>
            <option value="1">1.0x (Standard pace)</option>
            <option value="1.15">1.15x (Slightly faster)</option>
            <option value="1.25">1.25x (Brisk pace)</option>
          </select>
        </div>
      </div>

      <div className="ll-card rounded-2xl p-6 space-y-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-[var(--text-primary)]">
            Local private study storage
          </h2>
          <p className="text-sm text-[var(--text-secondary)] mt-1">
            Uploaded chapters, extracted pages, embeddings, notes, translations, quiz history, saved audio lessons, and offline study capsules are stored privately in your browser&apos;s IndexedDB. Nothing is stored on the server after a request finishes.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => {
              onClearLocalData();
              setCleared(true);
            }}
            className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 text-sm font-medium text-[var(--danger-text)] bg-[var(--danger-bg)] border border-[var(--danger-border)] rounded-xl hover:opacity-90 cursor-pointer"
          >
            <Trash2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Clear saved documents &amp; review labels</span>
          </button>

          {cleared && (
            <span className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--success-text)]">
              <Check className="w-4 h-4" aria-hidden="true" />
              Local workspace cleared
            </span>
          )}
        </div>
      </div>
    </section>
  );
}
