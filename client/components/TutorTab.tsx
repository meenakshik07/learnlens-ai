import {
  AlertCircle,
  ArrowRight,
  BookOpenCheck,
  Loader2,
  MessageSquare,
  RefreshCw,
  Send,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { useState } from 'react';
import type {
  EmbeddedChunkRecord,
  TargetLanguage,
  TutorMessage,
  UploadedDocument,
} from '../types';
import { toFriendlyAiError } from '../utils/errorMessage';
import { getClientLanguageMeta } from '../utils/languages';
import { speakBrowserUtterance } from '../utils/voice';
import { ReviewBadgeBar } from './ReviewBadgeBar';
import { RichMathText } from './RichMathText';
import { VoiceMicButton } from './VoiceMicButton';

interface TutorTabProps {
  document: UploadedDocument;
  targetLanguage: TargetLanguage;
  speechLanguage?: string;
  loadedPageRange?: { start: number; end: number };
  embeddings?: EmbeddedChunkRecord[];
  history: TutorMessage[];
  reviewed: boolean;
  onToggleReviewed: () => void;
  onSaveEmbeddings: (embeddings: EmbeddedChunkRecord[]) => void;
  onAppendMessages: (messages: TutorMessage[]) => void;
  onClearHistory: () => void;
  onLoadMorePages?: () => void;
}

const STARTER_PROMPTS = [
  'Summarize the main concept from these pages',
  'Explain simply with one short everyday example',
  'Explain the key formula step by step',
  'List the key definitions with page numbers',
];

function clampFor30SecSpeech(text: string, maxWords = 68): string {
  const words = text.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  if (words.length <= maxWords) return words.join(' ');
  const clipped = words.slice(0, maxWords).join(' ').replace(/[,;:\s]+$/, '');
  return /[.!?।]$/.test(clipped) ? clipped : `${clipped}.`;
}

export function TutorTab({
  document,
  targetLanguage,
  speechLanguage,
  loadedPageRange,
  embeddings,
  history,
  reviewed,
  onToggleReviewed,
  onSaveEmbeddings,
  onAppendMessages,
  onClearHistory,
  onLoadMorePages,
}: TutorTabProps) {
  const [question, setQuestion] = useState('');
  const [stepByStepMode, setStepByStepMode] = useState(true);
  const [loading, setLoading] = useState(false);
  const [indexing, setIndexing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastFailedQuestion, setLastFailedQuestion] = useState<string | null>(null);

  const langMeta = getClientLanguageMeta(targetLanguage);
  const scopeStart = Math.max(1, loadedPageRange?.start ?? 1);
  const scopeEnd = Math.max(
    scopeStart,
    Math.min(document.pageCount, loadedPageRange?.end ?? document.pageCount)
  );
  const hasMorePagesToLoad = scopeEnd < document.pageCount;
  const nextStart = Math.min(document.pageCount, scopeEnd + 1);
  const nextEnd = Math.min(document.pageCount, nextStart + 5);

  const ensureEmbeddings = async (): Promise<EmbeddedChunkRecord[] | undefined> => {
    if (embeddings && embeddings.length > 0) return embeddings;
    setIndexing(true);
    try {
      const res = await fetch('/api/learning/embed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          documentId: document.id,
          title: document.title,
          pages: document.pages,
          totalPages: document.pageCount,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        embeddings?: EmbeddedChunkRecord[];
      };
      if (res.ok && Array.isArray(data.embeddings) && data.embeddings.length > 0) {
        onSaveEmbeddings(data.embeddings);
        return data.embeddings;
      }
    } catch {
      // Server tutor falls back seamlessly to lexical passage retrieval if embeddings are unavailable
    } finally {
      setIndexing(false);
    }
    return undefined;
  };

  const askTutor = async (promptText: string) => {
    const clean = promptText.trim();
    if (!clean || loading) return;
    setError(null);
    setLastFailedQuestion(null);
    setLoading(true);
    setQuestion('');

    const userMsg: TutorMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      text: clean,
      createdAt: new Date().toISOString(),
    };

    try {
      const activeEmbeddings = await ensureEmbeddings();
      const res = await fetch('/api/learning/tutor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          documentId: document.id,
          title: document.title,
          pages: document.pages,
          totalPages: document.pageCount,
          loadedPageRange: { start: scopeStart, end: scopeEnd },
          question: clean,
          embeddings: activeEmbeddings,
          targetLanguage,
          stepByStepMode,
          history: history.slice(-8).map((m) => ({ role: m.role, text: m.text })),
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        reply?: TutorMessage;
        error?: { message?: string };
      };
      if (!res.ok || !data.reply) {
        throw new Error(data.error?.message || 'AI Tutor could not answer right now.');
      }

      onAppendMessages([userMsg, data.reply]);
    } catch (err) {
      setLastFailedQuestion(clean);
      setError(toFriendlyAiError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="ll-card rounded-2xl p-6 space-y-4">
        <ReviewBadgeBar
          reviewed={reviewed}
          onToggle={onToggleReviewed}
          contextLabel={`Document-only tutor · Based on pages ${scopeStart} to ${scopeEnd} · ${langMeta.nativeName}`}
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold text-[var(--text-primary)] flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-[var(--accent-teal)]" aria-hidden="true" />
              <span>Contextual AI Tutor</span>
            </h2>
            <p className="text-sm text-[var(--text-secondary)]">
              Answers strictly from loaded pages ({scopeStart} to {scopeEnd} of {document.pageCount}) with page citations. Never uses general knowledge.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-[var(--text-primary)] cursor-pointer">
              <input
                type="checkbox"
                checked={stepByStepMode}
                onChange={(e) => setStepByStepMode(e.target.checked)}
                className="w-4 h-4 accent-[var(--accent-teal)]"
              />
              <span>Step-by-step teaching</span>
            </label>

            {hasMorePagesToLoad && onLoadMorePages && (
              <button
                type="button"
                onClick={onLoadMorePages}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-lg border border-[var(--accent-teal)] text-[var(--accent-teal-text)] bg-[var(--bg-callout)] hover:opacity-90 cursor-pointer"
              >
                <span>Load pp. {nextStart}–{nextEnd}</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}

            {history.length > 0 && (
              <button
                type="button"
                onClick={onClearHistory}
                className="min-h-[38px] px-3 py-1.5 text-xs font-medium rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] cursor-pointer"
              >
                Clear chat
              </button>
            )}
          </div>
        </div>

        {/* Starter Question Chips */}
        <div className="flex flex-wrap gap-2">
          {STARTER_PROMPTS.map((p) => (
            <button
              key={p}
              type="button"
              disabled={loading}
              onClick={() => void askTutor(p)}
              className="px-3 py-1.5 text-xs font-medium rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] hover:border-[var(--accent-teal)] hover:bg-[var(--bg-callout)] text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              {p}
            </button>
          ))}
        </div>
      </div>

      {/* Conversation History */}
      <div className="space-y-4" aria-live="polite">
        {history.length === 0 ? (
          <div className="ll-card rounded-2xl p-8 text-center space-y-2">
            <MessageSquare className="w-7 h-7 text-[var(--accent-teal)] mx-auto" aria-hidden="true" />
            <p className="font-medium text-[var(--text-primary)]">
              Ask any question about &ldquo;{document.title}&rdquo;
            </p>
            <p className="text-sm text-[var(--text-secondary)] max-w-lg mx-auto">
              Type below, tap the mic, or press T from anywhere to ask by voice. Answers stay grounded in pages {scopeStart} to {scopeEnd} with exact page citations.
            </p>
          </div>
        ) : (
          history.map((msg) =>
            msg.role === 'user' ? (
              <div key={msg.id} className="flex justify-end">
                <div className="max-w-2xl rounded-2xl rounded-tr-sm px-5 py-3.5 bg-[var(--accent-teal)] text-white text-sm sm:text-base shadow-xs">
                  {msg.text}
                </div>
              </div>
            ) : (
              <article
                key={msg.id}
                className="ll-card rounded-2xl p-6 space-y-4 border-l-4 border-l-[var(--accent-teal)]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--accent-teal-text)] flex items-center gap-1.5">
                    <BookOpenCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>
                      {msg.groundedInSource === false
                        ? 'Not found in loaded pages'
                        : `Based on pages ${msg.scopeStart ?? scopeStart} to ${msg.scopeEnd ?? scopeEnd}`}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      speakBrowserUtterance({
                        text: clampFor30SecSpeech(
                          [
                            msg.answerFromSource || msg.text,
                            msg.everydayExample ? `Example: ${msg.everydayExample}` : '',
                          ]
                            .filter(Boolean)
                            .join(' ')
                        ),
                        lang: targetLanguage,
                        allowCrossLocaleFallback: true,
                      })
                    }
                    className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs font-semibold cursor-pointer"
                  >
                    <Volume2 className="w-3.5 h-3.5 text-[var(--accent-teal)]" aria-hidden="true" />
                    <span>Listen</span>
                  </button>
                </div>

                <p className="ll-reading-surface text-[var(--text-primary)]">
                  <RichMathText text={msg.answerFromSource || msg.text} />
                </p>

                {msg.groundedInSource === false &&
                  (msg.hasMorePages || hasMorePagesToLoad) &&
                  onLoadMorePages && (
                    <div>
                      <button
                        type="button"
                        onClick={onLoadMorePages}
                        className="ll-btn-primary text-sm"
                      >
                        <span>Load more pages (pp. {nextStart}–{nextEnd})</span>
                        <ArrowRight className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  )}

                {msg.everydayExample && (
                  <div className="p-3.5 rounded-xl bg-[var(--bg-callout)] border border-[var(--accent-teal)]/25 text-sm space-y-1">
                    <p className="text-xs font-semibold text-[var(--accent-teal-text)]">
                      Everyday example
                    </p>
                    <p className="ll-reading-surface">
                      <RichMathText text={msg.everydayExample} />
                    </p>
                  </div>
                )}

                {msg.sourceCitations && msg.sourceCitations.length > 0 && (
                  <div className="space-y-1.5 bg-[var(--bg-subtle)] p-3.5 rounded-xl border border-[var(--border-subtle)] text-xs">
                    <p className="font-semibold text-[var(--text-secondary)]">
                      Cited passages
                    </p>
                    {msg.sourceCitations.map((c, idx) => (
                      <p key={idx} className="text-[var(--text-primary)]">
                        <span className="font-semibold tabular-nums text-[var(--accent-teal-text)]">
                          (p. {c.page})
                        </span>{' '}
                        &ldquo;{c.quote}&rdquo;
                      </p>
                    ))}
                  </div>
                )}

                {msg.stepByStep && msg.stepByStep.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-xs font-semibold text-[var(--text-secondary)]">
                      Step-by-step explanation
                    </p>
                    <ol className="list-decimal pl-5 space-y-1 text-sm ll-reading-surface">
                      {msg.stepByStep.map((s, i) => (
                        <li key={i}>
                          <RichMathText text={s} />
                        </li>
                      ))}
                    </ol>
                  </div>
                )}

                {msg.prerequisiteRefresher && (
                  <div className="p-3 rounded-xl bg-[var(--warning-bg)] border border-[var(--warning-border)] text-xs sm:text-sm text-[var(--warning-text)]">
                    <strong>Refresher:</strong> {msg.prerequisiteRefresher}
                  </div>
                )}

                {msg.followUpSuggestions && msg.followUpSuggestions.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {msg.followUpSuggestions.map((s, i) => (
                      <button
                        key={i}
                        type="button"
                        disabled={loading}
                        onClick={() => void askTutor(s)}
                        className="px-3 py-1 text-xs font-medium rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:border-[var(--accent-teal)] cursor-pointer"
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                )}
              </article>
            )
          )
        )}
      </div>

      {error && (
        <div role="alert" className="p-4 rounded-xl bg-[var(--danger-bg)] border border-[var(--danger-border)] text-sm text-[var(--danger-text)] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
          {lastFailedQuestion && (
            <button
              type="button"
              disabled={loading}
              onClick={() => void askTutor(lastFailedQuestion)}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-4 py-1.5 rounded-lg bg-[var(--accent-teal)] text-white text-xs font-semibold cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Try again</span>
            </button>
          )}
        </div>
      )}

      {/* Ask Form */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void askTutor(question);
        }}
        className="ll-card rounded-2xl p-4 flex flex-wrap items-center gap-2.5"
      >
        <label htmlFor="tutor-question-input" className="sr-only">
          Ask your AI tutor a question
        </label>
        <input
          id="tutor-question-input"
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          disabled={loading}
          placeholder={`Ask about pages ${scopeStart} to ${scopeEnd} (${langMeta.name} or English)...`}
          className="flex-1 min-w-[220px] min-h-[46px] px-4 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm text-[var(--text-primary)]"
        />
        <VoiceMicButton
          label="Speak question"
          lang={speechLanguage || targetLanguage}
          onTranscript={(t) => setQuestion(t)}
        />
        <button
          type="submit"
          disabled={loading || !question.trim()}
          className="inline-flex items-center gap-2 min-h-[46px] px-5 rounded-xl bg-[var(--accent-teal)] text-white text-sm font-semibold hover:bg-[var(--accent-teal-hover)] disabled:opacity-55 cursor-pointer"
        >
          {loading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              <span>{indexing ? 'Indexing...' : 'Thinking...'}</span>
            </>
          ) : (
            <>
              <Send className="w-4 h-4" aria-hidden="true" />
              <span>Ask Tutor</span>
            </>
          )}
        </button>
      </form>
    </div>
  );
}
