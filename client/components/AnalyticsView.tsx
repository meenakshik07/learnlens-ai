import {
  Activity,
  AlertTriangle,
  Award,
  BookOpen,
  Download,
  Headphones,
  Layers,
  Play,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import type {
  DocumentLearningArtifacts,
  SavedAudioLesson,
  StudyCapsule,
  UploadedDocument,
} from '../types';
import { buildCompactStudyCapsule } from '../utils/storage';

interface AnalyticsViewProps {
  documents: UploadedDocument[];
  artifactsByDoc: Record<string, DocumentLearningArtifacts>;
  activeDocument: UploadedDocument | null;
  onSelectDocument: (doc: UploadedDocument) => void;
  onOpenStudyTab: (tab: 'notes' | 'quiz' | 'cards' | 'tutor') => void;
  onDeleteSavedAudio: (docId: string, lessonId: string) => void;
}

export function AnalyticsView({
  documents,
  artifactsByDoc,
  activeDocument,
  onSelectDocument,
  onOpenStudyTab,
  onDeleteSavedAudio,
}: AnalyticsViewProps) {
  const [playingLessonId, setPlayingLessonId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const summary = useMemo(() => {
    let totalQuizAttempts = 0;
    let totalCorrect = 0;
    let totalQuestions = 0;
    let masteredCards = 0;
    let totalCards = 0;
    const weakTopicCounts = new Map<string, number>();
    const allSavedAudio: Array<{ doc: UploadedDocument; lesson: SavedAudioLesson }> = [];
    const capsules: Array<{ doc: UploadedDocument; capsule: StudyCapsule }> = [];

    for (const doc of documents) {
      const art = artifactsByDoc[doc.id] || {};
      const history = art.quizHistory || [];
      for (const att of history) {
        totalQuizAttempts += 1;
        totalCorrect += att.score;
        totalQuestions += att.total;
        for (const topic of att.weakTopics) {
          weakTopicCounts.set(topic, (weakTopicCounts.get(topic) || 0) + 1);
        }
      }
      if (art.learningCards) {
        totalCards += art.learningCards.length;
        masteredCards += art.learningCards.filter((c) => c.mastered).length;
      }
      if (art.savedAudioLessons) {
        for (const lesson of art.savedAudioLessons) {
          allSavedAudio.push({ doc, lesson });
        }
      }
      if (art.studyCapsule) {
        capsules.push({ doc, capsule: art.studyCapsule });
      } else if (art.notes?.sections?.length) {
        capsules.push({ doc, capsule: buildCompactStudyCapsule(doc, art) });
      }
    }

    const avgAccuracy =
      totalQuestions > 0 ? Math.round((totalCorrect / totalQuestions) * 100) : null;
    const topWeakTopics = Array.from(weakTopicCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);

    return {
      totalQuizAttempts,
      avgAccuracy,
      masteredCards,
      totalCards,
      topWeakTopics,
      allSavedAudio,
      capsules,
    };
  }, [documents, artifactsByDoc]);

  const playSavedLesson = (lesson: SavedAudioLesson) => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    if (playingLessonId === lesson.id) {
      setPlayingLessonId(null);
      return;
    }
    const firstChunk = lesson.audioChunks[0];
    if (!firstChunk) return;
    const player = new Audio(`data:${lesson.mimeType || 'audio/wav'};base64,${firstChunk}`);
    audioRef.current = player;
    player.onended = () => setPlayingLessonId(null);
    void player.play().then(() => setPlayingLessonId(lesson.id));
  };

  const downloadCapsuleJson = (capsule: StudyCapsule) => {
    const blob = new Blob([JSON.stringify(capsule, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${capsule.title.replace(/[^a-zA-Z0-9_-]+/g, '_')}_study_capsule.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <section aria-label="Learning progress and offline capsules" className="space-y-6">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[var(--text-primary)]">
          Learning Analytics &amp; Offline Capsules
        </h1>
        <p className="text-base text-[var(--text-secondary)] mt-1">
          Track mastery across chapters, target weak topics for revision, play saved offline audio lessons, and export compact (&lt; 50 KB) study capsules.
        </p>
      </div>

      {/* Key Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="ll-card rounded-2xl p-5 space-y-1">
          <p className="text-xs font-semibold uppercase text-[var(--text-secondary)]">
            Saved Chapters
          </p>
          <p className="font-display text-3xl font-bold text-[var(--accent-teal-text)] tabular-nums">
            {documents.length}
          </p>
          <p className="text-xs text-[var(--text-secondary)]">Stored locally in IndexedDB</p>
        </div>

        <div className="ll-card rounded-2xl p-5 space-y-1">
          <p className="text-xs font-semibold uppercase text-[var(--text-secondary)]">
            Quiz Accuracy
          </p>
          <p className="font-display text-3xl font-bold text-[var(--accent-teal-text)] tabular-nums">
            {summary.avgAccuracy !== null ? `${summary.avgAccuracy}%` : '—'}
          </p>
          <p className="text-xs text-[var(--text-secondary)] tabular-nums">
            Across {summary.totalQuizAttempts} quiz attempt{summary.totalQuizAttempts === 1 ? '' : 's'}
          </p>
        </div>

        <div className="ll-card rounded-2xl p-5 space-y-1">
          <p className="text-xs font-semibold uppercase text-[var(--text-secondary)]">
            Cards Mastered
          </p>
          <p className="font-display text-3xl font-bold text-[var(--accent-teal-text)] tabular-nums">
            {summary.masteredCards} / {summary.totalCards}
          </p>
          <p className="text-xs text-[var(--text-secondary)]">Focused concept cards</p>
        </div>

        <div className="ll-card rounded-2xl p-5 space-y-1">
          <p className="text-xs font-semibold uppercase text-[var(--text-secondary)]">
            Offline Audio Lessons
          </p>
          <p className="font-display text-3xl font-bold text-[var(--accent-teal-text)] tabular-nums">
            {summary.allSavedAudio.length}
          </p>
          <p className="text-xs text-[var(--text-secondary)]">Ready without network</p>
        </div>
      </div>

      {/* Revision Recommendations & Weak Topics */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="ll-card rounded-2xl p-6 space-y-4">
          <h2 className="font-display text-lg font-semibold flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-[var(--warning-amber)]" aria-hidden="true" />
            <span>Revision Recommendations</span>
          </h2>

          {summary.topWeakTopics.length === 0 ? (
            <div className="p-4 rounded-xl bg-[var(--bg-subtle)] text-sm text-[var(--text-secondary)] space-y-2">
              <p>
                No missed quiz concepts recorded yet. Complete a practice quiz or advanced quiz to generate personalized revision targets.
              </p>
              {activeDocument && (
                <button
                  type="button"
                  onClick={() => onOpenStudyTab('quiz')}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent-teal-text)] underline cursor-pointer"
                >
                  <Award className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Go to Practice Quiz</span>
                </button>
              )}
            </div>
          ) : (
            <ul className="space-y-2.5">
              {summary.topWeakTopics.map(([topic, count]) => (
                <li
                  key={topic}
                  className="p-3.5 rounded-xl bg-[var(--warning-bg)] border border-[var(--warning-border)] flex items-center justify-between gap-3 text-sm"
                >
                  <div>
                    <p className="font-semibold text-[var(--warning-text)]">{topic}</p>
                    <p className="text-xs text-[var(--text-secondary)] tabular-nums">
                      Missed {count} time{count === 1 ? '' : 's'} — review foundational card &amp; AI tutor
                    </p>
                  </div>
                  {activeDocument && (
                    <button
                      type="button"
                      onClick={() => onOpenStudyTab('tutor')}
                      className="min-h-[36px] px-3 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-strong)] text-xs font-semibold cursor-pointer"
                    >
                      Ask Tutor
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Saved Offline Audio Lessons */}
        <div className="ll-card rounded-2xl p-6 space-y-4">
          <h2 className="font-display text-lg font-semibold flex items-center gap-2">
            <Headphones className="w-5 h-5 text-[var(--accent-teal)]" aria-hidden="true" />
            <span>Saved Offline Audio Lessons</span>
          </h2>

          {summary.allSavedAudio.length === 0 ? (
            <p className="p-4 rounded-xl bg-[var(--bg-subtle)] text-sm text-[var(--text-secondary)]">
              Open the <strong>Listen</strong> tab and click <strong>Save Audio Lesson</strong> on any section to store playable lessons here for offline study.
            </p>
          ) : (
            <div className="space-y-2.5">
              {summary.allSavedAudio.map(({ doc, lesson }) => (
                <div
                  key={lesson.id}
                  className="p-3.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold truncate">{lesson.title}</p>
                    <p className="text-xs text-[var(--text-secondary)]">
                      {lesson.language} · {new Date(lesson.savedAt).toLocaleDateString()}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => playSavedLesson(lesson)}
                      className="inline-flex items-center gap-1 min-h-[36px] px-3 rounded-lg bg-[var(--accent-teal)] text-white text-xs font-semibold cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{playingLessonId === lesson.id ? 'Stop' : 'Play'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteSavedAudio(doc.id, lesson.id)}
                      aria-label={`Delete saved audio ${lesson.title}`}
                      className="p-2 text-[var(--text-secondary)] hover:text-[var(--danger-text)] cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Offline Study Capsules (< 50 KB) */}
      <div className="ll-card rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-lg font-semibold flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-[var(--accent-teal)]" aria-hidden="true" />
            <span>Compact Offline Study Capsules (&lt; 50 KB)</span>
          </h2>
          <span className="text-xs text-[var(--text-secondary)]">
            Automatically trimmed to stay under 50 KB for instant low-bandwidth revision
          </span>
        </div>

        {summary.capsules.length === 0 ? (
          <p className="text-sm text-[var(--text-secondary)]">
            Generate Notes, Vocabulary, or Learning Cards for any chapter to create its compact offline capsule.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {summary.capsules.map(({ doc, capsule }) => {
              const kb = (capsule.sizeBytes / 1024).toFixed(1);
              return (
                <div
                  key={capsule.documentId}
                  className="p-4 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="font-semibold text-sm">{capsule.title}</h3>
                      <p className="text-xs text-[var(--text-secondary)] tabular-nums">
                        {kb} KB · {capsule.keyDefinitions.length} definitions · {capsule.vocabTerms.length} vocab · {capsule.flashcards.length} cards
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => downloadCapsuleJson(capsule)}
                      className="inline-flex items-center gap-1 min-h-[34px] px-2.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs font-semibold cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Export</span>
                    </button>
                  </div>

                  {capsule.keyDefinitions.slice(0, 2).map((def, i) => (
                    <p key={i} className="text-xs text-[var(--text-primary)] line-clamp-2">
                      <strong>{def.title} (p. {def.page}):</strong> {def.definition}
                    </p>
                  ))}

                  <div className="flex items-center gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        onSelectDocument(doc);
                        onOpenStudyTab('notes');
                      }}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent-teal-text)] underline cursor-pointer"
                    >
                      <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Open chapter</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onSelectDocument(doc);
                        onOpenStudyTab('cards');
                      }}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent-teal-text)] underline cursor-pointer"
                    >
                      <Layers className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Review cards</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Document Reading Resumption Quick Strip */}
      {documents.some((d) => artifactsByDoc[d.id]?.readingProgress) && (
        <div className="ll-card rounded-2xl p-6 space-y-3">
          <h2 className="font-display text-lg font-semibold flex items-center gap-2">
            <Activity className="w-5 h-5 text-[var(--accent-teal)]" aria-hidden="true" />
            <span>Continue Interrupted Lessons</span>
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {documents
              .filter((d) => artifactsByDoc[d.id]?.readingProgress)
              .map((doc) => {
                const prog = artifactsByDoc[doc.id]!.readingProgress!;
                return (
                  <button
                    key={doc.id}
                    type="button"
                    onClick={() => {
                      onSelectDocument(doc);
                      onOpenStudyTab('notes');
                    }}
                    className="p-4 rounded-xl bg-[var(--bg-callout)] border border-[var(--accent-teal)]/30 text-left hover:opacity-90 cursor-pointer"
                  >
                    <p className="font-semibold text-sm">{doc.title}</p>
                    <p className="text-xs text-[var(--text-secondary)] mt-0.5 tabular-nums">
                      Resume at Section {prog.blockIndex + 1} · {prog.language} ·{' '}
                      {new Date(prog.updatedAt).toLocaleString()}
                    </p>
                  </button>
                );
              })}
          </div>
        </div>
      )}
    </section>
  );
}
