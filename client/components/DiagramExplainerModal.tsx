import { Image as ImageIcon, Loader2, RefreshCw, Send, Volume2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { DiagramAnalysisResult, TargetLanguage, UploadedDocument } from '../types';
import { toFriendlyAiError } from '../utils/errorMessage';
import { speakBrowserUtterance, stopBrowserUtterance } from '../utils/voice';
import { VoiceMicButton } from './VoiceMicButton';

interface DiagramExplainerModalProps {
  open: boolean;
  onClose: () => void;
  document: UploadedDocument;
  targetLanguage: TargetLanguage;
  cachedAnalyses?: Record<number, DiagramAnalysisResult>;
  onSaveAnalysis: (pageNumber: number, analysis: DiagramAnalysisResult) => void;
}

export function DiagramExplainerModal({
  open,
  onClose,
  document,
  targetLanguage,
  cachedAnalyses = {},
  onSaveAnalysis,
}: DiagramExplainerModalProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [selectedPageNum, setSelectedPageNum] = useState<number>(
    document.pages[0]?.pageNumber ?? 1
  );
  const [uploadedImageDataUrl, setUploadedImageDataUrl] = useState<string | null>(null);
  const [uploadedMimeType, setUploadedMimeType] = useState<string>('image/png');
  const [followUp, setFollowUp] = useState('');
  const [lastQuestion, setLastQuestion] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<DiagramAnalysisResult | null>(
    cachedAnalyses[selectedPageNum] || null
  );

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

  const pageObj = document.pages.find((p) => p.pageNumber === selectedPageNum) || document.pages[0];

  const handleImageFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setUploadedImageDataUrl(reader.result);
        setUploadedMimeType(file.type || 'image/png');
      }
    };
    reader.readAsDataURL(file);
  };

  const runAnalysis = async (question?: string) => {
    setLastQuestion(question);
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/learning/diagram', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: document.title,
          pageNumber: pageObj?.pageNumber,
          pageText: pageObj?.text,
          diagramDescription: pageObj?.diagramDescription,
          imageBase64: uploadedImageDataUrl || undefined,
          imageMimeType: uploadedMimeType,
          followUpQuestion: question?.trim() || undefined,
          targetLanguage,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        analysis?: DiagramAnalysisResult;
        error?: { message?: string };
      };
      if (!res.ok || !data.analysis) {
        throw new Error(data.error?.message || 'Could not analyze diagram.');
      }
      setAnalysis(data.analysis);
      if (pageObj) {
        onSaveAnalysis(pageObj.pageNumber, data.analysis);
      }
    } catch (err) {
      setError(toFriendlyAiError(err));
    } finally {
      setLoading(false);
    }
  };

  const speakDiagram = (text: string) => {
    stopBrowserUtterance();
    speakBrowserUtterance({
      text,
      lang: targetLanguage === 'en-IN' ? 'en-IN' : targetLanguage,
      allowCrossLocaleFallback: true,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="diagram-explainer-title"
        className="w-full max-w-2xl ll-card rounded-2xl p-6 space-y-5 max-h-[88vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between gap-4 border-b border-[var(--border-subtle)] pb-3">
          <div>
            <h2 id="diagram-explainer-title" className="font-display text-xl font-semibold">
              Diagram-to-Audio &amp; Spatial Breakdown
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Inspects circuit, flowchart, or textbook diagrams structurally without guessing hidden labels.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              stopBrowserUtterance();
              onClose();
            }}
            aria-label="Close diagram explainer"
            title="Close diagram explainer"
            className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-xl border border-[var(--border-subtle)] cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-[var(--bg-subtle)] p-4 rounded-xl border border-[var(--border-subtle)]">
          <div className="space-y-1">
            <label htmlFor="diagram-page-select" className="text-xs font-semibold block">
              Analyze textbook page context
            </label>
            <select
              id="diagram-page-select"
              value={String(selectedPageNum)}
              onChange={(e) => {
                const num = Number(e.target.value);
                setSelectedPageNum(num);
                setAnalysis(cachedAnalyses[num] || null);
              }}
              className="w-full min-h-[40px] rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm"
            >
              {document.pages.map((p) => (
                <option key={p.pageNumber} value={p.pageNumber}>
                  Page {p.pageNumber} {p.diagramDescription ? '(has diagram note)' : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <span className="text-xs font-semibold block">Optional: upload diagram screenshot</span>
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleImageFile(f);
              }}
              className="sr-only"
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="w-full min-h-[40px] inline-flex items-center justify-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm font-medium hover:bg-[var(--bg-page)] cursor-pointer"
            >
              <ImageIcon className="w-4 h-4 text-[var(--accent-teal)]" aria-hidden="true" />
              <span>{uploadedImageDataUrl ? 'Diagram image attached' : 'Attach diagram PNG/JPG'}</span>
            </button>
          </div>
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={() => void runAnalysis()}
          className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--accent-teal)] text-white font-semibold text-sm hover:bg-[var(--accent-teal-hover)] disabled:opacity-60 cursor-pointer"
        >
          {loading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              <span>Analyzing visual &amp; spatial structure...</span>
            </>
          ) : (
            <span>Explain Diagram Structure</span>
          )}
        </button>

        {error && (
          <div role="alert" className="p-3 rounded-xl bg-[var(--danger-bg)] border border-[var(--danger-border)] text-[var(--danger-text)] text-sm flex flex-wrap items-center justify-between gap-2">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => void runAnalysis(lastQuestion)}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg bg-[var(--accent-teal)] text-white text-xs font-semibold cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Try again</span>
            </button>
          </div>
        )}

        {analysis && (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-[var(--bg-callout)] border border-[var(--accent-teal)]/30 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-lg font-semibold">
                  {analysis.title} ({analysis.diagramType})
                </h3>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold px-2 py-0.5 rounded bg-[var(--warning-bg)] border border-[var(--warning-border)] text-[var(--warning-text)]">
                    AI description, not verified
                  </span>
                  <button
                    type="button"
                    onClick={() => speakDiagram(`AI description, not verified. ${analysis.spokenNarration}`)}
                    className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1 rounded-lg bg-[var(--accent-teal)] text-white text-xs font-semibold cursor-pointer"
                  >
                    <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Listen to Description</span>
                  </button>
                </div>
              </div>
              <p className="text-sm leading-relaxed">{analysis.overview}</p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              <div className="p-3.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] space-y-1">
                <p className="text-xs font-semibold uppercase text-[var(--text-secondary)]">
                  Spatial Layout
                </p>
                <p>{analysis.spatialLayout}</p>
              </div>
              <div className="p-3.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] space-y-1">
                <p className="text-xs font-semibold uppercase text-[var(--text-secondary)]">
                  Inputs &amp; Outputs
                </p>
                <p>{analysis.inputsAndOutputs}</p>
              </div>
            </div>

            {analysis.components.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs font-semibold uppercase text-[var(--text-secondary)]">
                  Components &amp; Labels
                </p>
                <ul className="list-disc pl-5 text-sm space-y-1">
                  {analysis.components.map((c, i) => (
                    <li key={i}>{c}</li>
                  ))}
                </ul>
              </div>
            )}

            {analysis.connectionsAndFlow.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs font-semibold uppercase text-[var(--text-secondary)]">
                  Connections &amp; Flow
                </p>
                <ol className="list-decimal pl-5 text-sm space-y-1">
                  {analysis.connectionsAndFlow.map((step, i) => (
                    <li key={i}>{step}</li>
                  ))}
                </ol>
              </div>
            )}

            <p className="text-xs text-[var(--warning-text)] bg-[var(--warning-bg)] border border-[var(--warning-border)] rounded-xl p-3">
              <strong>Unclear / Omitted Details Note:</strong> {analysis.unclearOrOmittedDetails}
            </p>

            {/* Diagram Interactive Follow-up Q&A */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!followUp.trim()) return;
                void runAnalysis(followUp);
              }}
              className="pt-2 border-t border-[var(--border-subtle)] space-y-2"
            >
              <label htmlFor="diagram-followup" className="text-xs font-semibold block">
                Ask a spatial follow-up question (e.g. &ldquo;Where is the input located?&rdquo;)
              </label>
              <div className="flex flex-wrap gap-2">
                <input
                  id="diagram-followup"
                  type="text"
                  value={followUp}
                  onChange={(e) => setFollowUp(e.target.value)}
                  placeholder="Ask about inputs, connections, labels, or positions..."
                  className="flex-1 min-w-[200px] min-h-[42px] px-3 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm"
                />
                <VoiceMicButton label="Ask" onTranscript={(t) => setFollowUp(t)} />
                <button
                  type="submit"
                  disabled={loading || !followUp.trim()}
                  className="inline-flex items-center gap-1.5 min-h-[42px] px-4 rounded-xl bg-[var(--accent-teal)] text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Ask</span>
                </button>
              </div>
              {analysis.followUpAnswer && (
                <div className="p-3.5 rounded-xl bg-[var(--bg-callout)] border border-[var(--accent-teal)]/30 text-sm space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[var(--accent-teal-text)]">
                      Diagram Q&amp;A Answer
                    </span>
                    <button
                      type="button"
                      onClick={() => speakDiagram(analysis.followUpAnswer!)}
                      className="text-xs font-semibold text-[var(--accent-teal-text)] underline cursor-pointer"
                    >
                      Speak answer
                    </button>
                  </div>
                  <p>{analysis.followUpAnswer}</p>
                </div>
              )}
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
