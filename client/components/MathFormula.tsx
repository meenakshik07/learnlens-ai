import katex from 'katex';
import { Sparkles } from 'lucide-react';
import { useMemo } from 'react';
import {
  getSpokenFormulaLabel,
  latexToReadableMath,
  mathToSpokenText,
} from '../../shared/mathDisplay';
import { normalizeLatexForKatex } from '../utils/mathFormat';

interface MathFormulaProps {
  formula: string;
  compact?: boolean;
  targetLanguage?: string;
  onExplain?: (formula: string) => void;
}

/**
 * Renders technical equations as readable math (never raw LaTeX), with
 * semantic screen-reader aria-label and a visible localized spoken-form line
 * underneath for screen readers and audio.
 */
export function MathFormula({
  formula,
  compact = false,
  targetLanguage = 'en-IN',
  onExplain,
}: MathFormulaProps) {
  const readable = useMemo(() => latexToReadableMath(formula), [formula]);
  const spoken = useMemo(
    () => mathToSpokenText(readable, targetLanguage),
    [readable, targetLanguage]
  );
  const spokenLabel = useMemo(
    () => getSpokenFormulaLabel(targetLanguage),
    [targetLanguage]
  );

  const renderedHtml = useMemo(() => {
    const normalized = normalizeLatexForKatex(formula);
    if (!normalized) return null;

    try {
      return katex.renderToString(normalized, {
        throwOnError: true,
        strict: false,
        trust: false,
        displayMode: false,
      });
    } catch {
      return null;
    }
  }, [formula]);

  return (
    <div
      className={`border border-[var(--border-strong)] bg-[var(--bg-subtle)] rounded-lg text-[var(--text-primary)] space-y-1.5 ${
        compact ? 'px-3 py-2 text-sm' : 'px-4 py-3 text-base'
      }`}
    >
      <div className="flex items-center justify-between gap-2 overflow-x-auto">
        <div
          role="math"
          aria-label={spoken || readable}
          className="overflow-x-auto flex-1"
        >
          {renderedHtml ? (
            <span
              aria-hidden="true"
              className="font-mono inline-block align-middle"
              dangerouslySetInnerHTML={{ __html: renderedHtml }}
            />
          ) : (
            <span aria-hidden="true" className="font-semibold tracking-wide text-[var(--text-primary)]">
              {readable}
            </span>
          )}
        </div>

        {onExplain && (
          <button
            type="button"
            onClick={() => onExplain(readable)}
            aria-label={`Explain and speak formula: ${spoken || readable}`}
            className="inline-flex items-center gap-1 min-h-[32px] px-2.5 py-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs font-semibold text-[var(--accent-teal-text)] hover:border-[var(--accent-teal)] shrink-0 cursor-pointer"
          >
            <Sparkles className="w-3 h-3" aria-hidden="true" />
            <span>Explain</span>
          </button>
        )}
      </div>

      {spoken && (
        <p className="text-xs leading-snug text-[var(--text-secondary)]">
          <span className="font-semibold">{spokenLabel}:</span> {spoken}
        </p>
      )}
    </div>
  );
}
