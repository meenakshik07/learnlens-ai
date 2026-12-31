import { AlertTriangle, Check, FileText, Save } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ExtractedPage, UploadedDocument } from '../types';
import { VoiceMicButton } from './VoiceMicButton';

interface ExtractedPagesViewProps {
  document: UploadedDocument;
  onDocumentUpdated: (doc: UploadedDocument) => void;
  focusPageNumber?: number | null;
}

export function ExtractedPagesView({
  document,
  onDocumentUpdated,
  focusPageNumber = null,
}: ExtractedPagesViewProps) {
  const [drafts, setDrafts] = useState<Record<number, string>>(() => {
    const init: Record<number, string> = {};
    for (const p of document.pages) {
      init[p.pageNumber] = p.diagramDescription || '';
    }
    return init;
  });
  const [savingPage, setSavingPage] = useState<number | null>(null);
  const [savedPage, setSavedPage] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const pageRefs = useRef<Record<number, HTMLElement | null>>({});

  useEffect(() => {
    const next: Record<number, string> = {};
    for (const p of document.pages) {
      next[p.pageNumber] = p.diagramDescription || '';
    }
    setDrafts(next);
  }, [document]);

  useEffect(() => {
    if (focusPageNumber && pageRefs.current[focusPageNumber]) {
      pageRefs.current[focusPageNumber]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [focusPageNumber]);

  const handleSaveDiagramNote = async (page: ExtractedPage) => {
    setErrorMsg(null);
    setSavingPage(page.pageNumber);
    setSavedPage(null);

    try {
      const description = (drafts[page.pageNumber] || '').trim();
      const updatedDoc: UploadedDocument = {
        ...document,
        pages: document.pages.map((p) =>
          p.pageNumber === page.pageNumber ? { ...p, diagramDescription: description } : p
        ),
      };
      onDocumentUpdated(updatedDoc);
      setSavedPage(page.pageNumber);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save diagram description.');
    } finally {
      setSavingPage(null);
    }
  };

  return (
    <section aria-label="Extracted source pages" className="space-y-4">
      <p className="text-sm text-[var(--text-secondary)]">
        Verify extracted text below. If a page contains a circuit or block diagram, add a manual diagram description linked to that page so notes and quizzes can reference it.
      </p>

      {errorMsg && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-[var(--danger-bg)] border border-[var(--danger-border)] text-sm text-[var(--danger-text)]"
        >
          {errorMsg}
        </div>
      )}

      <div className="space-y-4">
        {document.pages.map((page) => {
          const isFocused = focusPageNumber === page.pageNumber;
          return (
            <article
              key={page.pageNumber}
              ref={(el) => {
                pageRefs.current[page.pageNumber] = el;
              }}
              className={`ll-card rounded-xl p-5 space-y-4 ${
                isFocused ? 'ring-2 ring-[var(--accent-teal)]' : ''
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <FileText className="w-4 h-4 text-[var(--accent-teal)]" aria-hidden="true" />
                  <span className="font-semibold text-[var(--text-primary)] tabular-nums">
                    Page {page.pageNumber}
                  </span>
                  <span className="text-[var(--text-secondary)] opacity-60" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-[var(--text-secondary)] tabular-nums">
                    {page.charCount.toLocaleString()} characters
                  </span>
                </div>

                {page.lowConfidence && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[var(--warning-bg)] border border-[var(--warning-border)] text-xs font-medium text-[var(--warning-text)]">
                    <AlertTriangle className="w-3.5 h-3.5 text-[var(--warning-amber)] shrink-0" aria-hidden="true" />
                    <span>Low confidence (OCR fallback)</span>
                  </span>
                )}
              </div>

              {page.confidenceReason && (
                <p className="text-xs text-[var(--warning-text)] bg-[var(--warning-bg)] border border-[var(--warning-border)] rounded-lg px-3 py-2">
                  {page.confidenceReason}. Please double-check equations and subscripts against your textbook.
                </p>
              )}

              <pre className="whitespace-pre-wrap font-sans text-[15px] leading-relaxed text-[var(--text-primary)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] rounded-lg p-4 max-h-60 overflow-y-auto">
                {page.text}
              </pre>

              <div className="pt-1 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor={`diagram-note-${page.pageNumber}`}
                    className="text-sm font-medium text-[var(--text-primary)]"
                  >
                    Diagram description for Page {page.pageNumber} (optional)
                  </label>
                  <VoiceMicButton
                    label="Dictate description"
                    onTranscript={(spoken) =>
                      setDrafts((prev) => ({
                        ...prev,
                        [page.pageNumber]: prev[page.pageNumber]
                          ? `${prev[page.pageNumber]} ${spoken}`
                          : spoken,
                      }))
                    }
                  />
                </div>
                <textarea
                  id={`diagram-note-${page.pageNumber}`}
                  rows={2}
                  value={drafts[page.pageNumber] ?? ''}
                  onChange={(e) =>
                    setDrafts((prev) => ({ ...prev, [page.pageNumber]: e.target.value }))
                  }
                  placeholder="Example: Common-emitter NPN BJT amplifier with voltage-divider bias resistors R1 and R2..."
                  className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/60"
                />
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={savingPage === page.pageNumber}
                    onClick={() => void handleSaveDiagramNote(page)}
                    className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 text-sm font-medium text-white bg-[var(--accent-teal)] rounded-lg hover:bg-[var(--accent-teal-hover)] disabled:opacity-60 transition-colors duration-150 cursor-pointer"
                  >
                    <Save className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>
                      {savingPage === page.pageNumber ? 'Saving...' : 'Save diagram description'}
                    </span>
                  </button>
                  {savedPage === page.pageNumber && (
                    <span className="inline-flex items-center gap-1.5 text-sm text-[var(--success-text)] font-medium">
                      <Check className="w-4 h-4" aria-hidden="true" />
                      Saved to Page {page.pageNumber}
                    </span>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
