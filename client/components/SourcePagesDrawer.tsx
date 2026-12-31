import { X } from 'lucide-react';
import { useEffect } from 'react';
import type { UploadedDocument } from '../types';
import { ExtractedPagesView } from './ExtractedPagesView';

interface SourcePagesDrawerProps {
  open: boolean;
  onClose: () => void;
  document: UploadedDocument;
  onDocumentUpdated: (doc: UploadedDocument) => void;
  focusPageNumber?: number | null;
}

export function SourcePagesDrawer({
  open,
  onClose,
  document,
  onDocumentUpdated,
  focusPageNumber = null,
}: SourcePagesDrawerProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="fixed inset-0 bg-slate-950/45 transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="source-pages-drawer-title"
        className="relative z-10 w-full max-w-2xl bg-[var(--bg-page)] border-l border-[var(--border-subtle)] h-full flex flex-col shadow-2xl"
      >
        <div className="px-6 py-4 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-4 shrink-0">
          <div>
            <h2
              id="source-pages-drawer-title"
              className="font-display text-xl font-semibold text-[var(--text-primary)]"
            >
              Source pages ({document.pageCount})
            </h2>
            <p className="text-xs text-[var(--text-secondary)] truncate max-w-md">
              {document.fileName}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close source pages drawer"
            title="Close source pages drawer"
            className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors duration-150 cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          <ExtractedPagesView
            document={document}
            onDocumentUpdated={onDocumentUpdated}
            focusPageNumber={focusPageNumber}
          />
        </div>
      </div>
    </div>
  );
}
