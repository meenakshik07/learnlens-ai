import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  BookMarked,
  BookOpen,
  Download,
  FileText,
  Image as ImageIcon,
  ListTree,
  Loader2,
  Quote,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type {
  AccessibilityPreferences,
  DyslexiaSimplifiedResult,
  GlossaryConflict,
  LearningMode,
  NotesGenerationProgress,
  SimplifiedNotesResult,
  TargetLanguage,
  TranslatedSection,
  UploadedDocument,
} from '../types';
import {
  auditAndNormalizeTranslatedSections,
  buildGlossaryReviewRows,
  cleanHeadingTitle,
  formatGlossaryReviewCsv,
  formatSingleLanguageReviewerCsv,
} from '../../shared/indicTextQuality';
import {
  chunkTextIntoShortParagraphs,
  normalizeSentenceCase,
  splitTextByKeyTerms,
} from '../utils/dyslexiaText';
import { toFriendlyAiError } from '../utils/errorMessage';
import {
  downloadAccessibleNotesHtml,
  downloadStudyNotesPdf,
  preloadIndicPrintFonts,
} from '../utils/exportPdf';
import { extractDefinedKeyTerms, filterSectionKeyTerms } from '../utils/keyTerms';
import { getClientLanguageMeta } from '../utils/languages';
import { isNoteVerifiedForRange, isVerbatimExampleInPages } from '../utils/quoteVerify';
import { getHighlightPatterns, matchesNoteSearch } from '../utils/searchHighlight';
import { speakBrowserUtterance, stopBrowserUtterance } from '../utils/voice';
import { MathFormula } from './MathFormula';
import { ReviewBadgeBar } from './ReviewBadgeBar';
import { RichMathText } from './RichMathText';
import { VoiceMicButton } from './VoiceMicButton';

interface NotesTabProps {
  document: UploadedDocument;
  notes?: SimplifiedNotesResult;
  loading: boolean;
  progress?: NotesGenerationProgress;
  error: string | null;
  reviewed: boolean;
  pageRange: { start: number; end: number };
  learningMode?: LearningMode;
  narrowColumn?: boolean;
  sentenceHighlight?: boolean;
  accessibilityPrefs?: AccessibilityPreferences;
  targetLanguage?: TargetLanguage;
  translatedSections?: TranslatedSection[];
  translationReviewed?: boolean;
  translationGlossaryConflicts?: GlossaryConflict[];
  onOpenReadingComfort?: () => void;
  dyslexiaSimplified?: Partial<Record<'simplified' | 'beginner_examples', DyslexiaSimplifiedResult>>;
  onSaveDyslexiaSimplified?: (
    mode: 'simplified' | 'beginner_examples',
    result: DyslexiaSimplifiedResult
  ) => void;
  onOpenVocab?: (term: string, contextSentence?: string) => void;
  onOpenDiagram?: (pageNumber?: number) => void;
  onExplainMath?: (formula: string, contextText?: string) => void;
  onChangePageRange: (next: { start: number; end: number }) => void;
  onToggleReviewed: () => void;
  onGenerate: () => void;
  onGenerateRange: (range: { start: number; end: number }) => void;
  onGenerateNextSections: () => void;
}

type ReadingViewMode = 'original' | 'simplified' | 'beginner_examples';

function renderFollowAlongText(text: string, activeCharRange: { start: number; length: number } | null) {
  if (!activeCharRange || activeCharRange.start < 0 || activeCharRange.start >= text.length) {
    return text;
  }
  const start = activeCharRange.start;
  const end = Math.min(text.length, start + Math.max(1, activeCharRange.length));
  return (
    <>
      {text.slice(0, start)}
      <mark className="ll-word-highlight">{text.slice(start, end)}</mark>
      {text.slice(end)}
    </>
  );
}

function renderWithHighlightedKeyTerms(text: string, keyTerms: string[]) {
  const segments = splitTextByKeyTerms(text, keyTerms);
  if (segments.length === 0) return text;
  return segments.map((seg, idx) =>
    seg.isTerm ? (
      <mark key={idx} className="ll-dyslexia-term">
        {seg.text}
      </mark>
    ) : (
      <span key={idx}>{seg.text}</span>
    )
  );
}

interface DyslexiaChunkProps {
  chunkId: string;
  originalText: string;
  simplifiedText?: string;
  pageNumber: number;
  keyTerms: string[];
  isSpeaking: boolean;
  spokenCharRange: { start: number; length: number } | null;
  isSimplifying: boolean;
  simplifyError?: string | null;
  showOriginal: boolean;
  onToggleAudio: (id: string, text: string) => void;
  onSimplify: () => void;
  onToggleOriginal: () => void;
}

function DyslexiaParagraphChunk({
  chunkId,
  originalText,
  simplifiedText,
  pageNumber,
  keyTerms,
  isSpeaking,
  spokenCharRange,
  isSimplifying,
  simplifyError,
  showOriginal,
  onToggleAudio,
  onSimplify,
  onToggleOriginal,
}: DyslexiaChunkProps) {
  const showingSimplified = Boolean(simplifiedText && !showOriginal);
  const displayText = showingSimplified ? simplifiedText! : originalText;

  return (
    <div className="space-y-2 py-2 border-b border-[var(--border-subtle)]/70 last:border-b-0">
      <p className="ll-reading-surface text-[var(--text-primary)] text-left leading-relaxed">
        {isSpeaking && spokenCharRange
          ? renderFollowAlongText(displayText, spokenCharRange)
          : renderWithHighlightedKeyTerms(displayText, keyTerms)}
        {showingSimplified && (
          <span className="ml-2 text-xs font-semibold text-[var(--accent-teal-text)] tabular-nums">
            (p. {pageNumber})
          </span>
        )}
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => onToggleAudio(chunkId, displayText)}
          aria-pressed={isSpeaking}
          aria-label={
            isSpeaking
              ? `Stop reading paragraph from page ${pageNumber}`
              : `Read this paragraph aloud from page ${pageNumber}`
          }
          className={`inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1 text-xs font-semibold rounded-lg border cursor-pointer ${
            isSpeaking
              ? 'bg-[var(--accent-teal)] border-[var(--accent-teal)] text-white'
              : 'bg-[var(--bg-surface)] border-[var(--border-strong)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
          }`}
        >
          {isSpeaking ? (
            <Square className="w-3 h-3" aria-hidden="true" />
          ) : (
            <Volume2 className="w-3.5 h-3.5 text-[var(--accent-teal)]" aria-hidden="true" />
          )}
          <span>{isSpeaking ? 'Stop' : 'Read this aloud'}</span>
        </button>

        {simplifiedText ? (
          <button
            type="button"
            onClick={onToggleOriginal}
            className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1 text-xs font-semibold rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--accent-teal-text)] hover:bg-[var(--bg-subtle)] cursor-pointer"
          >
            <span>{showOriginal ? 'Show simplified' : 'Show original'}</span>
          </button>
        ) : (
          <button
            type="button"
            disabled={isSimplifying}
            onClick={onSimplify}
            aria-label={`Simplify this paragraph from page ${pageNumber}`}
            className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1 text-xs font-semibold rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--accent-teal-text)] hover:bg-[var(--bg-subtle)] disabled:opacity-55 cursor-pointer"
          >
            {isSimplifying ? (
              <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
            ) : (
              <Sparkles className="w-3 h-3" aria-hidden="true" />
            )}
            <span>{isSimplifying ? 'Simplifying...' : 'Simplify'}</span>
          </button>
        )}

        {showingSimplified && (
          <span className="text-xs font-medium text-[var(--text-secondary)]">
            Simplified wording · p. {pageNumber}
          </span>
        )}
      </div>

      {simplifyError && (
        <div
          role="alert"
          className="p-2.5 rounded-lg bg-[var(--danger-bg)] border border-[var(--danger-border)] text-xs text-[var(--danger-text)] flex flex-wrap items-center justify-between gap-2"
        >
          <span>{simplifyError}</span>
          <button
            type="button"
            onClick={onSimplify}
            className="inline-flex items-center gap-1 min-h-[32px] px-2.5 py-1 rounded-md bg-[var(--accent-teal)] text-white font-semibold cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" aria-hidden="true" />
            <span>Try again</span>
          </button>
        </div>
      )}
    </div>
  );
}

export function NotesTab({
  document,
  notes,
  loading,
  progress,
  error,
  reviewed,
  pageRange,
  learningMode = 'general',
  narrowColumn = false,
  sentenceHighlight = true,
  accessibilityPrefs,
  targetLanguage = 'en-IN',
  translatedSections,
  translationReviewed = false,
  translationGlossaryConflicts,
  onOpenReadingComfort,
  dyslexiaSimplified,
  onSaveDyslexiaSimplified,
  onOpenVocab,
  onOpenDiagram,
  onExplainMath,
  onChangePageRange,
  onToggleReviewed,
  onGenerate,
  onGenerateRange,
  onGenerateNextSections,
}: NotesTabProps) {
  const isDyslexiaMode = learningMode === 'dyslexia';
  const [questionQuery, setQuestionQuery] = useState('');
  const [inspectedPage, setInspectedPage] = useState<number | null>(null);
  const [readingView, setReadingView] = useState<ReadingViewMode>('original');
  const [simplifyingMode, setSimplifyingMode] = useState<ReadingViewMode | null>(null);
  const [simplifyError, setSimplifyError] = useState<string | null>(null);
  const [inlineSimplified, setInlineSimplified] = useState<Record<string, string>>({});
  const [inlineShowOriginal, setInlineShowOriginal] = useState<Record<string, boolean>>({});
  const [inlineSimplifyingId, setInlineSimplifyingId] = useState<string | null>(null);
  const [inlineSimplifyErrors, setInlineSimplifyErrors] = useState<Record<string, string | null>>({});

  // Real follow-along SpeechSynthesis tracking (via native onboundary, never faked)
  const [speakingSectionId, setSpeakingSectionId] = useState<string | null>(null);
  const [spokenCharRange, setSpokenCharRange] = useState<{ start: number; length: number } | null>(
    null
  );
  const [exportingPdf, setExportingPdf] = useState(false);
  const [pdfExportError, setPdfExportError] = useState<string | null>(null);
  const [pdfExportNotice, setPdfExportNotice] = useState<{
    text: string;
    tone: 'info' | 'warning';
  } | null>(null);

  useEffect(() => {
    return () => {
      stopBrowserUtterance();
    };
  }, [document.id]);

  useEffect(() => {
    void preloadIndicPrintFonts(targetLanguage);
  }, [targetLanguage]);

  const pageMap = useMemo(() => {
    const map = new Map<number, (typeof document.pages)[number]>();
    for (const p of document.pages) {
      map.set(p.pageNumber, p);
    }
    return map;
  }, [document.pages]);

  const displayRangeStart = notes?.rangeStart ?? pageRange.start;
  const displayRangeEnd = notes?.rangeEnd ?? pageRange.end;
  const totalDocPages = notes?.totalPages ?? document.pageCount;
  const generatedRangeLabel =
    displayRangeStart === displayRangeEnd
      ? `Page ${displayRangeStart} of ${totalDocPages}`
      : `Pages ${displayRangeStart}-${displayRangeEnd} of ${totalDocPages}`;

  const rangePages = useMemo(
    () =>
      document.pages.filter(
        (p) => p.pageNumber >= displayRangeStart && p.pageNumber <= displayRangeEnd
      ),
    [document.pages, displayRangeStart, displayRangeEnd]
  );

  const verifiedSections = useMemo(() => {
    if (!notes) return [];
    return notes.sections.filter((sec) =>
      isNoteVerifiedForRange(sec, pageMap, displayRangeStart, displayRangeEnd)
    );
  }, [notes, pageMap, displayRangeStart, displayRangeEnd]);

  const definedKeyTerms = useMemo(
    () => extractDefinedKeyTerms(verifiedSections, 12),
    [verifiedSections]
  );

  const highlightPatterns = useMemo(() => getHighlightPatterns(questionQuery), [questionQuery]);

  const filteredSections = useMemo(() => {
    if (!questionQuery.trim()) return verifiedSections;
    return verifiedSections.filter((sec) => matchesNoteSearch(sec, questionQuery));
  }, [verifiedSections, questionQuery]);

  const coveredEnd = notes?.rangeEnd ?? pageRange.end;
  const hasMorePages = coveredEnd < document.pageCount;
  const nextStart = Math.min(document.pageCount, coveredEnd + 1);
  const nextEnd = Math.min(document.pageCount, nextStart + 5);

  const progressText = useMemo(() => {
    if (!progress) return 'Building simplified notes strictly from your uploaded pages...';
    if (progress.totalChunks > 0) {
      return `Generated ${progress.completedChunks} of ${progress.totalChunks} sections`;
    }
    return progress.statusMessage || 'Preparing sections from selected pages...';
  }, [progress]);

  const progressPct =
    progress && progress.totalChunks > 0
      ? Math.min(100, Math.round((progress.completedChunks / progress.totalChunks) * 100))
      : 12;

  const switchReadingMode = async (mode: ReadingViewMode) => {
    setSimplifyError(null);
    setReadingView(mode);
    if (mode === 'original') return;
    if (dyslexiaSimplified?.[mode]) return;

    setSimplifyingMode(mode);
    try {
      const res = await fetch('/api/learning/dyslexia-simplify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          documentId: document.id,
          title: document.title,
          pages: document.pages,
          totalPages: document.pageCount,
          mode,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        result?: DyslexiaSimplifiedResult;
        error?: { message?: string };
      };
      if (!res.ok || !data.result) {
        throw new Error(data.error?.message || 'Could not simplify reading layout.');
      }
      onSaveDyslexiaSimplified?.(mode, data.result);
    } catch (err) {
      setSimplifyError(toFriendlyAiError(err));
    } finally {
      setSimplifyingMode(null);
    }
  };

  const simplifySingleParagraph = async (sectionId: string, title: string, text: string, pageNum: number) => {
    setInlineSimplifyingId(sectionId);
    setInlineSimplifyErrors((prev) => ({ ...prev, [sectionId]: null }));
    try {
      const res = await fetch('/api/learning/dyslexia-simplify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'simplified',
          passageTitle: title,
          passageText: text,
          pageNumber: pageNum,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        result?: DyslexiaSimplifiedResult;
        error?: { message?: string };
      };
      const first = data.result?.sections?.[0];
      if (!res.ok || !first) {
        throw new Error(data.error?.message || 'Could not simplify passage.');
      }
      setInlineSimplified((prev) => ({
        ...prev,
        [sectionId]: first.shortParagraphs.join(' '),
      }));
      setInlineShowOriginal((prev) => ({ ...prev, [sectionId]: false }));
    } catch (err) {
      setInlineSimplifyErrors((prev) => ({
        ...prev,
        [sectionId]: toFriendlyAiError(err),
      }));
    } finally {
      setInlineSimplifyingId(null);
    }
  };

  const toggleSectionAudio = (sectionId: string, textToRead: string) => {
    if (speakingSectionId === sectionId) {
      stopBrowserUtterance();
      setSpeakingSectionId(null);
      setSpokenCharRange(null);
      return;
    }
    stopBrowserUtterance();
    setSpeakingSectionId(sectionId);
    setSpokenCharRange(null);

    const res = speakBrowserUtterance({
      text: textToRead,
      lang: 'en-IN',
      allowCrossLocaleFallback: true,
      onBoundary: (charIndex, charLength) => {
        setSpokenCharRange({ start: charIndex, length: charLength });
      },
      onEnd: () => {
        setSpeakingSectionId(null);
        setSpokenCharRange(null);
      },
      onError: () => {
        setSpeakingSectionId(null);
        setSpokenCharRange(null);
      },
    });
    if (!res.started) {
      setSpeakingSectionId(null);
    }
  };

  const buildCurrentExportParams = () => {
    const langMeta = getClientLanguageMeta(targetLanguage);
    const exportSections = isDyslexiaMode
      ? verifiedSections.map((sec) => {
          const defChunks = chunkTextIntoShortParagraphs(sec.definition, 3);
          const resolvedDef = defChunks
            .map((chunk, cIdx) => {
              const cid = `${sec.id}-def-${cIdx}`;
              return inlineSimplified[cid] && !inlineShowOriginal[cid]
                ? inlineSimplified[cid]
                : chunk;
            })
            .join(' ');
          const exChunks = chunkTextIntoShortParagraphs(sec.example || '', 3);
          const resolvedEx = exChunks
            .map((chunk, cIdx) => {
              const cid = `${sec.id}-ex-${cIdx}`;
              return inlineSimplified[cid] && !inlineShowOriginal[cid]
                ? inlineSimplified[cid]
                : chunk;
            })
            .join(' ');
          return {
            ...sec,
            definition: resolvedDef || sec.definition,
            example: resolvedEx || sec.example,
          };
        })
      : verifiedSections;

    const activeDyslexiaList =
      readingView !== 'original' && dyslexiaSimplified?.[readingView]
        ? dyslexiaSimplified[readingView]!.sections
        : undefined;

    return {
      title: document.title,
      fileName: document.fileName,
      outline: notes?.outline,
      sections: exportSections,
      translatedSections: targetLanguage !== 'en-IN' ? translatedSections : undefined,
      simplifiedSections: targetLanguage === 'en-IN' ? activeDyslexiaList : undefined,
      dyslexiaMode: isDyslexiaMode,
      accessibilityPrefs: isDyslexiaMode ? accessibilityPrefs : undefined,
      targetLanguage,
      languageLabel: langMeta.name,
      translationReviewed,
      glossaryConflicts: targetLanguage !== 'en-IN' ? translationGlossaryConflicts : undefined,
    };
  };

  const handleDownloadPdf = async () => {
    if (!notes || verifiedSections.length === 0) {
      setPdfExportNotice(null);
      setPdfExportError('There are no study notes ready to export yet. Generate notes first, then try again.');
      return;
    }
    setPdfExportError(null);
    setPdfExportNotice(null);
    setExportingPdf(true);
    try {
      const result = await downloadStudyNotesPdf(buildCurrentExportParams());
      setPdfExportNotice({
        text: result.message,
        tone: result.mode === 'fallback_html' ? 'warning' : 'info',
      });
    } catch (err) {
      setPdfExportError(
        err instanceof Error
          ? err.message
          : 'Could not export the PDF for the selected language. Try again or use Accessible HTML.'
      );
    } finally {
      setExportingPdf(false);
    }
  };

  const handleDownloadHtml = () => {
    if (!notes || verifiedSections.length === 0) {
      setPdfExportNotice(null);
      setPdfExportError('There are no study notes ready to export yet. Generate notes first, then try again.');
      return;
    }
    setPdfExportError(null);
    setPdfExportNotice(null);
    try {
      const result = downloadAccessibleNotesHtml(buildCurrentExportParams());
      setPdfExportNotice({ text: result.message, tone: 'info' });
    } catch (err) {
      setPdfExportError(
        err instanceof Error
          ? err.message
          : 'Could not export the accessible HTML notes. Please try again.'
      );
    }
  };

  const triggerCsvDownload = (csv: string, suffix: string) => {
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const slug =
      (document.title || 'study-notes')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'study-notes';
    const a = window.document.createElement('a');
    a.href = url;
    a.download = `${slug}-${suffix}.csv`;
    window.document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const getGlossarySourceSections = (lang: string) => {
    const hasTranslationForLang = Boolean(
      lang !== 'en-IN' &&
        targetLanguage === lang &&
        translatedSections &&
        translatedSections.length > 0
    );
    return hasTranslationForLang
      ? auditAndNormalizeTranslatedSections(translatedSections!, lang).sections
      : verifiedSections.map((sec) => ({
          page: sec.page,
          englishTitle: sec.title,
          englishDefinition: sec.definition,
          englishKeyIdeas: sec.key_ideas,
          englishExample: sec.example,
        }));
  };

  const handleExportGlossaryCsv = () => {
    const activeLang = targetLanguage || 'en-IN';
    const rows = buildGlossaryReviewRows(getGlossarySourceSections(activeLang), activeLang);
    triggerCsvDownload(formatGlossaryReviewCsv(rows), `glossary-review-${activeLang}`);
  };

  const handleExportReviewerCsv = (reviewerLang: 'ta-IN' | 'ml-IN' | 'hi-IN') => {
    const csv = formatSingleLanguageReviewerCsv(
      getGlossarySourceSections(reviewerLang),
      reviewerLang
    );
    const label =
      reviewerLang === 'ta-IN'
        ? 'tamil-reviewer'
        : reviewerLang === 'ml-IN'
          ? 'malayalam-reviewer'
          : 'hindi-reviewer';
    triggerCsvDownload(csv, `glossary-${label}`);
  };

  const hasVisibleSections = verifiedSections.length > 0;

  if (loading && !hasVisibleSections) {
    return (
      <div className="ll-card rounded-2xl p-8 space-y-5" aria-busy="true">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-semibold text-[var(--text-primary)]">{progressText}</p>
          {progress && (
            <span className="text-xs font-medium text-[var(--text-secondary)] tabular-nums">
              pp. {progress.rangeStart}–{progress.rangeEnd}
            </span>
          )}
        </div>
        <div className="w-full h-2 bg-[var(--bg-subtle)] rounded-full overflow-hidden">
          <div
            className="h-full bg-[var(--accent-teal)] transition-all duration-200"
            style={{ width: `${progressPct}%` }}
          />
        </div>
        {progress?.isRateLimited && progress.statusMessage && (
          <div
            role="status"
            className="flex items-center gap-2 px-4 py-3 rounded-xl bg-[var(--warning-bg)] border border-[var(--warning-border)] text-sm font-medium text-[var(--warning-text)]"
          >
            <AlertTriangle className="w-4 h-4 text-[var(--warning-amber)] shrink-0" aria-hidden="true" />
            <span>{progress.statusMessage}</span>
          </div>
        )}
        <div className="ll-skeleton h-6 w-56" />
        <div className="ll-skeleton h-44 w-full" />
        <p className="text-sm text-[var(--text-secondary)]">
          Simplifying sections and keeping exact page references…
        </p>
      </div>
    );
  }

  if (error && !hasVisibleSections) {
    return (
      <div role="alert" className="ll-card rounded-2xl p-6 border-[var(--danger-border)] space-y-4">
        <div className="flex items-start gap-3 text-[var(--danger-text)]">
          <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <h2 className="font-display font-semibold text-lg">Could not generate simplified notes</h2>
            <p className="text-sm mt-1">{error}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onGenerate}
          className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 text-sm font-semibold text-white bg-[var(--accent-teal)] rounded-xl hover:bg-[var(--accent-teal-hover)] cursor-pointer"
        >
          <RefreshCw className="w-4 h-4" aria-hidden="true" />
          <span>Try again</span>
        </button>
      </div>
    );
  }

  if (!notes) {
    return (
      <div className="ll-card rounded-2xl p-10 text-center space-y-4">
        <BookOpen className="w-8 h-8 text-[var(--accent-teal)] mx-auto" aria-hidden="true" />
        <div className="max-w-lg mx-auto space-y-1.5">
          <h2 className="font-display text-xl font-semibold text-[var(--text-primary)]">
            Simplified study notes
          </h2>
          <p className="text-base text-[var(--text-secondary)]">
            Generate clear definitions, key ideas, examples, and formulas grounded strictly in your uploaded pages.
          </p>
        </div>
        <button
          type="button"
          onClick={onGenerate}
          className="inline-flex items-center gap-2 min-h-[44px] px-6 py-2.5 text-sm font-semibold text-white bg-[var(--accent-teal)] rounded-xl hover:bg-[var(--accent-teal-hover)] cursor-pointer"
        >
          Generate simplified notes
        </button>
      </div>
    );
  }

  const activeSourcePage = inspectedPage ? pageMap.get(inspectedPage) : null;
  const activeDyslexiaResult =
    readingView !== 'original' ? dyslexiaSimplified?.[readingView] : undefined;

  return (
    <div className="space-y-6">
      {loading && (
        <section aria-live="polite" className="ll-card rounded-2xl p-5 space-y-3 border-[var(--accent-teal)]/40">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-semibold text-[var(--text-primary)]">{progressText}</span>
            {progress && (
              <span className="text-xs font-medium text-[var(--text-secondary)] tabular-nums">
                Pages {progress.rangeStart}–{progress.rangeEnd}
              </span>
            )}
          </div>
          <div className="w-full h-2 bg-[var(--bg-subtle)] rounded-full overflow-hidden">
            <div
              className="h-full bg-[var(--accent-teal)] transition-all duration-200"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </section>
      )}

      {/* Toolbar & Accessibility Actions */}
      <div className="ll-card rounded-2xl p-6 space-y-5">
        <ReviewBadgeBar
          reviewed={reviewed}
          onToggle={onToggleReviewed}
          contextLabel={`${verifiedSections.length} section${verifiedSections.length === 1 ? '' : 's'} · ${generatedRangeLabel}`}
        />

        {/* Reading Simplicity Mode Switch + Utility Modals */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div
            role="group"
            aria-label="Reading explanation level"
            className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)]"
          >
            <button
              type="button"
              aria-pressed={readingView === 'original'}
              onClick={() => void switchReadingMode('original')}
              className={`min-h-[36px] px-3 py-1 text-xs sm:text-sm font-medium rounded-lg cursor-pointer ${
                readingView === 'original'
                  ? 'bg-[var(--accent-teal)] text-white shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Original Notes
            </button>
            <button
              type="button"
              aria-pressed={readingView === 'simplified'}
              onClick={() => void switchReadingMode('simplified')}
              className={`min-h-[36px] px-3 py-1 text-xs sm:text-sm font-medium rounded-lg cursor-pointer ${
                readingView === 'simplified'
                  ? 'bg-[var(--accent-teal)] text-white shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Simplified (Short)
            </button>
            <button
              type="button"
              aria-pressed={readingView === 'beginner_examples'}
              onClick={() => void switchReadingMode('beginner_examples')}
              className={`min-h-[36px] px-3 py-1 text-xs sm:text-sm font-medium rounded-lg cursor-pointer ${
                readingView === 'beginner_examples'
                  ? 'bg-[var(--accent-teal)] text-white shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Beginner + Examples
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onOpenVocab && (
              <button
                type="button"
                onClick={() => onOpenVocab('')}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] cursor-pointer"
              >
                <BookMarked className="w-3.5 h-3.5 text-[var(--accent-teal)]" aria-hidden="true" />
                <span>Vocabulary Helper</span>
              </button>
            )}

            {onOpenDiagram && (
              <button
                type="button"
                onClick={() => onOpenDiagram(displayRangeStart)}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] cursor-pointer"
              >
                <ImageIcon className="w-3.5 h-3.5 text-[var(--accent-teal)]" aria-hidden="true" />
                <span>Describe Diagram</span>
              </button>
            )}

            {isDyslexiaMode && onOpenReadingComfort && (
              <button
                type="button"
                onClick={onOpenReadingComfort}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--accent-teal)]" aria-hidden="true" />
                <span>Reading comfort</span>
              </button>
            )}

            <button
              type="button"
              disabled={exportingPdf || verifiedSections.length === 0}
              onClick={() => void handleDownloadPdf()}
              aria-label="Download notes as PDF"
              title="Download notes as tagged, accessible PDF"
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] disabled:opacity-50 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[var(--accent-teal)]" aria-hidden="true" />
              <span>
                {exportingPdf
                  ? 'Creating PDF...'
                  : isDyslexiaMode
                    ? 'Download notes as PDF'
                    : 'Download PDF'}
              </span>
            </button>

            <button
              type="button"
              disabled={verifiedSections.length === 0}
              onClick={handleDownloadHtml}
              aria-label="Download accessible HTML notes"
              title="Download accessible HTML notes for screen readers"
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] disabled:opacity-50 cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5 text-[var(--accent-teal)]" aria-hidden="true" />
              <span>Accessible HTML</span>
            </button>

            <button
              type="button"
              disabled={
                verifiedSections.length === 0 &&
                (!translatedSections || translatedSections.length === 0)
              }
              onClick={handleExportGlossaryCsv}
              aria-label="Export glossary for review as CSV"
              title="Download a UTF-8 CSV of every glossary entry used in this document for native-speaker review"
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] disabled:opacity-50 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[var(--accent-teal)]" aria-hidden="true" />
              <span>Export glossary for review</span>
            </button>

            <button
              type="button"
              disabled={
                verifiedSections.length === 0 &&
                (!translatedSections || translatedSections.length === 0)
              }
              onClick={() => handleExportReviewerCsv('ta-IN')}
              aria-label="Export Tamil glossary for reviewer as CSV"
              title="Download a UTF-8 CSV with only Tamil terms that need review or are approved"
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] disabled:opacity-50 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[var(--accent-teal)]" aria-hidden="true" />
              <span>Export for Tamil reviewer</span>
            </button>

            <button
              type="button"
              disabled={
                verifiedSections.length === 0 &&
                (!translatedSections || translatedSections.length === 0)
              }
              onClick={() => handleExportReviewerCsv('ml-IN')}
              aria-label="Export Malayalam glossary for reviewer as CSV"
              title="Download a UTF-8 CSV with only Malayalam terms that need review or are approved"
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] disabled:opacity-50 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[var(--accent-teal)]" aria-hidden="true" />
              <span>Export for Malayalam reviewer</span>
            </button>

            <button
              type="button"
              disabled={
                verifiedSections.length === 0 &&
                (!translatedSections || translatedSections.length === 0)
              }
              onClick={() => handleExportReviewerCsv('hi-IN')}
              aria-label="Export Hindi glossary for reviewer as CSV"
              title="Download a UTF-8 CSV with only Hindi terms that need review or are approved"
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] disabled:opacity-50 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[var(--accent-teal)]" aria-hidden="true" />
              <span>Export for Hindi reviewer</span>
            </button>
          </div>
        </div>

        {pdfExportNotice && (
          <div
            role={pdfExportNotice.tone === 'warning' ? 'alert' : 'status'}
            aria-live={pdfExportNotice.tone === 'warning' ? 'assertive' : 'polite'}
            className={`flex items-start justify-between gap-3 px-4 py-3 rounded-xl border text-sm ${
              pdfExportNotice.tone === 'warning'
                ? 'bg-[var(--warning-bg)] border-[var(--warning-border)] text-[var(--warning-text)]'
                : 'bg-[var(--bg-callout)] border-[var(--border-strong)] text-[var(--text-primary)]'
            }`}
          >
            <div className="flex items-start gap-2">
              {pdfExportNotice.tone === 'warning' && (
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              )}
              <span>{pdfExportNotice.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setPdfExportNotice(null)}
              aria-label="Dismiss PDF export notice"
              title="Dismiss notice"
              className="min-w-[28px] min-h-[28px] inline-flex items-center justify-center rounded-lg hover:bg-black/5 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        )}

        {pdfExportError && (
          <div
            role="alert"
            className="flex items-start justify-between gap-3 px-4 py-3 rounded-xl bg-[var(--danger-bg)] border border-[var(--danger-border)] text-sm text-[var(--danger-text)]"
          >
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{pdfExportError}</span>
            </div>
            <button
              type="button"
              onClick={() => setPdfExportError(null)}
              aria-label="Dismiss PDF export message"
              title="Dismiss message"
              className="min-w-[28px] min-h-[28px] inline-flex items-center justify-center rounded-lg hover:bg-black/5 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Search & Regenerate */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="flex-1 space-y-1.5">
            <label htmlFor="notes-voice-question" className="text-sm font-medium text-[var(--text-primary)] block">
              Search or ask a typed question about these notes
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="w-4 h-4 text-[var(--text-secondary)] absolute left-3.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  id="notes-voice-question"
                  type="search"
                  value={questionQuery}
                  onChange={(e) => setQuestionQuery(e.target.value)}
                  placeholder="Type or speak a term or question..."
                  className="w-full min-h-[44px] pl-10 pr-3 py-2 text-base rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)]"
                />
              </div>
              <VoiceMicButton label="Speak question" onTranscript={(spoken) => setQuestionQuery(spoken)} />
              {questionQuery && (
                <button
                  type="button"
                  onClick={() => setQuestionQuery('')}
                  className="min-h-[44px] px-4 py-2 text-sm font-medium bg-[var(--bg-subtle)] rounded-xl cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={onGenerate}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 text-sm font-medium text-[var(--text-primary)] bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-xl hover:bg-[var(--bg-subtle)] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Regenerate</span>
          </button>
        </div>

        {/* Page-range selector */}
        <div className="pt-4 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="notes-page-start" className="text-sm font-medium text-[var(--text-secondary)]">
              Page range:
            </label>
            <input
              id="notes-page-start"
              type="number"
              min={1}
              max={document.pageCount}
              value={pageRange.start}
              onChange={(e) => {
                const val = Math.max(1, Math.min(document.pageCount, Number(e.target.value) || 1));
                onChangePageRange({ start: val, end: Math.max(val, pageRange.end) });
              }}
              aria-label="Start page"
              className="w-20 min-h-[44px] px-3 py-1.5 text-sm font-medium text-center tabular-nums rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)]"
            />
            <span className="text-sm text-[var(--text-secondary)]">to</span>
            <input
              id="notes-page-end"
              type="number"
              min={pageRange.start}
              max={document.pageCount}
              value={pageRange.end}
              onChange={(e) => {
                const val = Math.max(
                  pageRange.start,
                  Math.min(document.pageCount, Number(e.target.value) || pageRange.start)
                );
                onChangePageRange({ start: pageRange.start, end: val });
              }}
              aria-label="End page"
              className="w-20 min-h-[44px] px-3 py-1.5 text-sm font-medium text-center tabular-nums rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)]"
            />
            <span className="text-xs text-[var(--text-secondary)] tabular-nums">of {document.pageCount}</span>
            <button
              type="button"
              disabled={loading}
              onClick={() => onGenerateRange(pageRange)}
              className="min-h-[44px] px-4 py-2 text-sm font-medium bg-[var(--bg-subtle)] border border-[var(--border-strong)] rounded-xl hover:border-[var(--accent-teal)] cursor-pointer"
            >
              Generate pages
            </button>
          </div>

          {hasMorePages && (
            <button
              type="button"
              disabled={loading}
              onClick={onGenerateNextSections}
              className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2 text-sm font-semibold text-white bg-[var(--accent-teal)] rounded-xl hover:bg-[var(--accent-teal-hover)] cursor-pointer"
            >
              <span>Generate next sections (pp. {nextStart}–{nextEnd})</span>
              <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Dyslexia / Simplified Reading Mode View */}
      {readingView !== 'original' && (
        <div
          className={`space-y-4 ${
            isDyslexiaMode
              ? 'll-dyslexia-notes'
              : narrowColumn
                ? 'll-narrow-column'
                : ''
          }`}
        >
          {simplifyingMode ? (
            <div className="ll-card rounded-2xl p-8 flex items-center gap-3" aria-busy="true">
              <Loader2 className="w-5 h-5 text-[var(--accent-teal)] animate-spin" aria-hidden="true" />
              <p className="text-sm font-medium">
                Rewriting chapter into short, calm sentences with {readingView === 'beginner_examples' ? 'everyday analogies and examples' : 'clear headings'}...
              </p>
            </div>
          ) : simplifyError ? (
            <div role="alert" className="ll-card rounded-2xl p-5 bg-[var(--danger-bg)] border border-[var(--danger-border)] text-[var(--danger-text)] text-sm space-y-3">
              <p>{simplifyError}</p>
              <button
                type="button"
                onClick={() => void switchReadingMode(readingView)}
                className="inline-flex items-center gap-2 min-h-[40px] px-4 py-2 text-sm font-semibold text-white bg-[var(--accent-teal)] rounded-xl hover:bg-[var(--accent-teal-hover)] cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" aria-hidden="true" />
                <span>Try again</span>
              </button>
            </div>
          ) : activeDyslexiaResult ? (
            activeDyslexiaResult.sections.map((dSec, idx) => {
              const readId = `dys-${dSec.id}`;
              const combinedText = `${dSec.heading}. ${dSec.shortParagraphs.join(' ')} ${dSec.practicalExample}`;
              const isPlaying = speakingSectionId === readId;
              const pageTerms = filterSectionKeyTerms(
                verifiedSections
                  .filter((v) => v.page === dSec.page)
                  .flatMap((v) => v.technical_terms || []),
                definedKeyTerms
              );

              return (
                <article
                  key={dSec.id}
                  className={`ll-card rounded-2xl p-6 space-y-4 border-l-4 border-l-[var(--accent-teal)] ${
                    sentenceHighlight ? 'll-sentence-focus' : ''
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-display text-xl font-semibold">
                      {idx + 1}. {isDyslexiaMode ? normalizeSentenceCase(cleanHeadingTitle(dSec.heading)) : cleanHeadingTitle(dSec.heading)}
                    </h2>
                    <div className="flex items-center gap-2">
                      <span className="px-2.5 py-0.5 rounded-full bg-[var(--bg-subtle)] text-xs font-semibold tabular-nums">
                        p. {dSec.page}
                      </span>
                      <button
                        type="button"
                        onClick={() => toggleSectionAudio(readId, combinedText)}
                        className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg bg-[var(--accent-teal)] text-white text-xs font-semibold cursor-pointer"
                      >
                        {isPlaying ? <Square className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                        <span>{isPlaying ? 'Stop' : 'Listen (Follow-Along)'}</span>
                      </button>
                    </div>
                  </div>

                  <div className="ll-reading-surface space-y-2 text-left">
                    {isDyslexiaMode ? (
                      dSec.shortParagraphs
                        .flatMap((p) => chunkTextIntoShortParagraphs(p, 3))
                        .map((chunk, pIdx) => {
                          const cid = `dys-${dSec.id}-p-${pIdx}`;
                          return (
                            <DyslexiaParagraphChunk
                              key={cid}
                              chunkId={cid}
                              originalText={chunk}
                              simplifiedText={inlineSimplified[cid]}
                              pageNumber={dSec.page}
                              keyTerms={pageTerms}
                              isSpeaking={speakingSectionId === cid}
                              spokenCharRange={speakingSectionId === cid ? spokenCharRange : null}
                              isSimplifying={inlineSimplifyingId === cid}
                              simplifyError={inlineSimplifyErrors[cid]}
                              showOriginal={Boolean(inlineShowOriginal[cid])}
                              onToggleAudio={toggleSectionAudio}
                              onSimplify={() =>
                                void simplifySingleParagraph(cid, dSec.heading, chunk, dSec.page)
                              }
                              onToggleOriginal={() =>
                                setInlineShowOriginal((prev) => ({ ...prev, [cid]: !prev[cid] }))
                              }
                            />
                          );
                        })
                    ) : isPlaying && spokenCharRange ? (
                      <p className="leading-relaxed">{renderFollowAlongText(combinedText, spokenCharRange)}</p>
                    ) : (
                      dSec.shortParagraphs.map((para, pIdx) => (
                        <p key={pIdx} className="leading-relaxed">
                          <RichMathText text={para} />
                        </p>
                      ))
                    )}
                  </div>

                  {dSec.practicalExample && (
                    <div className="p-4 rounded-xl bg-[var(--bg-callout)] border border-[var(--accent-teal)]/25 space-y-1.5">
                      <p
                        className={`text-xs font-semibold text-[var(--accent-teal-text)] ${
                          isDyslexiaMode ? '' : 'uppercase'
                        }`}
                      >
                        Everyday practical example
                      </p>
                      {isDyslexiaMode ? (
                        chunkTextIntoShortParagraphs(dSec.practicalExample, 3).map((chunk, eIdx) => {
                          const eid = `dys-${dSec.id}-ex-${eIdx}`;
                          return (
                            <DyslexiaParagraphChunk
                              key={eid}
                              chunkId={eid}
                              originalText={chunk}
                              simplifiedText={inlineSimplified[eid]}
                              pageNumber={dSec.page}
                              keyTerms={pageTerms}
                              isSpeaking={speakingSectionId === eid}
                              spokenCharRange={speakingSectionId === eid ? spokenCharRange : null}
                              isSimplifying={inlineSimplifyingId === eid}
                              simplifyError={inlineSimplifyErrors[eid]}
                              showOriginal={Boolean(inlineShowOriginal[eid])}
                              onToggleAudio={toggleSectionAudio}
                              onSimplify={() =>
                                void simplifySingleParagraph(eid, dSec.heading, chunk, dSec.page)
                              }
                              onToggleOriginal={() =>
                                setInlineShowOriginal((prev) => ({ ...prev, [eid]: !prev[eid] }))
                              }
                            />
                          );
                        })
                      ) : (
                        <p className="ll-reading-surface">{dSec.practicalExample}</p>
                      )}
                    </div>
                  )}

                  <p className="text-sm font-semibold text-[var(--accent-teal-text)]">
                    Key takeaway: {dSec.keyTakeaway}
                  </p>
                </article>
              );
            })
          ) : null}
        </div>
      )}

      {/* Chapter Outline */}
      {readingView === 'original' && notes.outline && notes.outline.length > 0 && (
        <section aria-label="Chapter outline" className="ll-card rounded-2xl p-6 space-y-3">
          <div className="flex items-center gap-2 text-[var(--text-primary)]">
            <ListTree className="w-4 h-4 text-[var(--accent-teal)] shrink-0" aria-hidden="true" />
            <h2 className="font-display text-lg font-semibold">Chapter outline</h2>
          </div>
          <ol className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {notes.outline.map((item, idx) => {
              const rangeText =
                item.pageStart === item.pageEnd ? `p. ${item.pageStart}` : `pp. ${item.pageStart}–${item.pageEnd}`;
              const isSelected = inspectedPage === item.pageStart;
              return (
                <li key={`${item.sectionNumber || idx}-${item.title}`}>
                  <button
                    type="button"
                    onClick={() =>
                      setInspectedPage((prev) => (prev === item.pageStart ? null : item.pageStart))
                    }
                    className={`w-full min-h-[44px] flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border text-left text-sm cursor-pointer ${
                      isSelected
                        ? 'bg-[var(--bg-callout)] border-[var(--accent-teal)]'
                        : 'bg-[var(--bg-subtle)]/60 border-[var(--border-subtle)] hover:border-[var(--accent-teal)]'
                    }`}
                  >
                    <span className="truncate font-medium">
                      {item.sectionNumber ? `${item.sectionNumber} ` : ''}
                      {item.title}
                    </span>
                    <span className="text-xs font-semibold text-[var(--accent-teal-text)] tabular-nums shrink-0">
                      {rangeText}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </section>
      )}

      {/* Curated Key Terms (Defined / Introduced Only, Max 12) */}
      {readingView === 'original' && definedKeyTerms.length > 0 && (
        <section aria-label="Key terms" className="ll-card rounded-2xl p-6 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[var(--text-primary)]">
              <BookMarked className="w-4 h-4 text-[var(--accent-teal)] shrink-0" aria-hidden="true" />
              <h2 className="font-display text-lg font-semibold">Key terms</h2>
            </div>
            <span className="text-xs font-medium text-[var(--text-secondary)]">
              Defined in {generatedRangeLabel} (max 12)
            </span>
          </div>
          <ul className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
            {definedKeyTerms.map((item) => (
              <li key={item.term}>
                {onOpenVocab ? (
                  <button
                    type="button"
                    onClick={() => {
                      const defSec = verifiedSections.find((s) => s.page === item.page);
                      onOpenVocab(item.term, defSec?.definition);
                    }}
                    className={`w-full min-h-[40px] flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-left text-sm cursor-pointer ${
                      isDyslexiaMode
                        ? 'bg-[var(--dyslexia-term-bg)] border-[var(--border-strong)] text-[var(--text-primary)] font-semibold'
                        : 'bg-[var(--bg-subtle)]/60 border-[var(--border-subtle)] hover:border-[var(--accent-teal)] text-[var(--text-primary)] font-medium'
                    }`}
                  >
                    <span className="truncate">{item.term}</span>
                    <span className="text-xs font-semibold text-[var(--accent-teal-text)] tabular-nums shrink-0">
                      p. {item.page}
                    </span>
                  </button>
                ) : (
                  <div className="min-h-[40px] flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 text-sm">
                    <span className="truncate font-medium">{item.term}</span>
                    <span className="text-xs font-semibold text-[var(--accent-teal-text)] tabular-nums shrink-0">
                      p. {item.page}
                    </span>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Original Verified Notes View */}
      {readingView === 'original' && (
        notes.insufficientContext || verifiedSections.length === 0 ? (
          <div className="ll-card rounded-2xl p-6 border-[var(--warning-border)] bg-[var(--warning-bg)] flex items-start gap-3 text-[var(--warning-text)]">
            <AlertTriangle className="w-5 h-5 text-[var(--warning-amber)] shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <p className="font-semibold">Not enough verified information in {generatedRangeLabel}</p>
              <p className="text-sm mt-1">
                {notes.notice || 'Try selecting another page range or adding a manual diagram description in Source pages.'}
              </p>
            </div>
          </div>
        ) : filteredSections.length === 0 ? (
          <div className="ll-card rounded-2xl p-8 text-center space-y-2">
            <p className="text-base font-semibold text-[var(--text-primary)]">
              No sections matched &ldquo;{questionQuery}&rdquo;
            </p>
            <p className="text-sm text-[var(--text-secondary)]">Try another keyword or clear the search filter.</p>
          </div>
        ) : (
          <div
            className={`space-y-4 ${
              isDyslexiaMode
                ? 'll-dyslexia-notes'
                : narrowColumn
                  ? 'll-narrow-column'
                  : ''
            }`}
          >
            <p className="text-sm font-medium text-[var(--text-secondary)] tabular-nums">
              {questionQuery.trim()
                ? `${generatedRangeLabel} · ${filteredSections.length} of ${verifiedSections.length} matching`
                : `${generatedRangeLabel} · ${filteredSections.length} verified ${filteredSections.length === 1 ? 'note' : 'notes'}`}
            </p>

            <div className={`grid gap-6 items-start ${activeSourcePage ? 'grid-cols-1 xl:grid-cols-12' : 'grid-cols-1'}`}>
              <div className={`${activeSourcePage ? 'xl:col-span-7' : ''} space-y-5`}>
                {filteredSections.map((sec, idx) => {
                  const sourcePage = pageMap.get(sec.page);
                  const isPageOpen = inspectedPage === sec.page;
                  const pageLabel = `p. ${sec.page}`;
                  const isSpeaking = speakingSectionId === sec.id;
                  const plainTextForSpeech = inlineSimplified[sec.id] || sec.definition;
                  const defChunks = isDyslexiaMode
                    ? chunkTextIntoShortParagraphs(sec.definition, 3)
                    : [];
                  const exampleChunks = isDyslexiaMode
                    ? chunkTextIntoShortParagraphs(sec.example || '', 3)
                    : [];

                  return (
                    <article
                      key={sec.id}
                      className={`ll-card rounded-2xl border-l-4 border-l-[var(--accent-teal)] p-6 space-y-5 ${
                        sentenceHighlight ? 'll-sentence-focus' : ''
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <h2 className="font-display text-xl font-semibold text-[var(--text-primary)]">
                          {idx + 1}.{' '}
                          <RichMathText
                            text={isDyslexiaMode ? normalizeSentenceCase(cleanHeadingTitle(sec.title)) : cleanHeadingTitle(sec.title)}
                            highlightPatterns={highlightPatterns}
                          />
                        </h2>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {!isDyslexiaMode && (
                            <>
                              <button
                                type="button"
                                onClick={() => toggleSectionAudio(sec.id, `${sec.title}. ${plainTextForSpeech}`)}
                                aria-label={isSpeaking ? `Stop reading ${sec.title}` : `Read ${sec.title} aloud`}
                                className={`inline-flex items-center gap-1 min-h-[36px] px-3 py-1 text-xs font-semibold rounded-full border cursor-pointer ${
                                  isSpeaking
                                    ? 'bg-[var(--accent-teal)] border-[var(--accent-teal)] text-white'
                                    : 'bg-[var(--bg-surface)] border-[var(--border-strong)] text-[var(--text-primary)]'
                                }`}
                              >
                                {isSpeaking ? <Square className="w-3 h-3" /> : <Volume2 className="w-3.5 h-3.5 text-[var(--accent-teal)]" />}
                                <span>{isSpeaking ? 'Stop' : 'Listen'}</span>
                              </button>

                              <button
                                type="button"
                                disabled={inlineSimplifyingId === sec.id}
                                onClick={() =>
                                  void simplifySingleParagraph(sec.id, sec.title, sec.definition, sec.page)
                                }
                                className="inline-flex items-center gap-1 min-h-[36px] px-3 py-1 text-xs font-semibold rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--accent-teal-text)] cursor-pointer"
                              >
                                <Sparkles className="w-3 h-3" aria-hidden="true" />
                                <span>
                                  {inlineSimplifyingId === sec.id ? 'Simplifying...' : 'Simpler'}
                                </span>
                              </button>
                            </>
                          )}

                          <button
                            type="button"
                            onClick={() =>
                              setInspectedPage((prev) => (prev === sec.page ? null : sec.page))
                            }
                            aria-pressed={isPageOpen}
                            className={`inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1 text-xs font-semibold rounded-full border tabular-nums cursor-pointer ${
                              isPageOpen
                                ? 'bg-[var(--accent-teal)] border-[var(--accent-teal)] text-white'
                                : 'bg-[var(--bg-subtle)] border-[var(--border-subtle)] text-[var(--accent-teal-text)]'
                            }`}
                          >
                            <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{pageLabel}</span>
                          </button>
                        </div>
                      </div>

                      {/* Definition callout: chunked <=3 sentences with highlighted key terms in Dyslexia mode */}
                      <div className="rounded-xl bg-[var(--bg-callout)] border border-[var(--accent-teal)]/25 p-4">
                        <p
                          className={`text-xs font-semibold text-[var(--accent-teal-text)] mb-1 ${
                            isDyslexiaMode ? '' : 'uppercase tracking-wider'
                          }`}
                        >
                          {inlineSimplified[sec.id] ? 'Plain-language definition' : 'Definition'}
                        </p>
                        {isDyslexiaMode ? (
                          <div className="space-y-1">
                            {defChunks.map((chunk, cIdx) => {
                              const cid = `${sec.id}-def-${cIdx}`;
                              return (
                                <DyslexiaParagraphChunk
                                  key={cid}
                                  chunkId={cid}
                                  originalText={chunk}
                                  simplifiedText={inlineSimplified[cid]}
                                  pageNumber={sec.page}
                                  keyTerms={filterSectionKeyTerms(sec.technical_terms, definedKeyTerms)}
                                  isSpeaking={speakingSectionId === cid}
                                  spokenCharRange={speakingSectionId === cid ? spokenCharRange : null}
                                  isSimplifying={inlineSimplifyingId === cid}
                                  simplifyError={inlineSimplifyErrors[cid]}
                                  showOriginal={Boolean(inlineShowOriginal[cid])}
                                  onToggleAudio={toggleSectionAudio}
                                  onSimplify={() =>
                                    void simplifySingleParagraph(cid, sec.title, chunk, sec.page)
                                  }
                                  onToggleOriginal={() =>
                                    setInlineShowOriginal((prev) => ({
                                      ...prev,
                                      [cid]: !prev[cid],
                                    }))
                                  }
                                />
                              );
                            })}
                          </div>
                        ) : (
                          <>
                            <p className="ll-reading-surface text-[var(--text-primary)] text-left">
                              {isSpeaking && spokenCharRange ? (
                                renderFollowAlongText(`${sec.title}. ${plainTextForSpeech}`, spokenCharRange)
                              ) : (
                                <RichMathText text={plainTextForSpeech} highlightPatterns={highlightPatterns} />
                              )}
                            </p>
                            {inlineSimplifyErrors[sec.id] && (
                              <div role="alert" className="mt-3 p-3 rounded-lg bg-[var(--danger-bg)] border border-[var(--danger-border)] text-xs text-[var(--danger-text)] flex flex-wrap items-center justify-between gap-2">
                                <span>{inlineSimplifyErrors[sec.id]}</span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void simplifySingleParagraph(sec.id, sec.title, sec.definition, sec.page)
                                  }
                                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[var(--accent-teal)] text-white font-semibold cursor-pointer"
                                >
                                  <RefreshCw className="w-3 h-3" aria-hidden="true" />
                                  <span>Try again</span>
                                </button>
                              </div>
                            )}
                          </>
                        )}
                      </div>

                      {sec.key_ideas.length > 0 && (
                        <div className="space-y-2">
                          <h3
                            className={`text-xs font-semibold text-[var(--text-secondary)] ${
                              isDyslexiaMode ? '' : 'uppercase tracking-wider'
                            }`}
                          >
                            Key ideas
                          </h3>
                          {isDyslexiaMode ? (
                            <div className="space-y-2">
                              {sec.key_ideas.map((idea, i) => (
                                <div
                                  key={i}
                                  className="p-3 rounded-xl bg-[var(--bg-subtle)]/75 border border-[var(--border-subtle)]"
                                >
                                  <DyslexiaParagraphChunk
                                    chunkId={`${sec.id}-idea-${i}`}
                                    originalText={idea}
                                    simplifiedText={inlineSimplified[`${sec.id}-idea-${i}`]}
                                    pageNumber={sec.page}
                                    keyTerms={filterSectionKeyTerms(sec.technical_terms, definedKeyTerms)}
                                    isSpeaking={speakingSectionId === `${sec.id}-idea-${i}`}
                                    spokenCharRange={
                                      speakingSectionId === `${sec.id}-idea-${i}` ? spokenCharRange : null
                                    }
                                    isSimplifying={inlineSimplifyingId === `${sec.id}-idea-${i}`}
                                    simplifyError={inlineSimplifyErrors[`${sec.id}-idea-${i}`]}
                                    showOriginal={Boolean(inlineShowOriginal[`${sec.id}-idea-${i}`])}
                                    onToggleAudio={toggleSectionAudio}
                                    onSimplify={() =>
                                      void simplifySingleParagraph(
                                        `${sec.id}-idea-${i}`,
                                        sec.title,
                                        idea,
                                        sec.page
                                      )
                                    }
                                    onToggleOriginal={() =>
                                      setInlineShowOriginal((prev) => ({
                                        ...prev,
                                        [`${sec.id}-idea-${i}`]: !prev[`${sec.id}-idea-${i}`],
                                      }))
                                    }
                                  />
                                </div>
                              ))}
                            </div>
                          ) : (
                            <div className="flex flex-wrap gap-2">
                              {sec.key_ideas.map((idea, i) => (
                                <span
                                  key={i}
                                  className="inline-block px-3 py-1.5 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-sm leading-snug"
                                >
                                  <RichMathText text={idea} highlightPatterns={highlightPatterns} />
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      {filterSectionKeyTerms(sec.technical_terms, definedKeyTerms).length > 0 && onOpenVocab && (
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`text-xs font-semibold text-[var(--text-secondary)] ${
                              isDyslexiaMode ? '' : 'uppercase tracking-wider'
                            }`}
                          >
                            Terms:
                          </span>
                          {filterSectionKeyTerms(sec.technical_terms, definedKeyTerms).slice(0, 6).map((term) => (
                            <button
                              key={term}
                              type="button"
                              onClick={() => onOpenVocab(term, sec.definition)}
                              className={`px-2.5 py-1 rounded-lg border text-xs font-semibold cursor-pointer ${
                                isDyslexiaMode
                                  ? 'bg-[var(--dyslexia-term-bg)] border-[var(--border-strong)] text-[var(--text-primary)]'
                                  : 'bg-[var(--bg-surface)] border-[var(--border-strong)] hover:border-[var(--accent-teal)] text-[var(--accent-teal-text)] font-medium'
                              }`}
                            >
                              {term}
                            </button>
                          ))}
                        </div>
                      )}

                      <div className="space-y-1">
                        <h3
                          className={`text-xs font-semibold text-[var(--text-secondary)] ${
                            isDyslexiaMode ? '' : 'uppercase tracking-wider'
                          }`}
                        >
                          {isVerbatimExampleInPages(sec.example, rangePages) ? 'Source example' : 'Illustration'}
                        </h3>
                        {isDyslexiaMode ? (
                          <div className="space-y-1">
                            {exampleChunks.map((chunk, eIdx) => {
                              const eid = `${sec.id}-ex-${eIdx}`;
                              return (
                                <DyslexiaParagraphChunk
                                  key={eid}
                                  chunkId={eid}
                                  originalText={chunk}
                                  simplifiedText={inlineSimplified[eid]}
                                  pageNumber={sec.page}
                                  keyTerms={filterSectionKeyTerms(sec.technical_terms, definedKeyTerms)}
                                  isSpeaking={speakingSectionId === eid}
                                  spokenCharRange={speakingSectionId === eid ? spokenCharRange : null}
                                  isSimplifying={inlineSimplifyingId === eid}
                                  simplifyError={inlineSimplifyErrors[eid]}
                                  showOriginal={Boolean(inlineShowOriginal[eid])}
                                  onToggleAudio={toggleSectionAudio}
                                  onSimplify={() =>
                                    void simplifySingleParagraph(eid, sec.title, chunk, sec.page)
                                  }
                                  onToggleOriginal={() =>
                                    setInlineShowOriginal((prev) => ({
                                      ...prev,
                                      [eid]: !prev[eid],
                                    }))
                                  }
                                />
                              );
                            })}
                          </div>
                        ) : (
                          <p className="ll-reading-surface text-[var(--text-primary)] text-left">
                            <RichMathText text={sec.example} highlightPatterns={highlightPatterns} />
                          </p>
                        )}
                      </div>

                      {sec.equations.length > 0 && (
                        <div className="space-y-2">
                          <h3
                            className={`text-xs font-semibold text-[var(--text-secondary)] ${
                              isDyslexiaMode ? '' : 'uppercase tracking-wider'
                            }`}
                          >
                            Formulas
                          </h3>
                          <div className="space-y-2">
                            {sec.equations.map((eq, i) => (
                              <MathFormula
                                key={i}
                                formula={eq}
                                targetLanguage={targetLanguage}
                                onExplain={
                                  onExplainMath ? (f) => onExplainMath(f, sec.definition) : undefined
                                }
                              />
                            ))}
                          </div>
                        </div>
                      )}

                      {sec.supportingQuote && (
                        <div className="pt-3 border-t border-[var(--border-subtle)] flex items-start gap-2.5 text-sm text-[var(--text-secondary)]">
                          <Quote className="w-4 h-4 text-[var(--accent-teal)] shrink-0 mt-0.5" aria-hidden="true" />
                          <p className="leading-relaxed text-left">
                            <span
                              className={`${
                                isDyslexiaMode ? 'not-italic' : 'italic'
                              } text-[var(--text-primary)]`}
                            >
                              &ldquo;<RichMathText text={sec.supportingQuote} highlightPatterns={highlightPatterns} />&rdquo;
                            </span>{' '}
                            <span className="tabular-nums text-xs">(verified on p. {sec.page})</span>
                          </p>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>

              {activeSourcePage && (
                <aside
                  aria-label={`Source Page ${activeSourcePage.pageNumber}`}
                  className="xl:col-span-5 xl:sticky xl:top-24 ll-card rounded-2xl p-6 space-y-4"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
                    <div>
                      <h2 className="font-display text-lg font-semibold tabular-nums">
                        Source: Page {activeSourcePage.pageNumber}
                      </h2>
                      <p className="text-xs text-[var(--text-secondary)]">Original extracted textbook passage</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setInspectedPage(null)}
                      aria-label="Close source page side panel"
                      title="Close source page side panel"
                      className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-lg border border-[var(--border-subtle)] cursor-pointer"
                    >
                      <X className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                  <div className="text-[15px] leading-[1.7] whitespace-pre-wrap bg-[var(--bg-subtle)] border border-[var(--border-subtle)] rounded-xl p-4 max-h-[60vh] overflow-y-auto">
                    <RichMathText text={activeSourcePage.text} highlightPatterns={highlightPatterns} />
                  </div>
                </aside>
              )}
            </div>
          </div>
        )
      )}
    </div>
  );
}
