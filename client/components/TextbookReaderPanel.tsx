import {
  Bookmark,
  BookmarkCheck,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Square,
  Volume2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  BlindWalkthroughCommand,
  DiagramAnalysisResult,
  MathExplanationResult,
  ReadingProgressState,
  SavedAudioLesson,
  TargetLanguage,
  UploadedDocument,
} from '../types';
import { getClientLanguageMeta } from '../utils/languages';
import { buildAccessibleMathLabel } from '../utils/mathFormat';
import {
  speakBrowserUtterance,
  splitSpokenSentences,
  stopBrowserUtterance,
} from '../utils/voice';
import { setExternalSpeechActive } from '../utils/voiceAssistantClient';

export interface StructuredReadingBlock {
  id: string;
  kind: 'title' | 'heading' | 'paragraph' | 'list' | 'table' | 'math' | 'diagram' | 'footnote';
  pageNumber: number;
  displayLabel: string;
  spokenText: string;
  rawText: string;
  isAiDescription?: boolean;
  aiExplanationText?: string;
}

interface TextbookReaderPanelProps {
  document: UploadedDocument;
  language: TargetLanguage;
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
  onActiveSectionChange?: (info: {
    index: number;
    total: number;
    pageNumber: number;
    label: string;
    text: string;
  }) => void;
}

const SYMBOL_MEANING_HINTS: Array<{ pattern: RegExp; note: string }> = [
  { pattern: /\bF\b/, note: 'F represents force' },
  { pattern: /\bq_?1\b|\bq1\b/, note: 'q 1 represents the first electric charge' },
  { pattern: /\bq_?2\b|\bq2\b/, note: 'q 2 represents the second electric charge' },
  { pattern: /\bq\b/, note: 'q represents electric charge' },
  { pattern: /\br\b/, note: 'r represents separation distance' },
  { pattern: /ε₀|epsilon_0|\\varepsilon_0/i, note: 'epsilon zero represents permittivity of free space' },
  { pattern: /\bE\b/, note: 'E represents electric field or energy' },
  { pattern: /\bV\b/, note: 'V represents electric potential or voltage' },
  { pattern: /\bI\b/, note: 'I represents electric current' },
  { pattern: /\bR\b/, note: 'R represents electrical resistance' },
  { pattern: /\bm\b/, note: 'm represents mass' },
  { pattern: /\ba\b/, note: 'a represents acceleration' },
  { pattern: /\bc\b/, note: 'c represents the speed of light' },
];

export function describeEquationInWords(rawExpr: string): string {
  const verbalized = buildAccessibleMathLabel(rawExpr);
  const symbolHints = SYMBOL_MEANING_HINTS.filter((h) => h.pattern.test(rawExpr))
    .slice(0, 4)
    .map((h) => h.note);
  if (symbolHints.length > 0) {
    return `${verbalized}, where ${symbolHints.join(', ')}.`;
  }
  return verbalized;
}

function isLikelyEquationLine(line: string): boolean {
  const trimmed = line.trim();
  if (trimmed.length < 3 || trimmed.length >= 180) return false;
  if (/\\frac|\\sqrt|\\int|\\sum|ε₀|epsilon_0|∝|≈/.test(trimmed)) return true;
  if (/^[A-Za-z0-9_()\s+\-*/^.,{}[\]\\]+=[A-Za-z0-9_()\s+\-*/^.,{}[\]\\]+$/.test(trimmed)) {
    return /[=+\-*/^]/.test(trimmed);
  }
  if (/[=≈∝×^]/.test(trimmed) && /\b[A-Za-z]\s*=/.test(trimmed)) return true;
  return false;
}

function isLikelyFigureLine(line: string): boolean {
  return /^(?:fig\.|figure|diagram|chart|graph|table)\s*\d*[:.\s-]/i.test(line.trim());
}

function classifyBlockKind(line: string): StructuredReadingBlock['kind'] {
  if (isLikelyFigureLine(line)) {
    return 'diagram';
  }
  if (isLikelyEquationLine(line)) {
    return 'math';
  }
  if (
    /^\d+\.\d+(?:\.\d+)?\s+[A-Z]/.test(line) ||
    (line.length < 70 && /^[A-Z][A-Za-z0-9\s\-:]+$/.test(line))
  ) {
    return 'heading';
  }
  if (/^[•\-*]\s+/.test(line) || /^\(\w\)\s+/.test(line)) {
    return 'list';
  }
  if (line.includes(' | ') && line.split('|').length >= 2) {
    return 'table';
  }
  if (/^(?:\[\d+\]|note:|footnote)/i.test(line)) {
    return 'footnote';
  }
  return 'paragraph';
}

export function buildStructuredReadingBlocks(
  doc: UploadedDocument,
  mathExplanations?: Record<string, MathExplanationResult>,
  diagramAnalyses?: Record<number, DiagramAnalysisResult>
): StructuredReadingBlock[] {
  const blocks: StructuredReadingBlock[] = [
    {
      id: 'block-title',
      kind: 'title',
      pageNumber: 1,
      displayLabel: 'Document Title',
      rawText: doc.title,
      spokenText: `Document title: ${doc.title}. Total ${doc.pageCount} pages.`,
    },
  ];

  const seenLines = new Set<string>();

  for (const page of [...doc.pages].sort((a, b) => a.pageNumber - b.pageNumber)) {
    if (page.slideTitle) {
      blocks.push({
        id: `p${page.pageNumber}-slide-title`,
        kind: 'heading',
        pageNumber: page.pageNumber,
        displayLabel: `Slide ${page.pageNumber} Heading`,
        rawText: page.slideTitle,
        spokenText: `Slide ${page.pageNumber}: ${page.slideTitle}`,
      });
    }

    // Preserve paragraphs while isolating equation lines and figure lines in exact reading order
    const rawLines = page.text.split(/\r?\n/);
    const rawSegments: string[] = [];
    let paragraphBuffer: string[] = [];
    const flushParagraph = () => {
      if (paragraphBuffer.length > 0) {
        const joined = paragraphBuffer.join(' ').replace(/\s+/g, ' ').trim();
        if (joined.length >= 6) rawSegments.push(joined);
        paragraphBuffer = [];
      }
    };

    for (const rawLine of rawLines) {
      const trimmed = rawLine.trim();
      if (!trimmed) {
        flushParagraph();
        continue;
      }
      if (
        isLikelyEquationLine(trimmed) ||
        isLikelyFigureLine(trimmed) ||
        /^(?:\d+\.\d+|•|\-|\*)/.test(trimmed) ||
        (trimmed.includes(' | ') && trimmed.split('|').length >= 2)
      ) {
        flushParagraph();
        rawSegments.push(trimmed);
      } else {
        paragraphBuffer.push(trimmed);
      }
    }
    flushParagraph();

    let pageHasDiagramBlock = false;
    const cachedDiagram = diagramAnalyses?.[page.pageNumber];

    for (let i = 0; i < rawSegments.length; i++) {
      const seg = rawSegments[i];
      if (/^(?:page\s+\d+|\d+|reprint\s+\d{4})/i.test(seg)) continue;
      const dedupeKey = seg.toLowerCase();
      if (seg.length < 60 && seenLines.has(dedupeKey)) continue;
      seenLines.add(dedupeKey);

      const kind = classifyBlockKind(seg);
      let spokenText = seg;
      let displayLabel = `Page ${page.pageNumber} · Paragraph`;
      let isAiDescription = false;
      let aiExplanationText: string | undefined;

      if (kind === 'heading') {
        displayLabel = `Page ${page.pageNumber} · Section Heading`;
        spokenText = `Section heading: ${seg}`;
      } else if (kind === 'list') {
        displayLabel = `Page ${page.pageNumber} · List Item`;
        spokenText = `List item: ${seg.replace(/^[•\-*]\s*/, '')}`;
      } else if (kind === 'table') {
        displayLabel = `Page ${page.pageNumber} · Table Row`;
        spokenText = `Table row: ${seg.replace(/\|/g, ', column: ')}`;
      } else if (kind === 'math') {
        displayLabel = `Page ${page.pageNumber} · Equation`;
        const cachedMath = mathExplanations?.[seg];
        const description = cachedMath?.spokenNarration || describeEquationInWords(seg);
        isAiDescription = true;
        aiExplanationText = description;
        spokenText = `Equation description. AI description, not verified. ${description}`;
      } else if (kind === 'diagram') {
        pageHasDiagramBlock = true;
        displayLabel = `Page ${page.pageNumber} · Figure & Diagram`;
        const desc =
          cachedDiagram?.spokenNarration ||
          (page.diagramDescription?.trim()
            ? `${seg}. ${page.diagramDescription.trim()}`
            : `Figure reference: ${seg}`);
        isAiDescription = true;
        aiExplanationText = desc;
        spokenText = `Figure description. AI description, not verified. ${desc}`;
      } else if (kind === 'footnote') {
        displayLabel = `Page ${page.pageNumber} · Footnote`;
        spokenText = `Footnote: ${seg}`;
      }

      blocks.push({
        id: `p${page.pageNumber}-b${i}`,
        kind,
        pageNumber: page.pageNumber,
        displayLabel,
        rawText: seg,
        spokenText,
        isAiDescription,
        aiExplanationText,
      });
    }

    if ((page.diagramDescription?.trim() || cachedDiagram) && !pageHasDiagramBlock) {
      const desc = cachedDiagram?.spokenNarration || page.diagramDescription?.trim() || '';
      blocks.push({
        id: `p${page.pageNumber}-diagram`,
        kind: 'diagram',
        pageNumber: page.pageNumber,
        displayLabel: `Page ${page.pageNumber} · Figure & Diagram Description`,
        rawText: page.diagramDescription?.trim() || cachedDiagram?.overview || desc,
        spokenText: `Figure description on page ${page.pageNumber}. AI description, not verified. ${desc}`,
        isAiDescription: true,
        aiExplanationText: desc,
      });
    }
  }

  return blocks;
}

export function formatSectionWalkthroughText(
  block: StructuredReadingBlock,
  index: number,
  total: number
): string {
  return `Section ${index + 1} of ${total}, page ${block.pageNumber}. ${block.spokenText}`;
}

export function TextbookReaderPanel({
  document,
  language,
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
  onActiveSectionChange,
}: TextbookReaderPanelProps) {
  const blocks = useMemo(
    () => buildStructuredReadingBlocks(document, mathExplanations, diagramAnalyses),
    [document, mathExplanations, diagramAnalyses]
  );

  const [blockIndex, setBlockIndex] = useState(() =>
    Math.min(Math.max(0, readingProgress?.blockIndex ?? 0), Math.max(0, blocks.length - 1))
  );
  const [sentenceIndex, setSentenceIndex] = useState<number>(() =>
    Math.max(0, readingProgress?.sentenceIndex ?? 0)
  );
  const [isPlaying, setIsPlaying] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    setExternalSpeechActive('textbook-reader', isPlaying);
    return () => setExternalSpeechActive('textbook-reader', false);
  }, [isPlaying]);
  const [loadingServerAudio, setLoadingServerAudio] = useState(false);
  const [lastSpokenSentence, setLastSpokenSentence] = useState<string>('');

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const activeModeRef = useRef<'browser' | 'audio' | null>(null);
  const activeAudioCacheKeyRef = useRef<string | null>(null);
  const waitingChunkIdxRef = useRef<number | null>(null);
  const playbackGenerationRef = useRef(0);
  const enrichingKeysRef = useRef<Set<string>>(new Set());
  const lastCommandSeqRef = useRef(0);

  const blockAudioCacheRef = useRef<
    Record<
      string,
      { audioChunks: string[]; totalChunks?: number; complete: boolean; failed?: boolean; mimeType: string; fallbackNotice?: string }
    >
  >({});
  const inFlightSpeakRef = useRef<Record<string, Promise<void> | undefined>>({});
  const quotaCooldownRef = useRef<{ untilMs: number; message: string } | null>(null);

  const safeBlockIdx = Math.min(blockIndex, Math.max(0, blocks.length - 1));
  const currentBlock = blocks[safeBlockIdx] || blocks[0];
  const langMeta = getClientLanguageMeta(language);

  useEffect(() => {
    if (!currentBlock || !onActiveSectionChange) return;
    onActiveSectionChange({
      index: safeBlockIdx,
      total: blocks.length,
      pageNumber: currentBlock.pageNumber,
      label: currentBlock.displayLabel,
      text: currentBlock.spokenText,
    });
  }, [blocks.length, currentBlock, onActiveSectionChange, safeBlockIdx]);

  useEffect(() => {
    return () => {
      playbackGenerationRef.current += 1;
      stopBrowserUtterance();
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.onended = null;
        audioRef.current.onerror = null;
        audioRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = pace;
    }
  }, [pace]);

  // Pre-enrich equation and figure descriptions via Gemini/math-explain/diagram when Blind mode is active
  const enrichBlockIfNeeded = useCallback(
    async (block: StructuredReadingBlock) => {
      if (block.kind === 'math' && !mathExplanations?.[block.rawText] && onSaveMathExplanation) {
        const key = `math:${document.id}:${block.rawText}`;
        if (enrichingKeysRef.current.has(key)) return;
        enrichingKeysRef.current.add(key);
        const pageObj = document.pages.find((p) => p.pageNumber === block.pageNumber);
        try {
          const res = await fetch('/api/learning/math-explain', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              expression: block.rawText,
              contextText: pageObj?.text.slice(0, 600),
              targetLanguage: language,
            }),
          });
          const data = (await res.json().catch(() => ({}))) as {
            explanation?: MathExplanationResult;
          };
          if (res.ok && data.explanation) {
            onSaveMathExplanation(block.rawText, data.explanation);
          }
        } catch {
          // Deterministic symbol narration fallback remains intact
        } finally {
          enrichingKeysRef.current.delete(key);
        }
      } else if (
        block.kind === 'diagram' &&
        !diagramAnalyses?.[block.pageNumber] &&
        onSaveDiagramAnalysis
      ) {
        const key = `diagram:${document.id}:${block.pageNumber}`;
        if (enrichingKeysRef.current.has(key)) return;
        enrichingKeysRef.current.add(key);
        const pageObj = document.pages.find((p) => p.pageNumber === block.pageNumber);
        if (!pageObj) return;
        try {
          const res = await fetch('/api/learning/diagram', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              title: document.title,
              pageNumber: pageObj.pageNumber,
              pageText: pageObj.text,
              diagramDescription: pageObj.diagramDescription,
              targetLanguage: language,
            }),
          });
          const data = (await res.json().catch(() => ({}))) as {
            analysis?: DiagramAnalysisResult;
          };
          if (res.ok && data.analysis) {
            onSaveDiagramAnalysis(pageObj.pageNumber, data.analysis);
          }
        } catch {
          // Fallback diagram description remains intact
        } finally {
          enrichingKeysRef.current.delete(key);
        }
      }
    },
    [
      diagramAnalyses,
      document.id,
      document.pages,
      document.title,
      language,
      mathExplanations,
      onSaveDiagramAnalysis,
      onSaveMathExplanation,
    ]
  );

  useEffect(() => {
    if (!blindMode) return;
    const candidate = blocks[safeBlockIdx];
    const nextCandidate = blocks[safeBlockIdx + 1];
    if (candidate && (candidate.kind === 'math' || candidate.kind === 'diagram')) {
      void enrichBlockIfNeeded(candidate);
    }
    if (nextCandidate && (nextCandidate.kind === 'math' || nextCandidate.kind === 'diagram')) {
      void enrichBlockIfNeeded(nextCandidate);
    }
  }, [blindMode, blocks, enrichBlockIfNeeded, safeBlockIdx]);

  const persistPos = useCallback(
    (nextBlockIdx: number, nextSentenceIdx = 0) => {
      setBlockIndex(nextBlockIdx);
      setSentenceIndex(nextSentenceIdx);
      onSaveProgress({
        sectionIndex: blocks[nextBlockIdx]?.pageNumber || currentBlock?.pageNumber || 1,
        blockIndex: nextBlockIdx,
        sentenceIndex: nextSentenceIdx,
        mode: 'blind',
        language,
        updatedAt: new Date().toISOString(),
      });
    },
    [blocks, currentBlock?.pageNumber, language, onSaveProgress]
  );

  const stopAllPlayback = useCallback(() => {
    playbackGenerationRef.current += 1;
    stopBrowserUtterance();
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current.onended = null;
      audioRef.current.onerror = null;
      audioRef.current = null;
    }
    waitingChunkIdxRef.current = null;
    activeModeRef.current = null;
    activeAudioCacheKeyRef.current = null;
    setIsPlaying(false);
    setIsPaused(false);
  }, []);

  const pausePlaybackPreservingPosition = useCallback(() => {
    if (activeModeRef.current === 'audio' && audioRef.current) {
      audioRef.current.pause();
      setIsPlaying(false);
      setIsPaused(true);
      persistPos(safeBlockIdx, sentenceIndex);
    } else if (activeModeRef.current === 'browser') {
      // Cancel browser utterance while preserving exact (safeBlockIdx, sentenceIndex) for reliable resume
      playbackGenerationRef.current += 1;
      stopBrowserUtterance();
      setIsPlaying(false);
      setIsPaused(true);
      persistPos(safeBlockIdx, sentenceIndex);
    } else {
      stopAllPlayback();
    }
  }, [persistPos, safeBlockIdx, sentenceIndex, stopAllPlayback]);

  const playCachedAudioChunks = async (cacheKey: string, chunkIdx = 0) => {
    const entry = blockAudioCacheRef.current[cacheKey];
    const chunkBase64 = entry?.audioChunks[chunkIdx];
    if (!entry || !chunkBase64) {
      if (entry && !entry.complete) {
        waitingChunkIdxRef.current = chunkIdx;
        setIsPlaying(false);
        return;
      }
      setIsPlaying(false);
      setIsPaused(false);
      activeModeRef.current = null;
      waitingChunkIdxRef.current = null;
      return;
    }

    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.onended = null;
      audioRef.current.onerror = null;
    }

    const player = new Audio(`data:${entry.mimeType || 'audio/wav'};base64,${chunkBase64}`);
    player.playbackRate = pace;
    audioRef.current = player;
    activeModeRef.current = 'audio';
    activeAudioCacheKeyRef.current = cacheKey;
    waitingChunkIdxRef.current = null;

    player.onended = () => {
      const latestEntry = blockAudioCacheRef.current[cacheKey];
      if (latestEntry && chunkIdx + 1 < latestEntry.audioChunks.length) {
        void playCachedAudioChunks(cacheKey, chunkIdx + 1);
      } else if (latestEntry && !latestEntry.complete && !latestEntry.failed) {
        waitingChunkIdxRef.current = chunkIdx + 1;
        setIsPlaying(false);
      } else {
        setIsPlaying(false);
        setIsPaused(false);
      }
    };

    player.onerror = () => {
      setIsPlaying(false);
      setIsPaused(false);
      setStatusMessage('Could not decode generated audio in this browser.');
    };

    await player.play();
    setIsPlaying(true);
    setIsPaused(false);
  };

  const speakBrowserSentencesFrom = useCallback(
    (bIdx: number, startSentenceIdx: number, prefixText?: string) => {
      const block = blocks[bIdx];
      if (!block) return;

      const fullWalkthrough = formatSectionWalkthroughText(block, bIdx, blocks.length);
      const sentences = splitSpokenSentences(fullWalkthrough);
      if (sentences.length === 0) return;

      const clampedSentenceIdx = Math.min(Math.max(0, startSentenceIdx), sentences.length - 1);
      const genId = ++playbackGenerationRef.current;

      const speakStep = (curBlockIdx: number, curSentences: string[], curSentIdx: number) => {
        if (playbackGenerationRef.current !== genId) return;
        const sentenceText = curSentences[curSentIdx];
        if (!sentenceText) {
          // Move to next block automatically if available
          const nextBlockIdx = curBlockIdx + 1;
          if (nextBlockIdx < blocks.length) {
            const nextBlk = blocks[nextBlockIdx];
            const nextFull = formatSectionWalkthroughText(nextBlk, nextBlockIdx, blocks.length);
            const nextSentences = splitSpokenSentences(nextFull);
            persistPos(nextBlockIdx, 0);
            speakStep(nextBlockIdx, nextSentences, 0);
          } else {
            activeModeRef.current = null;
            setIsPlaying(false);
            setIsPaused(false);
          }
          return;
        }

        persistPos(curBlockIdx, curSentIdx);
        setLastSpokenSentence(sentenceText);
        onSpokenUtterance?.(sentenceText, 'walkthrough');

        const res = speakBrowserUtterance({
          text: sentenceText,
          lang: 'en-IN',
          rate: pace,
          allowCrossLocaleFallback: true,
          onEnd: () => {
            if (playbackGenerationRef.current !== genId) return;
            speakStep(curBlockIdx, curSentences, curSentIdx + 1);
          },
          onError: (msg) => {
            if (playbackGenerationRef.current !== genId) return;
            activeModeRef.current = null;
            setIsPlaying(false);
            setIsPaused(false);
            setStatusMessage(msg);
          },
        });

        if (res.started) {
          activeModeRef.current = 'browser';
          setIsPlaying(true);
          setIsPaused(false);
        } else {
          activeModeRef.current = null;
          setIsPlaying(false);
        }
      };

      if (prefixText) {
        persistPos(bIdx, clampedSentenceIdx);
        onSpokenUtterance?.(prefixText, 'command');
        const prefixRes = speakBrowserUtterance({
          text: prefixText,
          lang: 'en-IN',
          rate: pace,
          allowCrossLocaleFallback: true,
          onEnd: () => {
            if (playbackGenerationRef.current !== genId) return;
            speakStep(bIdx, sentences, clampedSentenceIdx);
          },
          onError: () => {
            if (playbackGenerationRef.current !== genId) return;
            speakStep(bIdx, sentences, clampedSentenceIdx);
          },
        });
        if (prefixRes.started) {
          activeModeRef.current = 'browser';
          setIsPlaying(true);
          setIsPaused(false);
          return;
        }
      }

      speakStep(bIdx, sentences, clampedSentenceIdx);
    },
    [blocks, onSpokenUtterance, pace, persistPos]
  );

  const playBlock = useCallback(
    async (idx: number, saveAfter = false, startSentenceIdx = 0, prefixText?: string) => {
      const block = blocks[idx];
      if (!block) return;

      // Trigger background AI enrichment if math/diagram doesn't have an AI explanation yet
      if (block.kind === 'math' || block.kind === 'diagram') {
        void enrichBlockIfNeeded(block);
      }

      const walkthroughText = formatSectionWalkthroughText(block, idx, blocks.length);
      const cacheKey = `${document.id}:${block.id}:${language}:${speaker}`;
      if (inFlightSpeakRef.current[cacheKey]) {
        return inFlightSpeakRef.current[cacheKey];
      }

      stopAllPlayback();
      persistPos(idx, startSentenceIdx);
      setStatusMessage(null);

      // For English live playback (without offline audio save), speak sentence-by-sentence with exact resume position
      if (language === 'en-IN' && !saveAfter) {
        speakBrowserSentencesFrom(idx, startSentenceIdx, prefixText);
        return;
      }

      if (prefixText) {
        onSpokenUtterance?.(prefixText, 'command');
      }

      // Reuse already-generated or saved complete audio for this block & language before calling API
      const savedMatch = savedLessons.find(
        (l) => l.sectionId === block.id && l.language === language && l.audioChunks.length > 0
      );
      const existingCache = blockAudioCacheRef.current[cacheKey];
      if (savedMatch && (!existingCache || !existingCache.complete)) {
        blockAudioCacheRef.current[cacheKey] = {
          audioChunks: savedMatch.audioChunks,
          totalChunks: savedMatch.audioChunks.length,
          complete: true,
          mimeType: savedMatch.mimeType,
        };
      }

      const readyCache = blockAudioCacheRef.current[cacheKey];
      if (readyCache && readyCache.complete && readyCache.audioChunks.length > 0) {
        setLastSpokenSentence(walkthroughText);
        onSpokenUtterance?.(walkthroughText, 'walkthrough');
        if (saveAfter && !savedMatch) {
          onSaveAudioLesson({
            id: `saved-${document.id}-${block.id}-${language}`,
            sectionId: block.id,
            title: `${document.title} · ${block.displayLabel}`,
            language,
            text: walkthroughText,
            audioChunks: readyCache.audioChunks,
            mimeType: readyCache.mimeType,
            savedAt: new Date().toISOString(),
          });
          setStatusMessage('Saved this section audio locally for offline listening.');
        } else if (readyCache.fallbackNotice) {
          setStatusMessage(readyCache.fallbackNotice);
        }
        try {
          await playCachedAudioChunks(cacheKey, 0);
        } catch {
          setIsPlaying(false);
          setStatusMessage('Audio playback was blocked or interrupted. Click Read / Resume to retry.');
        }
        return;
      }

      if (quotaCooldownRef.current && Date.now() < quotaCooldownRef.current.untilMs) {
        setStatusMessage(quotaCooldownRef.current.message);
        return;
      }

      const work = (async () => {
        setLoadingServerAudio(true);
        try {
          const response = await fetch('/api/learning/speak-text', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              documentId: document.id,
              sectionId: block.id,
              title: block.displayLabel,
              page: block.pageNumber,
              text: walkthroughText,
              targetLanguage: language,
              speaker,
              pace,
              stream: true,
            }),
          });

          const contentType = response.headers.get('content-type') || '';
          if (!response.ok || !contentType.includes('text/event-stream') || !response.body) {
            const payload = (await response.json().catch(() => ({}))) as {
              audio?: {
                fallbackNotice?: string;
                sections?: Array<{ audioChunks: string[]; mimeType: string }>;
              };
              error?: { code?: string; message?: string };
            };
            const sec = payload.audio?.sections?.[0];
            if (!response.ok || !sec || sec.audioChunks.length === 0) {
              const msg = payload.error?.message || 'Could not synthesize audio.';
              if (response.status === 429 || payload.error?.code === 'ALL_TTS_PROVIDERS_UNAVAILABLE') {
                quotaCooldownRef.current = {
                  untilMs: Date.now() + 5 * 60 * 1000,
                  message: msg,
                };
              }
              throw new Error(msg);
            }

            quotaCooldownRef.current = null;
            blockAudioCacheRef.current[cacheKey] = {
              audioChunks: sec.audioChunks,
              totalChunks: sec.audioChunks.length,
              complete: true,
              mimeType: sec.mimeType,
              fallbackNotice: payload.audio?.fallbackNotice,
            };
            setLastSpokenSentence(walkthroughText);
            onSpokenUtterance?.(walkthroughText, 'walkthrough');

            if (payload.audio?.fallbackNotice) {
              setStatusMessage(payload.audio.fallbackNotice);
            }

            if (saveAfter) {
              onSaveAudioLesson({
                id: `saved-${document.id}-${block.id}-${language}`,
                sectionId: block.id,
                title: `${document.title} · ${block.displayLabel}`,
                language,
                text: walkthroughText,
                audioChunks: sec.audioChunks,
                mimeType: sec.mimeType,
                savedAt: new Date().toISOString(),
              });
              setStatusMessage('Saved this section audio locally for offline listening.');
            }

            await playCachedAudioChunks(cacheKey, 0);
            return;
          }

          blockAudioCacheRef.current[cacheKey] = {
            audioChunks: [],
            complete: false,
            mimeType: 'audio/wav',
          };
          let startedPlayback = false;
          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';

          const handleBlockEvent = async (evBlock: string) => {
            const lines = evBlock.split(/\r?\n/);
            let eventName = 'message';
            const dataLines: string[] = [];
            for (const line of lines) {
              if (line.startsWith('event:')) eventName = line.slice(6).trim();
              else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
            }
            if (dataLines.length === 0) return;
            const payload = JSON.parse(dataLines.join('\n')) as Record<string, unknown>;

            if (eventName === 'chunk') {
              quotaCooldownRef.current = null;
              const b64 = String(payload.chunkBase64 || '');
              const cIdx = Number(payload.chunkIndex) || 0;
              const totalChunks = Number(payload.totalChunks) || 1;
              const mimeType = typeof payload.mimeType === 'string' ? payload.mimeType : 'audio/wav';
              const notice =
                typeof payload.fallbackNotice === 'string' ? payload.fallbackNotice : undefined;
              const entry = blockAudioCacheRef.current[cacheKey];
              if (entry && b64) {
                entry.audioChunks[cIdx] = b64;
                entry.totalChunks = totalChunks;
                entry.mimeType = mimeType;
                if (notice) {
                  entry.fallbackNotice = notice;
                  setStatusMessage(notice);
                }
                if (!startedPlayback && cIdx === 0) {
                  startedPlayback = true;
                  setLoadingServerAudio(false);
                  setLastSpokenSentence(walkthroughText);
                  onSpokenUtterance?.(walkthroughText, 'walkthrough');
                  void playCachedAudioChunks(cacheKey, 0).catch(() => {
                    setIsPlaying(false);
                    setStatusMessage('Audio playback blocked. Click Read / Resume to play.');
                  });
                } else if (waitingChunkIdxRef.current === cIdx) {
                  void playCachedAudioChunks(cacheKey, cIdx).catch(() => {
                    setIsPlaying(false);
                  });
                }
              }
            } else if (eventName === 'done') {
              const audioPayload = payload.audio as
                | {
                    fallbackNotice?: string;
                    sections?: Array<{ audioChunks: string[]; mimeType: string }>;
                  }
                | undefined;
              const sec = audioPayload?.sections?.[0];
              if (sec && sec.audioChunks.length > 0) {
                blockAudioCacheRef.current[cacheKey] = {
                  audioChunks: sec.audioChunks,
                  totalChunks: sec.audioChunks.length,
                  complete: true,
                  mimeType: sec.mimeType,
                  fallbackNotice: audioPayload?.fallbackNotice,
                };
                if (saveAfter) {
                  onSaveAudioLesson({
                    id: `saved-${document.id}-${block.id}-${language}`,
                    sectionId: block.id,
                    title: `${document.title} · ${block.displayLabel}`,
                    language,
                    text: walkthroughText,
                    audioChunks: sec.audioChunks,
                    mimeType: sec.mimeType,
                    savedAt: new Date().toISOString(),
                  });
                  setStatusMessage('Saved this section audio locally for offline listening.');
                }
              }
            } else if (eventName === 'error') {
              const code = typeof payload.code === 'string' ? payload.code : undefined;
              const statusCode = Number(payload.statusCode) || 0;
              const msg =
                typeof payload.message === 'string' ? payload.message : 'Audio synthesis failed.';
              if (statusCode === 429 || code === 'ALL_TTS_PROVIDERS_UNAVAILABLE') {
                quotaCooldownRef.current = { untilMs: Date.now() + 5 * 60 * 1000, message: msg };
              }
              throw new Error(msg);
            }
          };

          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const evBlocks = buffer.split('\n\n');
            buffer = evBlocks.pop() || '';
            for (const b of evBlocks) {
              if (b.trim()) await handleBlockEvent(b);
            }
          }
          if (buffer.trim()) await handleBlockEvent(buffer);
        } catch (err) {
          const entry = blockAudioCacheRef.current[cacheKey];
          if (entry) {
            entry.failed = true;
          }
          waitingChunkIdxRef.current = null;
          const msg = err instanceof Error ? err.message : 'Audio playback failed.';
          setStatusMessage(msg);
          onSpokenUtterance?.(msg, 'error');
        } finally {
          setLoadingServerAudio(false);
          delete inFlightSpeakRef.current[cacheKey];
        }
      })();

      inFlightSpeakRef.current[cacheKey] = work;
      return work;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [blocks, document.id, document.title, enrichBlockIfNeeded, language, onSaveAudioLesson, onSpokenUtterance, pace, persistPos, savedLessons, speaker, speakBrowserSentencesFrom, stopAllPlayback]
  );

  const resumeOrStart = useCallback(() => {
    const expectedCacheKey = currentBlock
      ? `${document.id}:${currentBlock.id}:${language}:${speaker}`
      : null;

    if (
      isPaused &&
      activeModeRef.current === 'audio' &&
      audioRef.current &&
      activeAudioCacheKeyRef.current === expectedCacheKey
    ) {
      audioRef.current.playbackRate = pace;
      void audioRef.current
        .play()
        .then(() => {
          setIsPlaying(true);
          setIsPaused(false);
        })
        .catch(() => {
          void playBlock(safeBlockIdx, false, sentenceIndex);
        });
      return;
    }

    if (isPaused && language === 'en-IN') {
      speakBrowserSentencesFrom(safeBlockIdx, sentenceIndex);
      return;
    }

    void playBlock(safeBlockIdx, false, isPaused ? sentenceIndex : 0);
  }, [
    currentBlock,
    document.id,
    isPaused,
    language,
    pace,
    playBlock,
    safeBlockIdx,
    sentenceIndex,
    speakBrowserSentencesFrom,
    speaker,
  ]);

  const repeatLast = useCallback(() => {
    if (language === 'en-IN') {
      const targetText =
        lastSpokenSentence ||
        splitSpokenSentences(formatSectionWalkthroughText(currentBlock, safeBlockIdx, blocks.length))[
          sentenceIndex
        ] ||
        currentBlock.spokenText;
      if (targetText) {
        onSpokenUtterance?.(targetText, 'walkthrough');
        speakBrowserUtterance({
          text: targetText,
          lang: 'en-IN',
          rate: pace,
          allowCrossLocaleFallback: true,
        });
      }
      return;
    }
    void playBlock(safeBlockIdx, false, sentenceIndex);
  }, [
    blocks.length,
    currentBlock,
    language,
    lastSpokenSentence,
    onSpokenUtterance,
    pace,
    playBlock,
    safeBlockIdx,
    sentenceIndex,
  ]);

  // Respond to external keyboard / voice walkthrough signals (Space, N, P, R)
  useEffect(() => {
    if (!walkthroughCommand || walkthroughCommand.seq <= 0 || walkthroughCommand.seq === lastCommandSeqRef.current) {
      return;
    }
    lastCommandSeqRef.current = walkthroughCommand.seq;
    if (walkthroughCommand.issuedAt && Date.now() - walkthroughCommand.issuedAt > 3000) {
      return;
    }

    switch (walkthroughCommand.action) {
      case 'toggle_play_pause':
        if (isPlaying) {
          pausePlaybackPreservingPosition();
        } else {
          resumeOrStart();
        }
        break;
      case 'pause':
        pausePlaybackPreservingPosition();
        break;
      case 'resume':
        resumeOrStart();
        break;
      case 'next_section':
        if (safeBlockIdx < blocks.length - 1) {
          const nextIdx = safeBlockIdx + 1;
          void playBlock(nextIdx, false, 0, walkthroughCommand.prefix || `Opening section ${nextIdx + 1}.`);
        } else {
          onSpokenUtterance?.('Already at the last section.', 'system');
          speakBrowserUtterance({
            text: 'Already at the last section.',
            lang: 'en-IN',
            rate: pace,
            allowCrossLocaleFallback: true,
          });
        }
        break;
      case 'prev_section':
        if (safeBlockIdx > 0) {
          const prevIdx = safeBlockIdx - 1;
          void playBlock(prevIdx, false, 0, walkthroughCommand.prefix || `Opening section ${prevIdx + 1}.`);
        } else {
          onSpokenUtterance?.('Already at the first section.', 'system');
          speakBrowserUtterance({
            text: 'Already at the first section.',
            lang: 'en-IN',
            rate: pace,
            allowCrossLocaleFallback: true,
          });
        }
        break;
      case 'repeat_last_sentence':
        repeatLast();
        break;
      case 'read_current':
        void playBlock(safeBlockIdx, false, 0, walkthroughCommand.prefix);
        break;
      case 'jump_to_section': {
        if (blocks.length === 0) break;
        const targetIdx = Math.min(
          Math.max(0, walkthroughCommand.sectionIndex ?? 0),
          blocks.length - 1
        );
        void playBlock(targetIdx, false, 0, walkthroughCommand.prefix);
        break;
      }
      case 'stop':
        stopAllPlayback();
        break;
    }
  }, [
    blocks.length,
    isPlaying,
    onSpokenUtterance,
    pace,
    pausePlaybackPreservingPosition,
    playBlock,
    repeatLast,
    resumeOrStart,
    safeBlockIdx,
    stopAllPlayback,
    walkthroughCommand,
  ]);

  const progressPct = blocks.length > 0 ? Math.round(((safeBlockIdx + 1) / blocks.length) * 100) : 0;
  const isAlreadySaved = Boolean(
    currentBlock && savedLessons.some((l) => l.sectionId === currentBlock.id && l.language === language)
  );
  const currentSentences = currentBlock
    ? splitSpokenSentences(formatSectionWalkthroughText(currentBlock, safeBlockIdx, blocks.length))
    : [];

  return (
    <section
      aria-label="Structured textbook audio reader"
      className="ll-card rounded-2xl p-6 space-y-5 border-2 border-[var(--accent-teal)]/35"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold text-[var(--text-primary)] flex items-center gap-2">
            <Volume2 className="w-5 h-5 text-[var(--accent-teal)]" aria-hidden="true" />
            <span>Audio Walkthrough &amp; Reader</span>
          </h2>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5 tabular-nums">
            Section {safeBlockIdx + 1} of {blocks.length}, page {currentBlock?.pageNumber || 1} ({progressPct}%) · {langMeta.nativeName} · Speed {pace}x
            {currentSentences.length > 1 ? ` · Sentence ${Math.min(sentenceIndex + 1, currentSentences.length)} of ${currentSentences.length}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="reader-pace" className="text-xs font-medium text-[var(--text-secondary)]">
            Speed:
          </label>
          <select
            id="reader-pace"
            value={String(pace)}
            onChange={(e) => onChangePace(Number(e.target.value))}
            className="min-h-[38px] px-2.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs font-semibold"
          >
            <option value="0.7">0.7x</option>
            <option value="0.85">0.85x</option>
            <option value="1">1.0x</option>
            <option value="1.15">1.15x</option>
            <option value="1.25">1.25x</option>
            <option value="1.5">1.5x</option>
          </select>
        </div>
      </div>

      {/* Progress Bar */}
      <div
        role="progressbar"
        aria-label="Audio walkthrough section progress"
        aria-valuenow={safeBlockIdx + 1}
        aria-valuemin={1}
        aria-valuemax={blocks.length}
        className="w-full h-2 rounded-full bg-[var(--bg-subtle)] overflow-hidden"
      >
        <div className="h-full bg-[var(--accent-teal)] transition-all" style={{ width: `${progressPct}%` }} />
      </div>

      {/* Current Structured Block */}
      {currentBlock && (
        <div className="p-5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-[var(--accent-teal-text)] uppercase tracking-wider">
            <span>
              Section {safeBlockIdx + 1} of {blocks.length} · {currentBlock.displayLabel}
            </span>
            <div className="flex items-center gap-2">
              {currentBlock.isAiDescription && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--warning-bg)] border border-[var(--warning-border)] text-[var(--warning-text)] normal-case tracking-normal">
                  <Sparkles className="w-3 h-3" aria-hidden="true" />
                  AI description, not verified
                </span>
              )}
              <span className="tabular-nums">Page {currentBlock.pageNumber}</span>
            </div>
          </div>
          <p className="ll-reading-surface text-[var(--text-primary)]">{currentBlock.rawText}</p>
          {currentBlock.aiExplanationText && (
            <div className="p-3.5 rounded-xl bg-[var(--bg-callout)] border border-[var(--accent-teal)]/30 space-y-1">
              <p className="text-xs font-semibold text-[var(--accent-teal-text)]">
                Spoken Walkthrough Description (AI description, not verified)
              </p>
              <p className="text-sm text-[var(--text-primary)] leading-relaxed">
                {currentBlock.aiExplanationText}
              </p>
            </div>
          )}
        </div>
      )}

      {/* Playback Controls */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={safeBlockIdx === 0 || loadingServerAudio}
          onClick={() => void playBlock(Math.max(0, safeBlockIdx - 1), false, 0)}
          className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2 text-sm font-medium rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] disabled:opacity-45 cursor-pointer"
        >
          <ChevronLeft className="w-4 h-4" aria-hidden="true" />
          <span>Previous section</span>
        </button>

        <button
          type="button"
          aria-pressed={isPlaying}
          aria-busy={loadingServerAudio}
          aria-label={
            isPlaying
              ? 'Pause audio walkthrough'
              : loadingServerAudio
                ? 'Preparing audio walkthrough'
                : isPaused
                  ? 'Resume audio walkthrough'
                  : 'Start audio walkthrough'
          }
          onClick={() => {
            if (isPlaying) {
              pausePlaybackPreservingPosition();
            } else if (!loadingServerAudio) {
              resumeOrStart();
            }
          }}
          className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2 text-sm font-semibold text-white bg-[var(--accent-teal)] rounded-xl hover:bg-[var(--accent-teal-hover)] cursor-pointer"
        >
          {isPlaying ? (
            <>
              <Pause className="w-4 h-4" aria-hidden="true" />
              <span>Pause</span>
            </>
          ) : (
            <>
              <Play className="w-4 h-4" aria-hidden="true" />
              <span>
                {loadingServerAudio
                  ? 'Synthesizing...'
                  : isPaused
                    ? 'Resume section'
                    : 'Read / Resume'}
              </span>
            </>
          )}
        </button>

        <button
          type="button"
          disabled={loadingServerAudio}
          onClick={repeatLast}
          className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2 text-sm font-medium rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] disabled:opacity-60 cursor-pointer"
        >
          <RotateCcw className="w-4 h-4" aria-hidden="true" />
          <span>Repeat</span>
        </button>

        <button
          type="button"
          onClick={stopAllPlayback}
          className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2 text-sm font-medium rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] cursor-pointer"
        >
          <Square className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Stop</span>
        </button>

        <button
          type="button"
          disabled={safeBlockIdx >= blocks.length - 1 || loadingServerAudio}
          onClick={() => void playBlock(Math.min(blocks.length - 1, safeBlockIdx + 1), false, 0)}
          className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2 text-sm font-medium rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-subtle)] disabled:opacity-45 cursor-pointer"
        >
          <span>Next section</span>
          <ChevronRight className="w-4 h-4" aria-hidden="true" />
        </button>

        <button
          type="button"
          disabled={loadingServerAudio}
          onClick={() => void playBlock(safeBlockIdx, true, 0)}
          className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2 text-sm font-medium rounded-xl border border-[var(--accent-teal)] bg-[var(--bg-callout)] text-[var(--accent-teal-text)] cursor-pointer ml-auto"
        >
          {isAlreadySaved ? (
            <BookmarkCheck className="w-4 h-4" aria-hidden="true" />
          ) : (
            <Bookmark className="w-4 h-4" aria-hidden="true" />
          )}
          <span>{isAlreadySaved ? 'Saved Offline' : 'Save Audio Lesson'}</span>
        </button>
      </div>

      {statusMessage && (
        <p role="status" className="text-xs text-[var(--warning-text)] bg-[var(--warning-bg)] border border-[var(--warning-border)] rounded-xl px-3.5 py-2.5">
          {statusMessage}
        </p>
      )}
    </section>
  );
}
