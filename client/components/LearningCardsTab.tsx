import {
  AlertCircle,
  CheckCircle2,
  Eye,
  Layers,
  RefreshCw,
  Volume2,
} from 'lucide-react';
import { useState } from 'react';
import type { LearningCardItem } from '../types';
import { speakBrowserUtterance } from '../utils/voice';
import { ReviewBadgeBar } from './ReviewBadgeBar';
import { RichMathText } from './RichMathText';

interface LearningCardsTabProps {
  cards?: LearningCardItem[];
  loading: boolean;
  error: string | null;
  reviewed: boolean;
  onToggleReviewed: () => void;
  onGenerate: () => void;
  onToggleMastered: (cardId: string) => void;
}

export function LearningCardsTab({
  cards,
  loading,
  error,
  reviewed,
  onToggleReviewed,
  onGenerate,
  onToggleMastered,
}: LearningCardsTabProps) {
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});

  if (loading) {
    return (
      <div className="space-y-5" aria-busy="true">
        <div className="ll-card p-6 space-y-3">
          <div className="ll-skeleton h-5 w-52" />
          <p className="text-sm text-[var(--text-secondary)]">
            Building focused single-concept learning cards from your chapter…
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {[0, 1].map((n) => (
            <div key={n} className="ll-card p-6 space-y-3">
              <div className="ll-skeleton h-5 w-3/4" />
              <div className="ll-skeleton h-4 w-full" />
              <div className="ll-skeleton h-4 w-5/6" />
              <div className="ll-skeleton h-16 w-full mt-2" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div role="alert" className="ll-card rounded-2xl p-6 border-[var(--danger-border)] space-y-4">
        <div className="flex items-start gap-2 text-[var(--danger-text)]">
          <AlertCircle className="w-5 h-5 shrink-0" aria-hidden="true" />
          <p className="text-sm">{error}</p>
        </div>
        <button
          type="button"
          onClick={onGenerate}
          className="ll-btn-primary"
        >
          <RefreshCw className="w-4 h-4" aria-hidden="true" />
          <span>Try again</span>
        </button>
      </div>
    );
  }

  if (!cards || cards.length === 0) {
    return (
      <div className="ll-card rounded-2xl p-10 text-center space-y-4">
        <Layers className="w-8 h-8 text-[var(--accent-teal)] mx-auto" aria-hidden="true" />
        <div className="max-w-lg mx-auto space-y-1.5">
          <h2 className="font-display text-xl font-semibold">Structured Learning Cards</h2>
          <p className="text-base text-[var(--text-secondary)]">
            Break dense pages into calm, one-concept cards with plain explanations, real-world examples, key terms, audio, and quick self-check questions.
          </p>
        </div>
        <button
          type="button"
          onClick={onGenerate}
          className="ll-btn-primary"
        >
          Generate learning cards
        </button>
      </div>
    );
  }

  const masteredCount = cards.filter((c) => c.mastered).length;

  return (
    <div className="space-y-6">
      <div className="ll-card rounded-2xl p-6">
        <ReviewBadgeBar
          reviewed={reviewed}
          onToggle={onToggleReviewed}
          contextLabel={`${cards.length} concept cards · ${masteredCount} mastered`}
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-[var(--text-secondary)]">
            Each card focuses on a single concept to reduce reading fatigue and cognitive overload.
          </p>
          <button
            type="button"
            onClick={onGenerate}
            className="ll-btn-secondary"
          >
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
            <span>Regenerate cards</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {cards.map((card, idx) => {
          const revealed = Boolean(revealedIds[card.id]);
          return (
            <article
              key={card.id}
              className="ll-card p-6 space-y-4 flex flex-col justify-between"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="text-lg font-semibold text-[var(--text-primary)]">
                    {idx + 1}. {card.conceptTitle}
                  </h2>
                  <span className="text-xs font-medium text-[var(--text-secondary)] tabular-nums shrink-0 pt-1">
                    p. {card.sourcePage}
                  </span>
                </div>

                <p className="ll-reading-surface text-[var(--text-primary)]">
                  <RichMathText text={card.simpleExplanation} />
                </p>

                <div className="p-3.5 rounded-xl bg-[var(--bg-callout)] border border-[var(--accent-teal)]/25 text-sm">
                  <p className="text-xs font-semibold uppercase text-[var(--accent-teal-text)] mb-1">
                    Practical Example
                  </p>
                  <p className="ll-reading-surface">
                    <RichMathText text={card.practicalExample} />
                  </p>
                </div>

                {card.keyTerms.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {card.keyTerms.map((t, i) => (
                      <span
                        key={i}
                        className="px-2.5 py-1 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-xs font-medium"
                      >
                        {t}
                      </span>
                    ))}
                  </div>
                )}

                <div className="p-3.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] space-y-2 text-sm">
                  <p className="font-semibold">Quick Check: {card.checkQuestion}</p>
                  {revealed ? (
                    <p className="text-[var(--success-text)] font-medium">{card.checkAnswer}</p>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        setRevealedIds((prev) => ({ ...prev, [card.id]: true }))
                      }
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent-teal-text)] underline cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Reveal answer</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[var(--border-subtle)]">
                <button
                  type="button"
                  onClick={() =>
                    speakBrowserUtterance({
                      text: `${card.conceptTitle}. ${card.simpleExplanation}. Example: ${card.practicalExample}`,
                      lang: 'en-IN',
                      allowCrossLocaleFallback: true,
                    })
                  }
                  className="ll-btn-secondary !text-sm !px-3.5"
                >
                  <Volume2 className="w-4 h-4 text-[var(--accent-teal)]" aria-hidden="true" />
                  <span>Listen</span>
                </button>

                <button
                  type="button"
                  aria-pressed={Boolean(card.mastered)}
                  onClick={() => onToggleMastered(card.id)}
                  className={`ll-btn-secondary !text-sm !px-3.5 ${
                    card.mastered
                      ? '!bg-[var(--success-bg)] !border-[var(--success-border)] !text-[var(--success-text)]'
                      : ''
                  }`}
                >
                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                  <span>{card.mastered ? 'Mastered' : 'Mark mastered'}</span>
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
