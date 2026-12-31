import { BookMarked, Loader2, RefreshCw, Search, Trash2, Volume2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { TargetLanguage, VocabExplanation } from '../types';
import { toFriendlyAiError } from '../utils/errorMessage';
import { speakBrowserUtterance } from '../utils/voice';

interface VocabAssistantModalProps {
  open: boolean;
  initialTerm?: string;
  contextSentence?: string;
  targetLanguage: TargetLanguage;
  savedVocab: VocabExplanation[];
  onSaveVocab: (item: VocabExplanation) => void;
  onRemoveVocab: (term: string) => void;
  onClose: () => void;
}

export function VocabAssistantModal({
  open,
  initialTerm = '',
  contextSentence = '',
  targetLanguage,
  savedVocab,
  onSaveVocab,
  onRemoveVocab,
  onClose,
}: VocabAssistantModalProps) {
  const [term, setTerm] = useState(initialTerm);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [current, setCurrent] = useState<VocabExplanation | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const lookupTerm = async (lookupWord: string) => {
    const clean = lookupWord.trim();
    if (!clean) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/learning/vocab', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          term: clean,
          contextSentence,
          targetLanguage,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        vocab?: VocabExplanation;
        error?: { message?: string };
      };
      if (!res.ok || !data.vocab) {
        throw new Error(data.error?.message || 'Could not look up word.');
      }
      setCurrent(data.vocab);
    } catch (err) {
      setError(toFriendlyAiError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="vocab-assistant-title"
        className="w-full max-w-2xl ll-card rounded-2xl p-6 space-y-5 max-h-[88vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between gap-4 border-b border-[var(--border-subtle)] pb-3">
          <div className="flex items-center gap-2">
            <BookMarked className="w-5 h-5 text-[var(--accent-teal)]" aria-hidden="true" />
            <h2 id="vocab-assistant-title" className="font-display text-xl font-semibold">
              Vocabulary Assistant &amp; Personal Glossary
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close vocabulary assistant"
            title="Close vocabulary assistant"
            className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-xl border border-[var(--border-subtle)] cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void lookupTerm(term);
          }}
          className="flex flex-wrap gap-2"
        >
          <input
            type="text"
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            placeholder="Enter any difficult term, e.g. permittivity, dipole, capacitance..."
            aria-label="Word or technical term to explain"
            className="flex-1 min-w-[200px] min-h-[44px] px-3.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm"
          />
          <button
            type="submit"
            disabled={loading || !term.trim()}
            className="inline-flex items-center gap-1.5 min-h-[44px] px-5 rounded-xl bg-[var(--accent-teal)] text-white text-sm font-semibold hover:bg-[var(--accent-teal-hover)] disabled:opacity-50 cursor-pointer"
          >
            {loading ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <Search className="w-4 h-4" aria-hidden="true" />
            )}
            <span>Explain Term</span>
          </button>
        </form>

        {error && (
          <div role="alert" className="p-3 rounded-xl bg-[var(--danger-bg)] border border-[var(--danger-border)] text-[var(--danger-text)] text-sm flex flex-wrap items-center justify-between gap-2">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => void lookupTerm(term)}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg bg-[var(--accent-teal)] text-white text-xs font-semibold cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Try again</span>
            </button>
          </div>
        )}

        {current && (
          <div className="p-4 rounded-xl bg-[var(--bg-callout)] border border-[var(--accent-teal)]/30 space-y-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-lg font-bold">{current.term}</h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  Pronunciation: <strong>{current.pronunciationGuide}</strong>
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    speakBrowserUtterance({
                      text: `${current.term}. ${current.simpleMeaning}`,
                      lang: 'en-IN',
                      allowCrossLocaleFallback: true,
                    })
                  }
                  className="inline-flex items-center gap-1 min-h-[36px] px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs font-semibold cursor-pointer"
                >
                  <Volume2 className="w-3.5 h-3.5 text-[var(--accent-teal)]" aria-hidden="true" />
                  <span>Pronounce</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSaveVocab({ ...current, savedAt: new Date().toISOString() })}
                  className="min-h-[36px] px-3 rounded-lg bg-[var(--accent-teal)] text-white text-xs font-semibold cursor-pointer"
                >
                  Save to Glossary
                </button>
              </div>
            </div>

            <p className="ll-reading-surface">
              <strong>Simple Meaning:</strong> {current.simpleMeaning}
            </p>
            <p className="ll-reading-surface">
              <strong>Practical Example:</strong> {current.practicalExample}
            </p>
            {current.translatedTerm && (
              <p className="font-indic">
                <strong>Translation:</strong> {current.translatedTerm} — {current.translatedMeaning}
              </p>
            )}
          </div>
        )}

        {/* Saved Personal Glossary */}
        <div className="space-y-2 pt-2 border-t border-[var(--border-subtle)]">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
            Saved Personal Glossary ({savedVocab.length})
          </h3>
          {savedVocab.length === 0 ? (
            <p className="text-sm text-[var(--text-secondary)]">
              No saved words yet. Look up any difficult word above and save it for quick revision.
            </p>
          ) : (
            <div className="space-y-2">
              {savedVocab.map((v) => (
                <div
                  key={v.term}
                  className="p-3 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] flex items-start justify-between gap-3 text-sm"
                >
                  <div>
                    <p className="font-semibold">
                      {v.term}{' '}
                      <span className="text-xs font-normal text-[var(--text-secondary)]">
                        ({v.pronunciationGuide})
                      </span>
                    </p>
                    <p className="text-[var(--text-secondary)]">{v.simpleMeaning}</p>
                    {v.translatedTerm && (
                      <p className="font-indic text-xs text-[var(--accent-teal-text)] mt-0.5">
                        {v.translatedTerm}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => onRemoveVocab(v.term)}
                    aria-label={`Remove ${v.term} from saved vocabulary`}
                    className="p-2 text-[var(--text-secondary)] hover:text-[var(--danger-text)] cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
