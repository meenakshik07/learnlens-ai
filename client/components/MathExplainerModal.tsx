import { Loader2, RefreshCw, Volume2, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { MathExplanationResult, TargetLanguage } from '../types';
import { toFriendlyAiError } from '../utils/errorMessage';
import { buildAccessibleMathLabel } from '../utils/mathFormat';
import { speakBrowserUtterance, stopBrowserUtterance } from '../utils/voice';
import { MathFormula } from './MathFormula';

interface MathExplainerModalProps {
  open: boolean;
  expression: string;
  contextText?: string;
  targetLanguage: TargetLanguage;
  onClose: () => void;
}

export function MathExplainerModal({
  open,
  expression,
  contextText,
  targetLanguage,
  onClose,
}: MathExplainerModalProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<MathExplanationResult | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  const triggerRetry = useCallback(() => {
    setRetryCount((c) => c + 1);
  }, []);

  useEffect(() => {
    if (!open || !expression.trim()) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setResult(null);

    void fetch('/api/learning/math-explain', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expression, contextText, targetLanguage }),
    })
      .then((res) => res.json().then((d) => ({ ok: res.ok, d })))
      .then(({ ok, d }) => {
        if (cancelled) return;
        const payload = d as { explanation?: MathExplanationResult; error?: { message?: string } };
        if (!ok || !payload.explanation) {
          throw new Error(payload.error?.message || 'Could not analyze expression.');
        }
        setResult(payload.explanation);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(toFriendlyAiError(err));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      stopBrowserUtterance();
    };
  }, [open, expression, contextText, targetLanguage, retryCount]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        stopBrowserUtterance();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const fallbackSpoken = buildAccessibleMathLabel(expression);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="math-explainer-title"
        className="w-full max-w-2xl ll-card rounded-2xl p-6 space-y-5 max-h-[88vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between gap-4 border-b border-[var(--border-subtle)] pb-3">
          <div>
            <h2 id="math-explainer-title" className="font-display text-xl font-semibold">
              Mathematical &amp; Scientific Audio Breakdown
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Natural spoken math narration, MathML rendering, variables, and step-by-step walkthrough.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              stopBrowserUtterance();
              onClose();
            }}
            aria-label="Close math explainer"
            title="Close math explainer"
            className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-xl border border-[var(--border-subtle)] cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <MathFormula formula={expression} />

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              speakBrowserUtterance({
                text: result?.spokenNarration || fallbackSpoken,
                lang: targetLanguage === 'en-IN' ? 'en-IN' : targetLanguage,
                allowCrossLocaleFallback: true,
              })
            }
            className="inline-flex items-center gap-2 min-h-[42px] px-4 py-2 rounded-xl bg-[var(--accent-teal)] text-white text-sm font-semibold hover:bg-[var(--accent-teal-hover)] cursor-pointer"
          >
            <Volume2 className="w-4 h-4" aria-hidden="true" />
            <span>Speak Formula Aloud</span>
          </button>
        </div>

        {loading && (
          <div className="flex items-center gap-2 text-sm text-[var(--text-secondary)] py-4">
            <Loader2 className="w-4 h-4 animate-spin text-[var(--accent-teal)]" aria-hidden="true" />
            <span>Generating step-by-step mathematical explanation and MathML...</span>
          </div>
        )}

        {error && (
          <div role="alert" className="p-3 rounded-xl bg-[var(--danger-bg)] border border-[var(--danger-border)] text-[var(--danger-text)] text-sm flex flex-wrap items-center justify-between gap-2">
            <span>
              {error} (Accessible reading: {fallbackSpoken})
            </span>
            <button
              type="button"
              onClick={triggerRetry}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg bg-[var(--accent-teal)] text-white text-xs font-semibold cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Try again</span>
            </button>
          </div>
        )}

        {result && (
          <div className="space-y-4 text-sm">
            <div className="p-4 rounded-xl bg-[var(--bg-callout)] border border-[var(--accent-teal)]/30 space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold uppercase text-[var(--accent-teal-text)]">
                  Natural Spoken Narration
                </p>
                <span className="text-xs font-semibold px-2 py-0.5 rounded bg-[var(--warning-bg)] border border-[var(--warning-border)] text-[var(--warning-text)]">
                  AI description, not verified
                </span>
              </div>
              <p className="font-medium leading-relaxed">{result.spokenNarration}</p>
            </div>

            {result.variables.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs font-semibold uppercase text-[var(--text-secondary)]">
                  Variable-by-Variable Breakdown
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {result.variables.map((v, i) => (
                    <div
                      key={i}
                      className="p-3 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)]"
                    >
                      <span className="font-mono font-bold text-[var(--accent-teal-text)]">
                        {v.symbol}
                      </span>{' '}
                      — {v.meaning} {v.unit ? `(${v.unit})` : ''}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {result.stepByStepBreakdown.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs font-semibold uppercase text-[var(--text-secondary)]">
                  Step-by-Step Walkthrough
                </p>
                <ol className="list-decimal pl-5 space-y-1">
                  {result.stepByStepBreakdown.map((step, i) => (
                    <li key={i}>{step}</li>
                  ))}
                </ol>
              </div>
            )}

            {result.physicalMeaning && (
              <p className="p-3 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)]">
                <strong>Physical / Conceptual Meaning:</strong> {result.physicalMeaning}
              </p>
            )}

            {result.commonMistakes && (
              <p className="p-3 rounded-xl bg-[var(--warning-bg)] border border-[var(--warning-border)] text-[var(--warning-text)]">
                <strong>Watch out:</strong> {result.commonMistakes}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
