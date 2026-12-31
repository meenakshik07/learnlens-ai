import {
  AlertCircle,
  Bookmark,
  BookmarkCheck,
  Info,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Volume2,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type {
  AudioResult,
  AudioSectionItem,
  BlindWalkthroughCommand,
  DiagramAnalysisResult,
  DisplayLanguage,
  MathExplanationResult,
  ReadingProgressState,
  SavedAudioLesson,
  TargetLanguage,
  UploadedDocument,
} from '../types';
import { getClientLanguageMeta } from '../utils/languages';
import { setExternalSpeechActive } from '../utils/voiceAssistantClient';
import { ReviewBadgeBar } from './ReviewBadgeBar';
import { TextbookReaderPanel } from './TextbookReaderPanel';

interface ListenTabProps {
  document: UploadedDocument;
  displayLanguage: DisplayLanguage;
  targetLanguage: TargetLanguage;
  pace: number;
  speaker: string;
  readingProgress?: ReadingProgressState;
  savedLessons: SavedAudioLesson[];
  mathExplanations?: Record<string, MathExplanationResult>;
  diagramAnalyses?: Record<number, DiagramAnalysisResult>;
  blindMode?: boolean;
  walkthroughCommand?: BlindWalkthroughCommand;
  onSaveProgress: (progress: ReadingProgressState) => void;
  onSaveAudioLesson: (lesson: SavedAudioLesson) => void;
  onSaveMathExplanation?: (expressionKey: string, explanation: MathExplanationResult) => void;
  onSaveDiagramAnalysis?: (pageNumber: number, analysis: DiagramAnalysisResult) => void;
  onSpokenUtterance?: (text: string, kind?: 'walkthrough' | 'system' | 'error' | 'command') => void;
  onChangePace: (pace: number) => void;
  audio?: AudioResult;
  loading: boolean;
  error: string | null;
  generatingProgress?: { completed: number; total: number; statusMessage?: string | null };
  autoPlaySignal?: number;
  reviewed: boolean;
  onToggleReviewed: () => void;
  onGenerateAll: () => void;
  onActiveSectionChange?: (info: {
    index: number;
    total: number;
    pageNumber: number;
    label: string;
    text: string;
  }) => void;
}

const SPEED_OPTIONS = [0.85, 1.0, 1.15, 1.25];

export function ListenTab({
  document,
  displayLanguage,
  targetLanguage,
  pace,
  speaker,
  readingProgress,
  savedLessons,
  mathExplanations,
  diagramAnalyses,
  blindMode = false,
  walkthroughCommand,
  onSaveProgress,
  onSaveAudioLesson,
  onSaveMathExplanation,
  onSaveDiagramAnalysis,
  onSpokenUtterance,
  onChangePace,
  audio,
  loading,
  error,
  generatingProgress,
  autoPlaySignal = 0,
  reviewed,
  onToggleReviewed,
  onGenerateAll,
  onActiveSectionChange,
}: ListenTabProps) {
  const langMeta = getClientLanguageMeta(targetLanguage);
  const langName = `${langMeta.name} (${langMeta.nativeName})`;
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioListRef = useRef<AudioSectionItem[]>([]);
  const waitingNextSectionIdxRef = useRef<number | null>(null);
  const pendingAutoPlayRef = useRef(false);
  const lastAutoPlaySignalRef = useRef(autoPlaySignal);
  const [activeSectionId, setActiveSectionId] = useState<string | null>(null);
  const [activeChunkIndex, setActiveChunkIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [playbackSpeed, setPlaybackSpeed] = useState(pace || 1.0);

  audioListRef.current = audio?.sections || [];

  const stopAudio = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.onended = null;
      audioRef.current.onerror = null;
      audioRef.current = null;
    }
    waitingNextSectionIdxRef.current = null;
    setIsPlaying(false);
  };

  useEffect(() => {
    setExternalSpeechActive('listen-tab', isPlaying);
    return () => setExternalSpeechActive('listen-tab', false);
  }, [isPlaying]);

  useEffect(() => {
    return () => {
      stopAudio();
      setActiveSectionId(null);
      setActiveChunkIndex(0);
      setPlaybackError(null);
      pendingAutoPlayRef.current = false;
    };
  }, [targetLanguage, audio?.documentId]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackSpeed;
    }
  }, [playbackSpeed]);

  const playSectionChunk = (section: AudioSectionItem, chunkIdx: number) => {
    setPlaybackError(null);
    const chunkBase64 = section.audioChunks[chunkIdx];
    if (!chunkBase64) {
      stopAudio();
      setActiveChunkIndex(0);
      return;
    }

    stopAudio();

    const player = new Audio(`data:${section.mimeType || 'audio/wav'};base64,${chunkBase64}`);
    player.playbackRate = playbackSpeed;
    audioRef.current = player;
    setActiveSectionId(section.sectionId);
    setActiveChunkIndex(chunkIdx);

    player.onended = () => {
      if (chunkIdx + 1 < section.audioChunks.length) {
        playSectionChunk(section, chunkIdx + 1);
        return;
      }
      const list = audioListRef.current;
      const curIdx = list.findIndex((s) => s.sectionId === section.sectionId);
      const nextSection = curIdx >= 0 ? list[curIdx + 1] : undefined;
      if (nextSection && nextSection.audioChunks.length > 0) {
        playSectionChunk(nextSection, 0);
      } else if (loading && curIdx >= 0) {
        // Next section is still generating in the background; continue automatically once it arrives
        waitingNextSectionIdxRef.current = curIdx + 1;
        setIsPlaying(false);
        setActiveChunkIndex(0);
      } else {
        setIsPlaying(false);
        setActiveChunkIndex(0);
      }
    };

    player.onerror = () => {
      setIsPlaying(false);
      setPlaybackError('Could not decode audio clip in this browser.');
    };

    void player
      .play()
      .then(() => {
        setIsPlaying(true);
      })
      .catch(() => {
        setIsPlaying(false);
        setPlaybackError('Audio playback was blocked or interrupted. Click Play to retry.');
      });
  };

  // Trigger auto-playback of Section 1 as soon as it arrives after user clicks Generate/Retry
  useEffect(() => {
    if (autoPlaySignal !== lastAutoPlaySignalRef.current) {
      lastAutoPlaySignalRef.current = autoPlaySignal;
      pendingAutoPlayRef.current = true;
    }
  }, [autoPlaySignal]);

  useEffect(() => {
    const sections = audio?.sections || [];
    if (pendingAutoPlayRef.current && sections.length > 0 && sections[0].audioChunks.length > 0) {
      pendingAutoPlayRef.current = false;
      if (!isPlaying && !activeSectionId) {
        playSectionChunk(sections[0], 0);
      }
      return;
    }
    const waitIdx = waitingNextSectionIdxRef.current;
    if (waitIdx !== null && sections[waitIdx] && sections[waitIdx].audioChunks.length > 0) {
      waitingNextSectionIdxRef.current = null;
      playSectionChunk(sections[waitIdx], 0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audio?.sections.length, isPlaying, activeSectionId]);

  const handlePlayOrResume = (section: AudioSectionItem) => {
    if (activeSectionId === section.sectionId && audioRef.current) {
      if (isPlaying) {
        audioRef.current.pause();
        waitingNextSectionIdxRef.current = null;
        setIsPlaying(false);
      } else {
        audioRef.current.playbackRate = playbackSpeed;
        void audioRef.current
          .play()
          .then(() => setIsPlaying(true))
          .catch(() => {
            setIsPlaying(false);
            setPlaybackError('Audio playback was blocked or interrupted. Click Play to retry.');
          });
      }
      return;
    }
    playSectionChunk(section, 0);
  };

  const handleReplay = (section: AudioSectionItem) => {
    playSectionChunk(section, 0);
  };

  const currentSection =
    audio?.sections.find((s) => s.sectionId === activeSectionId) || audio?.sections[0] || null;
  const currentSectionIdx =
    audio && currentSection
      ? audio.sections.findIndex((s) => s.sectionId === currentSection.sectionId)
      : -1;
  const hasAnyReadyAudio = Boolean(audio && audio.sections.some((s) => s.audioChunks.length > 0));

  return (
    <div className="space-y-6 pb-28 md:pb-24">
      {/* Structured Complete Textbook Audio Reader (works immediately for every document & saves reading position + offline audio lessons) */}
      <TextbookReaderPanel
        document={document}
        language={targetLanguage}
        pace={pace}
        speaker={speaker}
        readingProgress={readingProgress}
        savedLessons={savedLessons}
        mathExplanations={mathExplanations}
        diagramAnalyses={diagramAnalyses}
        blindMode={blindMode}
        walkthroughCommand={walkthroughCommand}
        onSaveProgress={onSaveProgress}
        onSaveAudioLesson={onSaveAudioLesson}
        onSaveMathExplanation={onSaveMathExplanation}
        onSaveDiagramAnalysis={onSaveDiagramAnalysis}
        onSpokenUtterance={onSpokenUtterance}
        onChangePace={onChangePace}
        onActiveSectionChange={onActiveSectionChange}
      />

      {displayLanguage === 'en' ? (
        <div className="ll-card rounded-2xl p-8 text-center space-y-3">
          <Volume2 className="w-8 h-8 text-[var(--accent-teal)] mx-auto" aria-hidden="true" />
          <div className="max-w-lg mx-auto space-y-2">
            <h2 className="font-display text-xl font-semibold text-[var(--text-primary)]">
              Translated Section Narration
            </h2>
            <p className="text-base text-[var(--text-secondary)]">
              Use the <strong>Language</strong> selector in the top bar to switch to Tamil, Malayalam, or Hindi and generate translated audio lessons.
            </p>
          </div>
        </div>
      ) : loading && !hasAnyReadyAudio ? (
        <div className="ll-card p-8 space-y-4" aria-busy="true">
          <div className="ll-skeleton h-6 w-56" />
          <div className="ll-skeleton h-20 w-full" />
          <div className="ll-skeleton h-14 w-full" />
          <p className="text-sm text-[var(--text-secondary)]">
            {generatingProgress?.statusMessage ||
              `Preparing ${langName} narration in short study sections…`}
          </p>
        </div>
      ) : error && !hasAnyReadyAudio ? (
        <div role="alert" className="ll-card p-6 border-[var(--danger-border)] space-y-4">
          <div className="flex items-start gap-3 text-[var(--danger-text)]">
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <h2 className="font-semibold text-lg">Audio narration unavailable</h2>
              <p className="text-sm mt-1">{error}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onGenerateAll}
            className="ll-btn-primary"
          >
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
            <span>Retry audio generation</span>
          </button>
        </div>
      ) : !audio ? (
        <div className="ll-card rounded-2xl p-10 text-center space-y-4">
          <Volume2 className="w-8 h-8 text-[var(--accent-teal)] mx-auto" aria-hidden="true" />
          <div className="max-w-lg mx-auto space-y-1.5">
            <h2 className="font-display text-xl font-semibold text-[var(--text-primary)]">
              Listen to full notes in {langName}
            </h2>
            <p className="text-base text-[var(--text-secondary)]">
              Generate spoken audio for each translated section with play, pause, speed, replay, and offline saving.
            </p>
          </div>
          <button
            type="button"
            onClick={onGenerateAll}
            className="inline-flex items-center gap-2 min-h-[44px] px-6 py-2.5 text-sm font-semibold text-white bg-[var(--accent-teal)] rounded-xl hover:bg-[var(--accent-teal-hover)] cursor-pointer"
          >
            Generate {langMeta.name} audio
          </button>
        </div>
      ) : (
        <>
          <div className="ll-card rounded-2xl p-6 space-y-4">
            <ReviewBadgeBar
              reviewed={reviewed}
              onToggle={onToggleReviewed}
              contextLabel={`${langName} · Speaker: ${audio.speaker}`}
            />

            <div className="flex flex-wrap items-center justify-between gap-4">
              <p className="text-sm font-medium text-[var(--text-secondary)]">
                Audio language: <strong className="text-[var(--text-primary)]">{langName}</strong>
              </p>
              <button
                type="button"
                disabled={loading}
                onClick={() => {
                  stopAudio();
                  onGenerateAll();
                }}
                className="inline-flex items-center gap-2 min-h-[42px] px-4 py-2 text-sm font-medium rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] disabled:opacity-60 cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span>{loading ? 'Generating audio...' : error ? 'Retry audio generation' : 'Regenerate audio'}</span>
              </button>
            </div>

            {loading && generatingProgress && (
              <div
                role="status"
                aria-busy="true"
                className="flex items-center gap-2.5 p-3 rounded-xl bg-[var(--bg-callout)] border border-[var(--border-subtle)] text-xs text-[var(--accent-teal-text)]"
              >
                <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                <span>
                  {generatingProgress.statusMessage ||
                    `Generating audio (${generatingProgress.completed} of ${generatingProgress.total} sections ready)...`}
                </span>
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 p-3 rounded-xl bg-[var(--danger-bg)] border border-[var(--danger-border)] text-xs text-[var(--danger-text)]"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  {error} Previously completed sections remain ready to play below.
                </span>
              </div>
            )}

            {audio.fallbackNotice && (
              <div
                role="status"
                className="flex items-start gap-2 p-3 rounded-xl bg-[var(--warning-bg)] border border-[var(--warning-border)] text-xs text-[var(--warning-text)]"
              >
                <Info className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{audio.fallbackNotice}</span>
              </div>
            )}

            {playbackError && (
              <p role="alert" className="text-sm text-[var(--danger-text)] bg-[var(--danger-bg)] border border-[var(--danger-border)] rounded-xl px-4 py-3">
                {playbackError}
              </p>
            )}
          </div>

          <div className="space-y-4">
            {audio.sections.map((section, idx) => {
              const isCurrent = activeSectionId === section.sectionId;
              const currentPlaying = isCurrent && isPlaying;
              const isSaved = savedLessons.some(
                (l) => l.sectionId === section.sectionId && l.language === targetLanguage
              );

              return (
                <article
                  key={section.sectionId}
                  className={`ll-card rounded-2xl p-6 transition-all duration-150 ${
                    isCurrent ? 'border-l-4 border-l-[var(--accent-teal)]' : ''
                  }`}
                >
                  <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-6">
                    <div className="flex-1 space-y-2" lang={langMeta.bcp47}>
                      <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[var(--text-secondary)]">
                        <span className="font-semibold text-[var(--text-primary)] tabular-nums">
                          Section {idx + 1}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">p. {section.page}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">
                          {section.audioChunks.length} clip{section.audioChunks.length === 1 ? '' : 's'}
                        </span>
                      </div>
                      <h2 className="font-indic font-semibold text-[var(--text-primary)]">{section.title}</h2>
                      <p className="font-indic text-[var(--text-primary)]">{section.text}</p>
                    </div>

                    <div className="lg:w-64 shrink-0 flex flex-col gap-2.5 bg-[var(--bg-subtle)] border border-[var(--border-subtle)] rounded-xl p-4">
                      <span className="text-xs font-medium text-[var(--text-secondary)]">
                        {currentPlaying
                          ? `Playing clip ${activeChunkIndex + 1} of ${section.audioChunks.length}`
                          : isCurrent
                            ? 'Paused'
                            : 'Ready to play'}
                      </span>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={section.audioChunks.length === 0}
                          aria-pressed={currentPlaying}
                          aria-label={`${currentPlaying ? 'Pause' : isCurrent ? 'Resume' : 'Play'} ${section.title}`}
                          onClick={() => handlePlayOrResume(section)}
                          className="flex-1 inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 text-sm font-semibold text-white bg-[var(--accent-teal)] rounded-xl hover:bg-[var(--accent-teal-hover)] cursor-pointer"
                        >
                          {currentPlaying ? <Pause className="w-4 h-4" aria-hidden="true" /> : <Play className="w-4 h-4" aria-hidden="true" />}
                          <span>{currentPlaying ? 'Pause' : isCurrent ? 'Resume' : 'Play'}</span>
                        </button>

                        <button
                          type="button"
                          disabled={section.audioChunks.length === 0}
                          onClick={() => handleReplay(section)}
                          aria-label={`Replay ${section.title}`}
                          className="inline-flex items-center justify-center gap-1 min-h-[44px] px-3 py-2 text-sm font-medium bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-xl cursor-pointer"
                        >
                          <RotateCcw className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>

                      <button
                        type="button"
                        disabled={section.audioChunks.length === 0}
                        onClick={() =>
                          onSaveAudioLesson({
                            id: `saved-${document.id}-${section.sectionId}-${targetLanguage}`,
                            sectionId: section.sectionId,
                            title: `${document.title} · ${section.title}`,
                            language: targetLanguage,
                            text: section.text,
                            audioChunks: section.audioChunks,
                            mimeType: section.mimeType,
                            savedAt: new Date().toISOString(),
                          })
                        }
                        className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 text-xs font-semibold rounded-xl border border-[var(--accent-teal)] bg-[var(--bg-callout)] text-[var(--accent-teal-text)] cursor-pointer"
                      >
                        {isSaved ? <BookmarkCheck className="w-3.5 h-3.5" /> : <Bookmark className="w-3.5 h-3.5" />}
                        <span>{isSaved ? 'Saved Offline' : 'Save Audio Offline'}</span>
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>

          {currentSection && (
            <div
              role="region"
              aria-label="Audio mini-player"
              className="fixed bottom-16 md:bottom-4 left-1/2 -translate-x-1/2 z-30 w-[calc(100%-1.5rem)] max-w-4xl ll-card rounded-2xl px-4 py-3 border-[var(--border-strong)] shadow-lg"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <button
                    type="button"
                    disabled={currentSection.audioChunks.length === 0}
                    aria-pressed={isPlaying}
                    onClick={() => handlePlayOrResume(currentSection)}
                    aria-label={isPlaying ? 'Pause audio' : 'Play audio'}
                    className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl bg-[var(--accent-teal)] text-white cursor-pointer"
                  >
                    {isPlaying ? <Pause className="w-5 h-5" aria-hidden="true" /> : <Play className="w-5 h-5" aria-hidden="true" />}
                  </button>
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-[var(--text-secondary)] tabular-nums">
                      Section {currentSectionIdx + 1} of {audio.sections.length} · p. {currentSection.page}
                    </p>
                    <p className="text-sm font-semibold truncate" lang={langMeta.bcp47}>
                      {currentSection.title}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <select
                    aria-label="Playback speed"
                    value={String(playbackSpeed)}
                    onChange={(e) => setPlaybackSpeed(Number(e.target.value))}
                    className="min-h-[44px] rounded-[var(--radius-control)] border border-[var(--border-strong)] bg-[var(--bg-subtle)] px-3 py-2 text-sm font-medium tabular-nums cursor-pointer"
                  >
                    {SPEED_OPTIONS.map((sp) => (
                      <option key={sp} value={String(sp)}>
                        {sp}x
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
