import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Loader2,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Volume2,
  XCircle,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type {
  AdaptiveRemediationResult,
  AdvancedQuizFormat,
  AdvancedQuizItem,
  QuizAttemptRecord,
  QuizDifficulty,
  QuizResult,
  QuizSubmitResponse,
  TargetLanguage,
  UploadedDocument,
  VoiceQuizActionSignal,
} from '../types';
import { toFriendlyAiError } from '../utils/errorMessage';
import { buildAccessibleMathLabel } from '../utils/mathFormat';
import { parseQuizVoiceCommand, speakBrowserUtterance } from '../utils/voice';
import { ReviewBadgeBar } from './ReviewBadgeBar';
import { RichMathText } from './RichMathText';
import { VoiceMicButton } from './VoiceMicButton';

interface QuizTabProps {
  documentId: string;
  document?: UploadedDocument;
  quiz?: QuizResult;
  selectedAnswers: Record<string, number>;
  submission?: QuizSubmitResponse;
  loading: boolean;
  error: string | null;
  reviewed: boolean;
  languageHint?: TargetLanguage;
  voiceActionSignal?: VoiceQuizActionSignal;
  onVoiceFeedbackSpoken?: (msg: string, kind?: 'command' | 'error' | 'system') => void;
  onToggleReviewed: () => void;
  onGenerate: () => void;
  onSelectAnswer: (questionId: string, optionIndex: number) => void;
  onResetAnswers?: (nextAnswers: Record<string, number>) => void;
  onSubmitted: (submission: QuizSubmitResponse, attempt?: QuizAttemptRecord) => void;
}

export function QuizTab({
  documentId,
  document,
  quiz,
  selectedAnswers,
  submission,
  loading,
  error,
  reviewed,
  languageHint = 'en-IN',
  voiceActionSignal,
  onVoiceFeedbackSpoken,
  onToggleReviewed,
  onGenerate,
  onSelectAnswer,
  onResetAnswers,
  onSubmitted,
}: QuizTabProps) {
  const [quizMode, setQuizMode] = useState<'standard' | 'advanced'>('standard');
  const [activeQuestionIndex, setActiveQuestionIndex] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [voiceFeedback, setVoiceFeedback] = useState<string | null>(null);
  const [fallbackCommand, setFallbackCommand] = useState('');
  const lastVoiceSeqRef = useRef(0);

  // Adaptive Remediation state (and wrong-attempt tracker for 3-sentence refresher after 2 misses)
  const [wrongAttemptCounts, setWrongAttemptCounts] = useState<Record<string, number>>({});
  const [remediations, setRemediations] = useState<
    Record<string, AdaptiveRemediationResult & { threeSentenceRefresher?: string }>
  >({});
  const [remediatingId, setRemediatingId] = useState<string | null>(null);
  const [remediationError, setRemediationError] = useState<Record<string, string | null>>({});
  const [remediationChoices, setRemediationChoices] = useState<Record<string, number>>({});

  // Multi-format / Multi-difficulty advanced quiz state
  const [advFormat, setAdvFormat] = useState<AdvancedQuizFormat>('mixed');
  const [advDifficulty, setAdvDifficulty] = useState<QuizDifficulty>('intermediate');
  const [advItems, setAdvItems] = useState<AdvancedQuizItem[]>([]);
  const [advLoading, setAdvLoading] = useState(false);
  const [advError, setAdvError] = useState<string | null>(null);
  const [advAnswers, setAdvAnswers] = useState<Record<string, string>>({});
  const [advSubmitted, setAdvSubmitted] = useState(false);

  const handleSelectOption = (questionId: string, optionIndex: number) => {
    onSelectAnswer(questionId, optionIndex);
  };

  const handleSubmit = async (answersOverride?: Record<string, number>) => {
    if (!quiz || quiz.questions.length === 0) return;
    setSubmitError(null);
    setSubmitting(true);

    try {
      const response = await fetch('/api/learning/quiz/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          documentId,
          questions: quiz.questions,
          answers: answersOverride || selectedAnswers,
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as QuizSubmitResponse & {
        error?: { message?: string };
      };
      if (!response.ok || typeof payload.score !== 'number') {
        throw new Error(payload.error?.message || 'Failed to submit quiz.');
      }

      const weakTopics = payload.results
        .filter((r) => r.status === 'incorrect')
        .map((r) => {
          const qObj = quiz.questions.find((q) => q.id === r.questionId);
          return qObj ? `p.${qObj.sourcePage}: ${qObj.question.slice(0, 60)}` : `Question ${r.questionId}`;
        });

      const attempt: QuizAttemptRecord = {
        id: `att-${Date.now()}`,
        documentId,
        score: payload.score,
        total: payload.total,
        unansweredCount: payload.unansweredCount,
        format: 'standard_mcq',
        difficulty: 'standard',
        weakTopics,
        timestamp: new Date().toISOString(),
      };
      setWrongAttemptCounts((prev) => {
        const next = { ...prev };
        for (const r of payload.results) {
          if (r.status === 'incorrect') {
            next[r.questionId] = (next[r.questionId] || 0) + 1;
          }
        }
        return next;
      });
      onSubmitted(payload, attempt);
    } catch (err) {
      setSubmitError(toFriendlyAiError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleRetryIncorrectOnly = () => {
    if (!quiz || !submission || !onResetAnswers) return;
    const incorrectSet = new Set(
      submission.results.filter((r) => r.status === 'incorrect').map((r) => r.questionId)
    );
    const nextAnswers: Record<string, number> = {};
    let firstIncorrectIdx = 0;
    quiz.questions.forEach((q, idx) => {
      if (!incorrectSet.has(q.id) && selectedAnswers[q.id] !== undefined) {
        nextAnswers[q.id] = selectedAnswers[q.id];
      } else if (incorrectSet.has(q.id) && firstIncorrectIdx === 0) {
        firstIncorrectIdx = idx;
      }
    });
    onResetAnswers(nextAnswers);
    setActiveQuestionIndex(firstIncorrectIdx);
  };

  const requestRemediation = async (
    questionId: string,
    questionText: string,
    studentOpt: string,
    correctOpt: string,
    conciseRefresher = false
  ) => {
    if (!document) return;
    setRemediatingId(questionId);
    setRemediationError((prev) => ({ ...prev, [questionId]: null }));
    try {
      const res = await fetch('/api/learning/remediate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          documentId: document.id,
          title: document.title,
          pages: document.pages,
          totalPages: document.pageCount,
          missedQuestion: questionText,
          studentAnswer: studentOpt,
          correctAnswer: correctOpt,
          targetLanguage: languageHint,
          conciseRefresher,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        remediation?: AdaptiveRemediationResult & { threeSentenceRefresher?: string };
        error?: { message?: string };
      };
      if (!res.ok || !data.remediation) {
        throw new Error(data.error?.message || 'Could not load refresher.');
      }
      setRemediations((prev) => ({ ...prev, [questionId]: data.remediation! }));
      if (conciseRefresher && data.remediation.threeSentenceRefresher) {
        speakAndNotifyQuiz(data.remediation.threeSentenceRefresher, 'system');
      }
    } catch (err) {
      setRemediationError((prev) => ({ ...prev, [questionId]: toFriendlyAiError(err) }));
    } finally {
      setRemediatingId(null);
    }
  };

  const generateAdvancedQuizItems = async () => {
    if (!document) return;
    setAdvLoading(true);
    setAdvError(null);
    setAdvSubmitted(false);
    setAdvAnswers({});
    try {
      const res = await fetch('/api/learning/quiz-advanced', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          documentId: document.id,
          title: document.title,
          pages: document.pages,
          totalPages: document.pageCount,
          format: advFormat,
          difficulty: advDifficulty,
          targetLanguage: languageHint,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        items?: AdvancedQuizItem[];
        error?: { message?: string };
      };
      if (!res.ok || !Array.isArray(data.items)) {
        throw new Error(data.error?.message || 'Could not generate quiz drill.');
      }
      setAdvItems(data.items);
    } catch (err) {
      setAdvError(toFriendlyAiError(err));
    } finally {
      setAdvLoading(false);
    }
  };

  const speakAndNotifyQuiz = (msg: string, kind: 'command' | 'error' | 'system' = 'command') => {
    setVoiceFeedback(msg);
    onVoiceFeedbackSpoken?.(msg, kind);
    speakBrowserUtterance({ text: msg, lang: 'en-IN', allowCrossLocaleFallback: true });
  };

  useEffect(() => {
    if (!voiceActionSignal || voiceActionSignal.seq <= 0 || voiceActionSignal.seq === lastVoiceSeqRef.current) {
      return;
    }
    lastVoiceSeqRef.current = voiceActionSignal.seq;
    if (voiceActionSignal.issuedAt && Date.now() - voiceActionSignal.issuedAt > 3000) {
      return;
    }
    if (!quiz || quiz.questions.length === 0) return;

    const activeQuestion = quiz.questions[activeQuestionIndex] || quiz.questions[0];
    if (voiceActionSignal.action === 'select_option' && activeQuestion) {
      const idx = Math.max(0, Math.min(3, voiceActionSignal.optionIndex ?? 0));
      onSelectAnswer(activeQuestion.id, idx);
      speakAndNotifyQuiz(`Selected Option ${idx + 1} for Question ${activeQuestionIndex + 1}.`);
    } else if (voiceActionSignal.action === 'next_question') {
      const nextIdx = Math.min(quiz.questions.length - 1, activeQuestionIndex + 1);
      setActiveQuestionIndex(nextIdx);
      const nextQ = quiz.questions[nextIdx];
      speakAndNotifyQuiz(
        nextQ
          ? `Question ${nextIdx + 1}: ${buildAccessibleMathLabel(nextQ.question)}`
          : `Moved to Question ${nextIdx + 1}.`
      );
    } else if (voiceActionSignal.action === 'previous_question') {
      const prevIdx = Math.max(0, activeQuestionIndex - 1);
      setActiveQuestionIndex(prevIdx);
      const prevQ = quiz.questions[prevIdx];
      speakAndNotifyQuiz(
        prevQ
          ? `Question ${prevIdx + 1}: ${buildAccessibleMathLabel(prevQ.question)}`
          : `Moved to Question ${prevIdx + 1}.`
      );
    } else if (voiceActionSignal.action === 'repeat_question' && activeQuestion) {
      speakAndNotifyQuiz(
        `Question ${activeQuestionIndex + 1}: ${buildAccessibleMathLabel(activeQuestion.question)}. ${activeQuestion.options
          .map((o, idx) => `Option ${idx + 1}: ${buildAccessibleMathLabel(o)}`)
          .join('. ')}`
      );
    } else if (voiceActionSignal.action === 'submit_quiz') {
      speakAndNotifyQuiz('Submitting quiz.');
      void handleSubmit();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voiceActionSignal]);

  const applyVoiceCommand = (transcript: string) => {
    if (!quiz || quiz.questions.length === 0) return;
    const cmd = parseQuizVoiceCommand(transcript);
    const activeQuestion = quiz.questions[activeQuestionIndex] || quiz.questions[0];

    if (cmd.type === 'select_option' && activeQuestion) {
      onSelectAnswer(activeQuestion.id, cmd.optionIndex);
      speakAndNotifyQuiz(`Selected ${cmd.label} for Question ${activeQuestionIndex + 1}.`);
      return;
    }

    if (cmd.type === 'next_question') {
      const nextIdx = Math.min(quiz.questions.length - 1, activeQuestionIndex + 1);
      setActiveQuestionIndex(nextIdx);
      const nextQ = quiz.questions[nextIdx];
      speakAndNotifyQuiz(
        nextQ
          ? `Moved to Question ${nextIdx + 1}. ${buildAccessibleMathLabel(nextQ.question)}`
          : `Moved to Question ${nextIdx + 1}.`
      );
      return;
    }

    if (cmd.type === 'previous_question') {
      const prevIdx = Math.max(0, activeQuestionIndex - 1);
      setActiveQuestionIndex(prevIdx);
      speakAndNotifyQuiz(`Moved to Question ${prevIdx + 1}.`);
      return;
    }

    if (cmd.type === 'submit_quiz') {
      speakAndNotifyQuiz('Submitting quiz.');
      void handleSubmit();
      return;
    }

    speakAndNotifyQuiz(
      `Heard "${transcript}". Say "option one", "option two", "option three", "option four", "next", or "submit".`
    );
  };

  if (loading) {
    return (
      <div className="ll-card p-8 space-y-5" aria-busy="true">
        <div className="ll-skeleton h-6 w-56" />
        <div className="ll-skeleton h-56 w-full" />
        <p className="text-sm text-[var(--text-secondary)]">
          Generating verified multiple-choice questions from your chapter…
        </p>
      </div>
    );
  }

  if (error) {
    return (
      <div role="alert" className="ll-card rounded-2xl p-6 border-[var(--danger-border)] space-y-4">
        <div className="flex items-start gap-3 text-[var(--danger-text)]">
          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <h2 className="font-display font-semibold text-lg">Could not generate quiz</h2>
            <p className="text-sm mt-1">{error}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onGenerate}
          className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 text-sm font-semibold text-white bg-[var(--accent-teal)] rounded-xl cursor-pointer"
        >
          <RefreshCw className="w-4 h-4" aria-hidden="true" />
          <span>Try again</span>
        </button>
      </div>
    );
  }

  if (!quiz) {
    return (
      <div className="ll-card rounded-2xl p-10 text-center space-y-4">
        <ClipboardCheck className="w-8 h-8 text-[var(--accent-teal)] mx-auto" aria-hidden="true" />
        <div className="max-w-lg mx-auto space-y-1.5">
          <h2 className="font-display text-xl font-semibold text-[var(--text-primary)]">
            Practice quiz
          </h2>
          <p className="text-base text-[var(--text-secondary)]">
            Test your understanding with quote-verified questions, multi-format drills, adaptive prerequisite remediation, and voice control.
          </p>
        </div>
        <button
          type="button"
          onClick={onGenerate}
          className="inline-flex items-center gap-2 min-h-[44px] px-6 py-2.5 text-sm font-semibold text-white bg-[var(--accent-teal)] rounded-xl cursor-pointer"
        >
          Generate quiz
        </button>
      </div>
    );
  }

  const totalQuestions = quiz.questions.length;
  const safeIndex = Math.min(activeQuestionIndex, Math.max(0, totalQuestions - 1));
  const currentQuestion = quiz.questions[safeIndex];
  const resultMap = new Map(submission?.results.map((r) => [r.questionId, r]) || []);
  const currentResult = currentQuestion ? resultMap.get(currentQuestion.id) : undefined;
  const currentChosen = currentQuestion ? selectedAnswers[currentQuestion.id] : undefined;
  const hasGradedCurrent = Boolean(
    currentResult &&
      currentResult.status !== 'unanswered' &&
      currentResult.selectedIndex >= 0 &&
      currentChosen === currentResult.selectedIndex
  );
  const answeredCount = quiz.questions.filter((q) => selectedAnswers[q.id] !== undefined).length;
  const progressPercent = totalQuestions > 0 ? Math.round(((safeIndex + 1) / totalQuestions) * 100) : 0;

  const submissionUnansweredCount = submission
    ? typeof submission.unansweredCount === 'number'
      ? submission.unansweredCount
      : submission.results.filter((r) => r.status === 'unanswered' || r.selectedIndex < 0).length
    : 0;
  const submissionIncorrectCount = submission
    ? typeof submission.incorrectCount === 'number'
      ? submission.incorrectCount
      : Math.max(0, submission.total - submission.score - submissionUnansweredCount)
    : 0;

  return (
    <div className="space-y-6">
      {/* Mode Switcher: Verified MCQ vs Multi-Format / Adaptive Practice */}
      <div className="ll-card rounded-2xl p-6 space-y-5">
        <ReviewBadgeBar
          reviewed={reviewed}
          onToggle={onToggleReviewed}
          contextLabel={
            quizMode === 'standard'
              ? `${totalQuestions} verified question${totalQuestions === 1 ? '' : 's'}`
              : `Adaptive ${advDifficulty} (${advFormat})`
          }
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            role="group"
            aria-label="Quiz mode"
            className="inline-flex p-1 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)]"
          >
            <button
              type="button"
              aria-pressed={quizMode === 'standard'}
              onClick={() => setQuizMode('standard')}
              className={`min-h-[38px] px-4 py-1.5 text-xs sm:text-sm font-medium rounded-lg cursor-pointer ${
                quizMode === 'standard'
                  ? 'bg-[var(--accent-teal)] text-white shadow-xs'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              Verified MCQ Quiz
            </button>
            {document && (
              <button
                type="button"
                aria-pressed={quizMode === 'advanced'}
                onClick={() => setQuizMode('advanced')}
                className={`min-h-[38px] px-4 py-1.5 text-xs sm:text-sm font-medium rounded-lg cursor-pointer ${
                  quizMode === 'advanced'
                    ? 'bg-[var(--accent-teal)] text-white shadow-xs'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                Multi-Format &amp; Difficulty
              </button>
            )}
          </div>

          {quizMode === 'standard' && (
            <button
              type="button"
              onClick={() => {
                setActiveQuestionIndex(0);
                onGenerate();
              }}
              className="inline-flex items-center gap-2 min-h-[42px] px-4 py-2 text-sm font-medium rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" aria-hidden="true" />
              <span>New quiz</span>
            </button>
          )}
        </div>

        {quizMode === 'standard' && totalQuestions > 0 && (
          <div className="bg-[var(--bg-subtle)] border border-[var(--border-subtle)] rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold">Voice &amp; keyboard control</p>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                  Say &ldquo;option one&rdquo;–&ldquo;option four&rdquo;, &ldquo;next&rdquo;, &ldquo;previous&rdquo;, or &ldquo;submit&rdquo;
                  {languageHint === 'ta-IN'
                    ? ' (or Tamil: "விருப்பம் இரண்டு", "அடுத்த கேள்வி", "சமர்ப்பி")'
                    : languageHint === 'ml-IN'
                      ? ' (or Malayalam: "ഓപ്ഷൻ രണ്ട്", "അടുത്ത ചോദ്യം", "സമർപ്പിക്കുക")'
                      : ''}
                  .
                </p>
              </div>
              <div className="flex items-center gap-2">
                {currentQuestion && (
                  <button
                    type="button"
                    onClick={() =>
                      speakBrowserUtterance({
                        text: `Question ${safeIndex + 1}: ${buildAccessibleMathLabel(currentQuestion.question)}. ${currentQuestion.options
                          .map((o, idx) => `Option ${idx + 1}: ${buildAccessibleMathLabel(o)}`)
                          .join('. ')}`,
                        lang: languageHint,
                        allowCrossLocaleFallback: true,
                      })
                    }
                    className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs font-semibold cursor-pointer"
                  >
                    <Volume2 className="w-3.5 h-3.5 text-[var(--accent-teal)]" aria-hidden="true" />
                    <span>Read Question</span>
                  </button>
                )}
                <VoiceMicButton
                  label="Speak quiz command"
                  lang={languageHint}
                  speakErrors
                  onUnsupported={(msg) => speakAndNotifyQuiz(msg, 'error')}
                  onTranscript={applyVoiceCommand}
                />
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!fallbackCommand.trim()) return;
                applyVoiceCommand(fallbackCommand);
                setFallbackCommand('');
              }}
              className="flex flex-wrap items-center gap-2"
            >
              <input
                id="quiz-command-fallback"
                type="text"
                value={fallbackCommand}
                onChange={(e) => setFallbackCommand(e.target.value)}
                placeholder='Type a command like "option two" and press Enter'
                aria-label="Quiz command text input"
                className="flex-1 min-w-[220px] min-h-[42px] rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2 text-sm"
              />
              <button
                type="submit"
                className="min-h-[42px] px-4 py-2 text-sm font-medium rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] cursor-pointer"
              >
                Run command
              </button>
            </form>

            {voiceFeedback && (
              <p role="status" className="text-sm font-medium text-[var(--accent-teal-text)]">
                {voiceFeedback}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Multi-Format & Multi-Difficulty Quiz Mode */}
      {quizMode === 'advanced' && document && (
        <div className="ll-card rounded-2xl p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
            <div className="space-y-1">
              <label htmlFor="adv-quiz-format" className="text-xs font-semibold block">
                Question format
              </label>
              <select
                id="adv-quiz-format"
                value={advFormat}
                onChange={(e) => setAdvFormat(e.target.value as AdvancedQuizFormat)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm"
              >
                <option value="mixed">Mixed (All formats)</option>
                <option value="mcq">Multiple Choice</option>
                <option value="true_false">True / False</option>
                <option value="fill_blank">Fill in the Blank</option>
                <option value="short_answer">Short Answer</option>
                <option value="conceptual">Conceptual Reasoning</option>
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="adv-quiz-diff" className="text-xs font-semibold block">
                Difficulty level
              </label>
              <select
                id="adv-quiz-diff"
                value={advDifficulty}
                onChange={(e) => setAdvDifficulty(e.target.value as QuizDifficulty)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm"
              >
                <option value="beginner">Beginner</option>
                <option value="intermediate">Intermediate</option>
                <option value="advanced">Advanced</option>
              </select>
            </div>

            <button
              type="button"
              disabled={advLoading}
              onClick={() => void generateAdvancedQuizItems()}
              className="min-h-[42px] px-5 rounded-xl bg-[var(--accent-teal)] text-white text-sm font-semibold hover:bg-[var(--accent-teal-hover)] disabled:opacity-60 cursor-pointer flex items-center justify-center gap-2"
            >
              {advLoading && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
              <span>{advLoading ? 'Generating...' : 'Generate Drill'}</span>
            </button>
          </div>

          {advError && (
            <div role="alert" className="p-4 rounded-xl bg-[var(--danger-bg)] border border-[var(--danger-border)] text-sm text-[var(--danger-text)] flex flex-wrap items-center justify-between gap-2">
              <span>{advError}</span>
              <button
                type="button"
                onClick={() => void generateAdvancedQuizItems()}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-4 py-1.5 rounded-lg bg-[var(--accent-teal)] text-white text-xs font-semibold cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Try again</span>
              </button>
            </div>
          )}

          {advItems.length > 0 && (
            <div className="space-y-4">
              {advItems.map((item, idx) => {
                const ans = advAnswers[item.id] || '';
                const isCorrect =
                  advSubmitted &&
                  ans.trim().toLowerCase() === item.correctAnswer.trim().toLowerCase();
                return (
                  <article key={item.id} className="p-5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
                      <span className="font-semibold uppercase text-[var(--accent-teal-text)]">
                        Q{idx + 1} · {item.format.replace('_', ' ')} · {item.topicTag}
                      </span>
                      <span className="tabular-nums">p. {item.sourcePage}</span>
                    </div>
                    <p className="font-semibold text-base">
                      <RichMathText text={item.question} />
                    </p>

                    {item.options && item.options.length > 0 ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {item.options.map((opt) => (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => setAdvAnswers((p) => ({ ...p, [item.id]: opt }))}
                            className={`text-left px-4 py-2.5 rounded-xl border text-sm cursor-pointer ${
                              ans === opt
                                ? 'bg-[var(--bg-callout)] border-2 border-[var(--accent-teal)] font-semibold'
                                : 'bg-[var(--bg-surface)] border-[var(--border-strong)]'
                            }`}
                          >
                            <RichMathText text={opt} />
                          </button>
                        ))}
                      </div>
                    ) : (
                      <input
                        type="text"
                        value={ans}
                        onChange={(e) => setAdvAnswers((p) => ({ ...p, [item.id]: e.target.value }))}
                        placeholder="Type your answer..."
                        className="w-full min-h-[42px] px-3.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm"
                      />
                    )}

                    {advSubmitted && (
                      <div
                        className={`p-3 rounded-lg text-xs sm:text-sm space-y-1 ${
                          isCorrect
                            ? 'bg-[var(--success-bg)] text-[var(--success-text)]'
                            : 'bg-[var(--warning-bg)] text-[var(--warning-text)]'
                        }`}
                      >
                        <p className="font-semibold">
                          Expected Answer: <RichMathText text={item.correctAnswer} />
                        </p>
                        <p>{item.explanation}</p>
                      </div>
                    )}
                  </article>
                );
              })}

              <button
                type="button"
                onClick={() => setAdvSubmitted(true)}
                className="min-h-[44px] px-6 py-2.5 rounded-xl bg-[var(--accent-teal)] text-white text-sm font-semibold cursor-pointer"
              >
                Check Drill Answers
              </button>
            </div>
          )}
        </div>
      )}

      {/* Standard Verified Quiz UI (strict "Not answered" rules intact!) */}
      {quizMode === 'standard' && (
        <>
          {submission && (
            <div
              role="status"
              className="ll-card rounded-2xl p-5 border-[var(--accent-teal)]/40 bg-[var(--bg-callout)] space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <CheckCircle2 className="w-6 h-6 text-[var(--accent-teal-text)] shrink-0" aria-hidden="true" />
                  <div>
                    <h2 className="font-display text-lg font-semibold">
                      Quiz score:{' '}
                      <span className="tabular-nums text-[var(--accent-teal-text)]">
                        {submission.score} / {submission.total}
                      </span>
                    </h2>
                    <p className="text-sm text-[var(--text-secondary)] tabular-nums">
                      {submission.score} Correct · {submissionIncorrectCount} Incorrect ·{' '}
                      {submissionUnansweredCount} Not answered
                    </p>
                  </div>
                </div>

                {submissionIncorrectCount > 0 && onResetAnswers && (
                  <button
                    type="button"
                    onClick={handleRetryIncorrectOnly}
                    className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-xl border border-[var(--accent-teal)] bg-[var(--bg-surface)] text-xs font-semibold text-[var(--accent-teal-text)] cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Retry Incorrect Only</span>
                  </button>
                )}
              </div>

              {submissionUnansweredCount > 0 && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 p-3 rounded-xl bg-[var(--warning-bg)] border border-[var(--warning-border)] text-sm text-[var(--warning-text)]"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    {submissionUnansweredCount}{' '}
                    {submissionUnansweredCount === 1 ? 'question was' : 'questions were'} not answered and{' '}
                    {submissionUnansweredCount === 1 ? 'is' : 'are'} counted as &ldquo;Not answered&rdquo;.
                  </span>
                </div>
              )}
            </div>
          )}

          {totalQuestions === 0 || !currentQuestion ? (
            <div className="ll-card rounded-2xl p-8 text-center text-[var(--text-secondary)]">
              No answerable questions could be generated from the current source text.
            </div>
          ) : (
            <div className="ll-card rounded-2xl p-6 sm:p-8 space-y-6">
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="font-semibold tabular-nums">
                    Question {safeIndex + 1} of {totalQuestions}
                  </span>
                  <span className="text-[var(--text-secondary)] tabular-nums">
                    Answered {answeredCount} of {totalQuestions}
                  </span>
                </div>

                <div
                  className="w-full h-2.5 bg-[var(--bg-subtle)] rounded-full overflow-hidden"
                  role="progressbar"
                  aria-valuenow={safeIndex + 1}
                  aria-valuemin={1}
                  aria-valuemax={totalQuestions}
                >
                  <div className="h-full bg-[var(--accent-teal)] rounded-full transition-all" style={{ width: `${progressPercent}%` }} />
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {quiz.questions.map((q, idx) => {
                    const isCurrent = idx === safeIndex;
                    const qChosen = selectedAnswers[q.id];
                    const isAnswered = qChosen !== undefined;
                    const qRes = resultMap.get(q.id);
                    const qGraded = Boolean(
                      qRes &&
                        qRes.status !== 'unanswered' &&
                        qRes.selectedIndex >= 0 &&
                        qChosen === qRes.selectedIndex
                    );
                    return (
                      <button
                        key={q.id}
                        type="button"
                        onClick={() => setActiveQuestionIndex(idx)}
                        aria-current={isCurrent ? 'step' : undefined}
                        className={`min-w-[40px] min-h-[40px] px-3 rounded-lg text-xs font-semibold tabular-nums border cursor-pointer ${
                          isCurrent
                            ? 'bg-[var(--accent-teal)] border-[var(--accent-teal)] text-white'
                            : qGraded
                              ? qRes!.isCorrect
                                ? 'bg-[var(--success-bg)] border-[var(--success-border)] text-[var(--success-text)]'
                                : 'bg-[var(--warning-bg)] border-[var(--warning-border)] text-[var(--warning-text)]'
                              : isAnswered
                                ? 'bg-[var(--bg-callout)] border-[var(--accent-teal)]/40 text-[var(--accent-teal-text)]'
                                : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                        }`}
                      >
                        Q{idx + 1}
                      </button>
                    );
                  })}
                </div>
              </div>

              <fieldset className="space-y-4">
                <legend className="font-display text-xl font-semibold leading-snug">
                  <RichMathText text={currentQuestion.question} />
                </legend>

                <div className="space-y-3 pt-1">
                  {currentQuestion.options.map((opt, optIdx) => {
                    const isSelected = currentChosen === optIdx;
                    const isCorrectOption = hasGradedCurrent && currentResult!.correctIndex === optIdx;
                    const isWrongSelected =
                      hasGradedCurrent && isSelected && !currentResult!.isCorrect;
                    const accessibleOpt = buildAccessibleMathLabel(opt);

                    return (
                      <button
                        key={optIdx}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        aria-label={`Option ${optIdx + 1}: ${accessibleOpt}`}
                        onClick={() => handleSelectOption(currentQuestion.id, optIdx)}
                        className={`w-full min-h-[54px] flex items-center gap-4 px-5 py-3.5 rounded-xl border text-left text-base cursor-pointer ${
                          isCorrectOption
                            ? 'bg-[var(--success-bg)] border-[var(--success-border)] text-[var(--success-text)]'
                            : isWrongSelected
                              ? 'bg-[var(--danger-bg)] border-[var(--danger-border)] text-[var(--danger-text)]'
                              : isSelected
                                ? 'bg-[var(--bg-callout)] border-2 border-[var(--accent-teal)] font-medium'
                                : 'bg-[var(--bg-surface)] border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]'
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className={`w-8 h-8 rounded-lg flex items-center justify-center text-sm font-bold tabular-nums shrink-0 ${
                            isSelected
                              ? 'bg-[var(--accent-teal)] text-white'
                              : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
                          }`}
                        >
                          {optIdx + 1}
                        </span>
                        <span className="flex-1 leading-relaxed">
                          <RichMathText text={opt} />
                        </span>
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              {hasGradedCurrent && currentResult && (
                <div
                  role="status"
                  className={`p-4 rounded-xl border text-sm space-y-3 ${
                    currentResult.isCorrect
                      ? 'bg-[var(--success-bg)] border-[var(--success-border)] text-[var(--success-text)]'
                      : 'bg-[var(--warning-bg)] border-[var(--warning-border)] text-[var(--warning-text)]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 font-semibold">
                    <span className="inline-flex items-center gap-2">
                      {currentResult.isCorrect ? (
                        <>
                          <CheckCircle2 className="w-5 h-5 shrink-0" aria-hidden="true" />
                          <span>Correct answer</span>
                        </>
                      ) : (
                        <>
                          <XCircle className="w-5 h-5 shrink-0" aria-hidden="true" />
                          <span>Incorrect — Correct answer is Option {currentResult.correctIndex + 1}</span>
                        </>
                      )}
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs tabular-nums">
                      Source: p. {currentResult.sourcePage}
                    </span>
                  </div>
                  <p className="leading-relaxed text-[var(--text-primary)]">
                    <RichMathText text={currentResult.explanation} />
                  </p>

                  {(() => {
                    const wrongReasons =
                      currentResult.wrongOptionReasons && currentResult.wrongOptionReasons.length > 0
                        ? currentResult.wrongOptionReasons
                        : currentQuestion.wrongOptionReasons || [];
                    if (wrongReasons.length === 0) return null;
                    return (
                      <div className="pt-2 border-t border-[var(--border-subtle)]/70 space-y-1.5">
                        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                          Why the other options are wrong
                        </p>
                        <ul className="space-y-1 text-xs sm:text-sm text-[var(--text-primary)]">
                          {wrongReasons.map((item) => (
                            <li key={item.optionIndex} className="leading-snug">
                              <span className="font-semibold">Option {item.optionIndex + 1}:</span>{' '}
                              <RichMathText text={item.reason} />
                            </li>
                          ))}
                        </ul>
                      </div>
                    );
                  })()}

                  {/* Adaptive Prerequisite Remediation on Incorrect Answers */}
                  {!currentResult.isCorrect && document && (
                    <div className="pt-2 border-t border-[var(--border-subtle)] space-y-2">
                      {(wrongAttemptCounts[currentQuestion.id] || 0) >= 2 &&
                        !remediations[currentQuestion.id] && (
                          <p className="text-xs font-semibold text-[var(--warning-text)]">
                            Missed twice — here is a quick 3-sentence refresher on the underlying idea (with page citation):
                          </p>
                        )}
                      {!remediations[currentQuestion.id] ? (
                        <div className="space-y-2">
                          <button
                            type="button"
                            disabled={remediatingId === currentQuestion.id}
                            onClick={() =>
                              void requestRemediation(
                                currentQuestion.id,
                                currentQuestion.question,
                                currentQuestion.options[currentResult.selectedIndex] || '',
                                currentQuestion.options[currentResult.correctIndex] || '',
                                (wrongAttemptCounts[currentQuestion.id] || 0) >= 2
                              )
                            }
                            className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--accent-teal)] text-xs font-semibold text-[var(--accent-teal-text)] cursor-pointer"
                          >
                            {remediatingId === currentQuestion.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                            ) : (
                              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                            )}
                            <span>
                              {(wrongAttemptCounts[currentQuestion.id] || 0) >= 2
                                ? 'Get 3-sentence refresher'
                                : 'Get Prerequisite Refresher & Practice Check'}
                            </span>
                          </button>
                          {remediationError[currentQuestion.id] && (
                            <div role="alert" className="p-3 rounded-lg bg-[var(--danger-bg)] border border-[var(--danger-border)] text-xs text-[var(--danger-text)] flex flex-wrap items-center justify-between gap-2">
                              <span>{remediationError[currentQuestion.id]}</span>
                              <button
                                type="button"
                                onClick={() =>
                                  void requestRemediation(
                                    currentQuestion.id,
                                    currentQuestion.question,
                                    currentQuestion.options[currentResult.selectedIndex] || '',
                                    currentQuestion.options[currentResult.correctIndex] || '',
                                    (wrongAttemptCounts[currentQuestion.id] || 0) >= 2
                                  )
                                }
                                className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-[var(--accent-teal)] text-white font-semibold cursor-pointer"
                              >
                                <RefreshCw className="w-3 h-3" aria-hidden="true" />
                                <span>Try again</span>
                              </button>
                            </div>
                          )}
                        </div>
                      ) : (
                        (() => {
                          const rem = remediations[currentQuestion.id];
                          const remPicked = remediationChoices[currentQuestion.id];
                          return (
                            <div className="mt-2 p-4 rounded-xl bg-[var(--bg-surface)] border border-[var(--accent-teal)]/40 text-[var(--text-primary)] space-y-2">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <p className="font-display font-semibold text-base text-[var(--accent-teal-text)]">
                                  {(wrongAttemptCounts[currentQuestion.id] || 0) >= 2
                                    ? '3-sentence refresher'
                                    : `Prerequisite Refresher: ${rem.prerequisiteTitle}`}
                                </p>
                                <span className="text-xs font-semibold text-[var(--accent-teal-text)] tabular-nums">
                                  (p. {rem.sourcePage})
                                </span>
                              </div>
                              {rem.threeSentenceRefresher && (
                                <p className="text-sm leading-relaxed font-medium text-[var(--text-primary)]">
                                  {rem.threeSentenceRefresher}
                                </p>
                              )}
                              {(wrongAttemptCounts[currentQuestion.id] || 0) < 2 && (
                                <>
                                  <p>{rem.plainExplanation}</p>
                                  <p className="text-xs text-[var(--text-secondary)]">
                                    <strong>Analogy:</strong> {rem.realWorldAnalogy}
                                  </p>
                                  <p className="text-xs font-semibold">{rem.keyRuleOrStep}</p>
                                  <div className="pt-2 space-y-1.5">
                                    <p className="text-xs font-semibold">Foundational Check: {rem.practiceCheckQuestion}</p>
                                    <div className="flex flex-wrap gap-2">
                                      {rem.practiceCheckOptions.map((opt, idx) => (
                                        <button
                                          key={idx}
                                          type="button"
                                          onClick={() =>
                                            setRemediationChoices((p) => ({ ...p, [currentQuestion.id]: idx }))
                                          }
                                          className={`px-3 py-1.5 rounded-lg border text-xs cursor-pointer ${
                                            remPicked === idx
                                              ? idx === rem.practiceCheckAnswerIndex
                                                ? 'bg-[var(--success-bg)] border-[var(--success-border)] text-[var(--success-text)] font-semibold'
                                                : 'bg-[var(--danger-bg)] border-[var(--danger-border)] text-[var(--danger-text)]'
                                              : 'bg-[var(--bg-subtle)] border-[var(--border-subtle)]'
                                          }`}
                                        >
                                          {opt}
                                        </button>
                                      ))}
                                    </div>
                                  </div>
                                </>
                              )}
                            </div>
                          );
                        })()
                      )}
                    </div>
                  )}
                </div>
              )}

              {submitError && (
                <div role="alert" className="p-4 rounded-xl bg-[var(--danger-bg)] border border-[var(--danger-border)] text-sm text-[var(--danger-text)] flex flex-wrap items-center justify-between gap-2">
                  <span>{submitError}</span>
                  <button
                    type="button"
                    onClick={() => void handleSubmit()}
                    className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg bg-[var(--accent-teal)] text-white text-xs font-semibold cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Try again</span>
                  </button>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[var(--border-subtle)]">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={safeIndex === 0}
                    onClick={() => setActiveQuestionIndex((i) => Math.max(0, i - 1))}
                    className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2 text-sm font-medium rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] disabled:opacity-45 cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                    <span>Previous</span>
                  </button>
                  <button
                    type="button"
                    disabled={safeIndex >= totalQuestions - 1}
                    onClick={() => setActiveQuestionIndex((i) => Math.min(totalQuestions - 1, i + 1))}
                    className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2 text-sm font-medium rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] disabled:opacity-45 cursor-pointer"
                  >
                    <span>Next</span>
                    <ChevronRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>

                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleSubmit()}
                  className="inline-flex items-center gap-2 min-h-[44px] px-6 py-2.5 text-sm font-semibold text-white bg-[var(--accent-teal)] rounded-xl hover:bg-[var(--accent-teal-hover)] cursor-pointer"
                >
                  <ClipboardCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{submitting ? 'Checking answers...' : 'Submit answers'}</span>
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
