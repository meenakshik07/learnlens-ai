import {
  AlertCircle,
  ArrowRight,
  Check,
  Clock,
  Download,
  Loader2,
  Play,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AdvancedQuizItem,
  PilotQuizQuestion,
  PilotSessionRecord,
  QuizDifficulty,
  TargetLanguage,
  UploadedDocument,
} from '../types';
import { toFriendlyAiError } from '../utils/errorMessage';
import {
  idbClearPilotSessions,
  idbGetAllPilotSessions,
  idbPutPilotSession,
} from '../utils/indexedDb';
import { downloadPilotSessionsCsv } from '../utils/pilotCsv';
import { RichMathText } from './RichMathText';

interface PilotModeModalProps {
  open: boolean;
  document: UploadedDocument | null;
  targetLanguage: TargetLanguage;
  onClose: () => void;
}

type PilotStep = 'setup' | 'pre_quiz' | 'study_ready' | 'post_quiz' | 'summary';

function formatSeconds(sec: number): string {
  const safe = Math.max(0, Math.round(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

function toPilotQuestions(items: AdvancedQuizItem[]): PilotQuizQuestion[] {
  return items
    .map((item, idx) => {
      const options =
        Array.isArray(item.options) && item.options.length >= 2
          ? item.options.slice(0, 4)
          : [];
      if (options.length < 2) return null;
      return {
        id: `pilot-q-${idx + 1}-${Date.now()}`,
        question: item.question,
        options,
        correctAnswer: item.correctAnswer,
        explanation: item.explanation,
        sourcePage: item.sourcePage,
        topicTag: item.topicTag,
      };
    })
    .filter((q): q is PilotQuizQuestion => q !== null)
    .slice(0, 5);
}

function scoreQuiz(questions: PilotQuizQuestion[], answers: Record<string, string>): number {
  let correct = 0;
  for (const q of questions) {
    const picked = (answers[q.id] || '').trim().toLowerCase();
    const expected = q.correctAnswer.trim().toLowerCase();
    if (picked && picked === expected) {
      correct += 1;
    }
  }
  return correct;
}

const CONFUSION_LABELS = [
  '1 · Very clear',
  '2 · Mostly clear',
  '3 · Somewhat confusing',
  '4 · Confusing',
  '5 · Very confusing',
];

export function PilotModeModal({
  open,
  document,
  targetLanguage,
  onClose,
}: PilotModeModalProps) {
  const [step, setStep] = useState<PilotStep>('setup');
  const [sessions, setSessions] = useState<PilotSessionRecord[]>([]);
  const [participantCode, setParticipantCode] = useState('');
  const [difficulty, setDifficulty] = useState<QuizDifficulty>('intermediate');
  const [activeSession, setActiveSession] = useState<PilotSessionRecord | null>(null);
  const [quizQuestions, setQuizQuestions] = useState<PilotQuizQuestion[]>([]);
  const [quizAnswers, setQuizAnswers] = useState<Record<string, string>>({});
  const [confusionRating, setConfusionRating] = useState<number>(3);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const timerRef = useRef<number | null>(null);
  const startedAtMsRef = useRef<number>(0);
  const headingRef = useRef<HTMLHeadingElement | null>(null);

  const loadLocalSessions = useCallback(async () => {
    const rows = await idbGetAllPilotSessions();
    setSessions(rows);
    return rows;
  }, []);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setConfirmClear(false);
    headingRef.current?.focus();
    void loadLocalSessions().then((rows) => {
      if (document) {
        const pending = rows.find(
          (r) => r.documentId === document.id && r.status === 'pre_completed'
        );
        if (pending) {
          setActiveSession(pending);
          setParticipantCode(pending.participantCode);
          setDifficulty(pending.difficulty);
        }
      }
    });
  }, [open, document, loadLocalSessions]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (step === 'pre_quiz' || step === 'post_quiz') {
      startedAtMsRef.current = Date.now();
      setElapsedSec(0);
      timerRef.current = window.setInterval(() => {
        setElapsedSec(Math.floor((Date.now() - startedAtMsRef.current) / 1000));
      }, 1000);
      return () => {
        if (timerRef.current !== null) {
          window.clearInterval(timerRef.current);
          timerRef.current = null;
        }
      };
    }
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    return undefined;
  }, [step]);

  if (!open) return null;

  const generateFiveQuestions = async (
    targetDifficulty: QuizDifficulty,
    excludeQuestions: string[] = []
  ): Promise<PilotQuizQuestion[]> => {
    if (!document) throw new Error('Please upload a document first.');
    // Stateless question generation ONLY — zero participant code, scores, or ratings sent
    const res = await fetch('/api/learning/quiz-advanced', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        documentId: document.id,
        title: document.title,
        pages: document.pages.slice(0, 12),
        totalPages: document.pageCount,
        format: 'mcq',
        difficulty: targetDifficulty,
        targetLanguage,
        excludeQuestions,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      items?: AdvancedQuizItem[];
      error?: { message?: string };
    };
    if (!res.ok || !Array.isArray(data.items) || data.items.length === 0) {
      throw new Error(data.error?.message || 'Could not generate quiz questions.');
    }
    const normalized = toPilotQuestions(data.items);
    if (normalized.length === 0) {
      throw new Error('Could not build 5 multiple-choice questions from this chapter.');
    }
    return normalized;
  };

  const handleStartPreQuiz = async () => {
    setLoading(true);
    setError(null);
    try {
      const questions = await generateFiveQuestions(difficulty);
      setQuizQuestions(questions);
      setQuizAnswers({});
      setConfusionRating(3);
      setStep('pre_quiz');
    } catch (err) {
      setError(toFriendlyAiError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleSubmitPreQuiz = async () => {
    if (!document) return;
    const elapsed = Math.max(1, Math.round((Date.now() - startedAtMsRef.current) / 1000));
    const preScore = scoreQuiz(quizQuestions, quizAnswers);
    const session: PilotSessionRecord = {
      id: `pilot-${Date.now()}`,
      documentId: document.id,
      chapterTitle: document.title,
      participantCode: participantCode.trim().slice(0, 24),
      difficulty,
      language: targetLanguage,
      status: 'pre_completed',
      preQuestions: quizQuestions,
      preScore,
      preTotal: quizQuestions.length,
      preTimeSec: elapsed,
      preConfusion: confusionRating,
      startedAt: new Date().toISOString(),
    };
    await idbPutPilotSession(session);
    setActiveSession(session);
    await loadLocalSessions();
    setStep('study_ready');
  };

  const handleStartPostQuiz = async (sessionOverride?: PilotSessionRecord) => {
    const targetSession = sessionOverride || activeSession;
    if (!targetSession) return;
    setLoading(true);
    setError(null);
    try {
      const questions = await generateFiveQuestions(
        targetSession.difficulty,
        targetSession.preQuestions.map((q) => q.question)
      );
      setActiveSession(targetSession);
      setQuizQuestions(questions);
      setQuizAnswers({});
      setConfusionRating(3);
      setStep('post_quiz');
    } catch (err) {
      setError(toFriendlyAiError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleSubmitPostQuiz = async () => {
    if (!activeSession) return;
    const elapsed = Math.max(1, Math.round((Date.now() - startedAtMsRef.current) / 1000));
    const postScore = scoreQuiz(quizQuestions, quizAnswers);
    const completed: PilotSessionRecord = {
      ...activeSession,
      status: 'completed',
      postScore,
      postTotal: quizQuestions.length,
      postTimeSec: elapsed,
      postConfusion: confusionRating,
      completedAt: new Date().toISOString(),
    };
    await idbPutPilotSession(completed);
    setActiveSession(completed);
    await loadLocalSessions();
    setStep('summary');
  };

  const handleClearAllLocal = async () => {
    await idbClearPilotSessions();
    setSessions([]);
    setActiveSession(null);
    setConfirmClear(false);
    setStep('setup');
  };

  const allAnswered =
    quizQuestions.length > 0 &&
    quizQuestions.every((q) => Boolean(quizAnswers[q.id]));
  const completedSessions = sessions.filter((s) => s.status === 'completed');
  const pendingForDoc = document
    ? sessions.find((s) => s.documentId === document.id && s.status === 'pre_completed')
    : undefined;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#14213d]/45"
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="pilot-mode-title"
        className="w-full max-w-2xl ll-card p-6 sm:p-7 space-y-5 max-h-[92vh] overflow-y-auto text-left"
      >
        <div className="flex items-start justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
          <div className="space-y-1">
            <p className="text-xs font-semibold text-[var(--accent-teal-text)] flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Private browser-only Pilot mode</span>
            </p>
            <h2
              id="pilot-mode-title"
              ref={headingRef}
              tabIndex={-1}
              className="text-xl font-semibold text-[var(--text-primary)] outline-none"
            >
              {step === 'setup' && 'Before & after learning check'}
              {step === 'pre_quiz' && 'Pre-session quiz (5 questions)'}
              {step === 'study_ready' && 'Pre-quiz saved — ready to study'}
              {step === 'post_quiz' && 'Post-session quiz (5 new questions)'}
              {step === 'summary' && 'Before & after summary'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Pilot mode"
            title="Close Pilot mode"
            className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-[var(--radius-control)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-[var(--danger-bg)] border border-[var(--danger-border)] text-sm text-[var(--danger-text)] flex items-center gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {/* STEP 1: SETUP */}
        {step === 'setup' && (
          <div className="space-y-5">
            <p className="text-sm text-[var(--text-secondary)]">
              Compare learning before and after studying this chapter. All scores, timing, and confusion ratings stay <strong>only in your browser (IndexedDB)</strong> — nothing is sent to the server, and no personal data is collected.
            </p>

            {!document ? (
              <div className="p-4 rounded-xl bg-[var(--warning-bg)] border border-[var(--warning-border)] text-sm text-[var(--warning-text)]">
                Upload or open a chapter first to start a Pilot session.
              </div>
            ) : (
              <>
                {pendingForDoc && (
                  <div className="p-4 rounded-xl bg-[var(--bg-callout)] border border-[var(--accent-teal)]/35 space-y-3">
                    <div className="text-sm text-[var(--text-primary)]">
                      <p className="font-semibold">
                        Unfinished session for &ldquo;{document.title}&rdquo;
                      </p>
                      <p className="text-xs text-[var(--text-secondary)] mt-0.5 tabular-nums">
                        Pre-quiz: {pendingForDoc.preScore}/{pendingForDoc.preTotal} in{' '}
                        {formatSeconds(pendingForDoc.preTimeSec)} · Difficulty: {pendingForDoc.difficulty}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => {
                        void handleStartPostQuiz(pendingForDoc);
                      }}
                      className="ll-btn-primary text-sm"
                    >
                      {loading ? (
                        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Play className="w-4 h-4" aria-hidden="true" />
                      )}
                      <span>Take post-session quiz (5 new questions)</span>
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="pilot-participant-code"
                      className="text-sm font-medium text-[var(--text-primary)] block"
                    >
                      Participant code (optional)
                    </label>
                    <input
                      id="pilot-participant-code"
                      type="text"
                      maxLength={24}
                      value={participantCode}
                      onChange={(e) => setParticipantCode(e.target.value)}
                      placeholder="e.g. P01 (leave blank for anonymous)"
                      className="w-full min-h-[44px] px-3.5 rounded-[var(--radius-control)] border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm text-[var(--text-primary)]"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="pilot-difficulty"
                      className="text-sm font-medium text-[var(--text-primary)] block"
                    >
                      Matched quiz difficulty
                    </label>
                    <select
                      id="pilot-difficulty"
                      value={difficulty}
                      onChange={(e) => setDifficulty(e.target.value as QuizDifficulty)}
                      className="w-full min-h-[44px] px-3 rounded-[var(--radius-control)] border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm text-[var(--text-primary)]"
                    >
                      <option value="beginner">Beginner</option>
                      <option value="intermediate">Intermediate</option>
                      <option value="advanced">Advanced</option>
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => void handleStartPreQuiz()}
                    className="ll-btn-primary"
                  >
                    {loading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                        <span>Preparing 5 questions...</span>
                      </>
                    ) : (
                      <>
                        <span>Start pre-session quiz</span>
                        <ArrowRight className="w-4 h-4" aria-hidden="true" />
                      </>
                    )}
                  </button>
                </div>
              </>
            )}

            {/* Local saved results + CSV export */}
            <div className="pt-4 border-t border-[var(--border-subtle)] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold text-[var(--text-primary)] tabular-nums">
                  Local sessions saved: {sessions.length} ({completedSessions.length} complete)
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={sessions.length === 0}
                    onClick={() => downloadPilotSessionsCsv(sessions)}
                    className="ll-btn-secondary text-sm disabled:opacity-50"
                  >
                    <Download className="w-4 h-4" aria-hidden="true" />
                    <span>Export CSV</span>
                  </button>
                  {sessions.length > 0 && !confirmClear && (
                    <button
                      type="button"
                      onClick={() => setConfirmClear(true)}
                      className="ll-btn-text text-sm text-[var(--danger-text)]"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                      <span>Clear</span>
                    </button>
                  )}
                  {confirmClear && (
                    <button
                      type="button"
                      onClick={() => void handleClearAllLocal()}
                      className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-lg bg-[var(--danger-solid)] text-white text-xs font-semibold cursor-pointer"
                    >
                      <span>Confirm clear all</span>
                    </button>
                  )}
                </div>
              </div>

              {completedSessions.length > 0 && (
                <ul className="space-y-2 max-h-40 overflow-y-auto">
                  {completedSessions.slice(0, 5).map((s) => (
                    <li
                      key={s.id}
                      className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-[var(--bg-subtle)] text-xs"
                    >
                      <span className="font-medium text-[var(--text-primary)]">
                        {s.participantCode || 'Anonymous'} · {s.chapterTitle.slice(0, 32)}
                      </span>
                      <div className="flex items-center gap-3 tabular-nums">
                        <span className="font-semibold text-[var(--accent-teal-text)]">
                          {s.preScore}/{s.preTotal} → {s.postScore}/{s.postTotal}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setActiveSession(s);
                            setStep('summary');
                          }}
                          className="underline font-semibold text-[var(--text-primary)] cursor-pointer"
                        >
                          View summary
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}

        {/* STEP 2 & 4: PRE / POST QUIZ */}
        {(step === 'pre_quiz' || step === 'post_quiz') && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-[var(--text-secondary)]">
              <span>
                {step === 'pre_quiz' ? 'Before studying' : 'After studying'} · Matched difficulty:{' '}
                {activeSession && step === 'post_quiz' ? activeSession.difficulty : difficulty}
              </span>
              <span className="inline-flex items-center gap-1 tabular-nums text-[var(--text-primary)]">
                <Clock className="w-3.5 h-3.5 text-[var(--accent-teal)]" aria-hidden="true" />
                {formatSeconds(elapsedSec)}
              </span>
            </div>

            <div className="space-y-4">
              {quizQuestions.map((q, qIdx) => (
                <fieldset
                  key={q.id}
                  className="p-4 rounded-xl bg-[var(--bg-subtle)]/70 border border-[var(--border-subtle)] space-y-2.5"
                >
                  <legend className="text-sm font-semibold text-[var(--text-primary)] leading-snug">
                    {qIdx + 1}. <RichMathText text={q.question} />{' '}
                    <span className="text-xs font-medium text-[var(--accent-teal-text)] tabular-nums">
                      (p. {q.sourcePage})
                    </span>
                  </legend>
                  <div className="space-y-1.5">
                    {q.options.map((opt, optIdx) => {
                      const picked = quizAnswers[q.id] === opt;
                      return (
                        <button
                          key={optIdx}
                          type="button"
                          aria-pressed={picked}
                          onClick={() =>
                            setQuizAnswers((prev) => ({ ...prev, [q.id]: opt }))
                          }
                          className={`w-full min-h-[44px] px-3.5 py-2 rounded-lg border text-left text-sm flex items-center gap-2.5 cursor-pointer transition-colors ${
                            picked
                              ? 'bg-[var(--bg-callout)] border-2 border-[var(--accent-teal)] font-medium text-[var(--text-primary)]'
                              : 'bg-[var(--bg-surface)] border-[var(--border-strong)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
                          }`}
                        >
                          <span className="w-6 h-6 rounded-md bg-[var(--bg-subtle)] text-xs font-bold flex items-center justify-center tabular-nums shrink-0">
                            {optIdx + 1}
                          </span>
                          <span className="flex-1">
                            <RichMathText text={opt} />
                          </span>
                          {picked && (
                            <Check className="w-4 h-4 text-[var(--accent-teal-text)] shrink-0" aria-hidden="true" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
              ))}
            </div>

            {/* 1-5 Confusion Rating */}
            <fieldset className="p-4 rounded-xl bg-[var(--bg-callout)] border border-[var(--accent-teal)]/25 space-y-2.5">
              <legend className="text-sm font-semibold text-[var(--text-primary)]">
                How confusing was this? (1 = very clear, 5 = very confusing)
              </legend>
              <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
                {[1, 2, 3, 4, 5].map((rating) => {
                  const active = confusionRating === rating;
                  return (
                    <button
                      key={rating}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setConfusionRating(rating)}
                      className={`min-h-[44px] px-2.5 py-2 rounded-lg border text-xs font-semibold cursor-pointer ${
                        active
                          ? 'bg-[var(--accent-teal)] border-[var(--accent-teal)] text-white'
                          : 'bg-[var(--bg-surface)] border-[var(--border-strong)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
                      }`}
                    >
                      {CONFUSION_LABELS[rating - 1]}
                    </button>
                  );
                })}
              </div>
            </fieldset>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--border-subtle)]">
              <button
                type="button"
                onClick={() => setStep('setup')}
                className="ll-btn-secondary"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!allAnswered}
                onClick={() =>
                  void (step === 'pre_quiz' ? handleSubmitPreQuiz() : handleSubmitPostQuiz())
                }
                className="ll-btn-primary disabled:opacity-50"
              >
                <span>
                  {step === 'pre_quiz' ? 'Save pre-quiz & continue' : 'Finish & view summary'}
                </span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        {/* STEP 3: STUDY READY */}
        {step === 'study_ready' && activeSession && (
          <div className="space-y-5">
            <div className="p-5 rounded-xl bg-[var(--bg-callout)] border border-[var(--accent-teal)]/30 space-y-2">
              <p className="text-base font-semibold text-[var(--text-primary)] tabular-nums">
                Pre-session score saved: {activeSession.preScore} / {activeSession.preTotal} ({formatSeconds(activeSession.preTimeSec)})
              </p>
              <p className="text-sm text-[var(--text-secondary)]">
                Confusion rating: {activeSession.preConfusion} / 5. Close this dialog to study the chapter with notes, audio, mind map, or AI Tutor, then reopen Pilot mode to take your different 5-question post-quiz.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onClose}
                className="ll-btn-secondary"
              >
                Close &amp; study chapter
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => void handleStartPostQuiz()}
                className="ll-btn-primary"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    <span>Preparing 5 new questions...</span>
                  </>
                ) : (
                  <>
                    <span>Start post-session quiz</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        {/* STEP 5: SCREENSHOT-READY BEFORE & AFTER SUMMARY */}
        {step === 'summary' && activeSession && activeSession.status === 'completed' && (() => {
          const scoreDelta = (activeSession.postScore ?? 0) - activeSession.preScore;
          const confusionDelta =
            (activeSession.postConfusion ?? activeSession.preConfusion) - activeSession.preConfusion;
          const deltaLabel = scoreDelta > 0 ? `+${scoreDelta}` : String(scoreDelta);
          const confusionLabel =
            confusionDelta < 0
              ? `${confusionDelta} (less confusing)`
              : confusionDelta > 0
                ? `+${confusionDelta} (more confusing)`
                : 'No change';

          return (
            <div className="space-y-5">
              {/* Clean bordered card designed for clean screenshots */}
              <div className="rounded-2xl border-2 border-[var(--border-strong)] bg-[var(--bg-surface)] p-6 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
                  <div>
                    <p className="text-xs font-semibold text-[var(--accent-teal-text)]">
                      LearnLens · Pilot study summary
                    </p>
                    <h3 className="text-lg font-semibold text-[var(--text-primary)] mt-0.5">
                      {activeSession.chapterTitle}
                    </h3>
                    <p className="text-xs text-[var(--text-secondary)] mt-0.5 tabular-nums">
                      Participant: {activeSession.participantCode || 'Anonymous'} · Difficulty: {activeSession.difficulty} ·{' '}
                      {new Date(activeSession.completedAt || activeSession.startedAt).toLocaleDateString()}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="p-4 rounded-xl bg-[var(--bg-subtle)] space-y-1">
                    <p className="text-xs font-semibold text-[var(--text-secondary)]">Score (out of 5)</p>
                    <p className="text-2xl font-bold text-[var(--text-primary)] tabular-nums">
                      {activeSession.preScore} → {activeSession.postScore}
                    </p>
                    <p className="text-xs font-semibold text-[var(--accent-teal-text)] tabular-nums">
                      Change: {deltaLabel}
                    </p>
                  </div>

                  <div className="p-4 rounded-xl bg-[var(--bg-subtle)] space-y-1">
                    <p className="text-xs font-semibold text-[var(--text-secondary)]">Time taken</p>
                    <p className="text-2xl font-bold text-[var(--text-primary)] tabular-nums">
                      {formatSeconds(activeSession.preTimeSec)} → {formatSeconds(activeSession.postTimeSec ?? 0)}
                    </p>
                    <p className="text-xs text-[var(--text-secondary)]">Pre vs post quiz</p>
                  </div>

                  <div className="p-4 rounded-xl bg-[var(--bg-subtle)] space-y-1">
                    <p className="text-xs font-semibold text-[var(--text-secondary)]">Confusion (1–5)</p>
                    <p className="text-2xl font-bold text-[var(--text-primary)] tabular-nums">
                      {activeSession.preConfusion} → {activeSession.postConfusion}
                    </p>
                    <p className="text-xs font-semibold text-[var(--accent-teal-text)]">
                      {confusionLabel}
                    </p>
                  </div>
                </div>

                <p className="text-xs text-[var(--text-secondary)]">
                  Saved privately in this browser (IndexedDB). No results were sent to any server.
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => downloadPilotSessionsCsv(sessions)}
                    className="ll-btn-secondary"
                  >
                    <Download className="w-4 h-4" aria-hidden="true" />
                    <span>Export CSV</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveSession(null);
                      setStep('setup');
                    }}
                    className="ll-btn-text"
                  >
                    New session
                  </button>
                </div>
                <button type="button" onClick={onClose} className="ll-btn-primary">
                  Done
                </button>
              </div>
            </div>
          );
        })()}
      </div>
    </div>
  );
}
