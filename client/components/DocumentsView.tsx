import { FileText, FolderOpen, Search, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { UploadedDocument } from '../types';

interface DocumentsViewProps {
  documents: UploadedDocument[];
  activeDocumentId: string | null;
  onSelectDocument: (doc: UploadedDocument) => void;
  onDeleteDocument: (docId: string) => void;
  onGoToUpload: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function DocumentsView({
  documents,
  activeDocumentId,
  onSelectDocument,
  onDeleteDocument,
  onGoToUpload,
}: DocumentsViewProps) {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return documents;
    return documents.filter(
      (d) => d.title.toLowerCase().includes(q) || d.fileName.toLowerCase().includes(q)
    );
  }, [documents, query]);

  return (
    <section aria-label="My documents" className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-page-title text-2xl sm:text-3xl font-semibold text-[var(--text-primary)]">
            My documents
          </h1>
          <p className="text-[17px] text-[var(--text-secondary)] mt-1">
            Chapters and lecture pages stored locally in this browser for quick revision.
          </p>
        </div>
        <button
          type="button"
          onClick={onGoToUpload}
          className="ll-btn-primary"
        >
          Upload new chapter
        </button>
      </div>

      {documents.length > 0 && (
        <div className="relative max-w-md">
          <Search
            className="w-4 h-4 text-[var(--text-secondary)] absolute left-3.5 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search saved chapters..."
            aria-label="Search saved chapters"
            className="w-full min-h-[44px] pl-10 pr-4 py-2 text-sm rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/60"
          />
        </div>
      )}

      {documents.length === 0 ? (
        <div className="ll-card rounded-2xl p-10 text-center space-y-3">
          <FolderOpen className="w-8 h-8 text-[var(--text-secondary)] mx-auto" aria-hidden="true" />
          <h2 className="font-display text-lg font-semibold text-[var(--text-primary)]">
            No saved chapters yet
          </h2>
          <p className="text-base text-[var(--text-secondary)] max-w-md mx-auto">
            Upload a PDF textbook chapter or scanned lecture image to begin studying.
          </p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="ll-card rounded-2xl p-8 text-center text-[var(--text-secondary)]">
          No documents matched &ldquo;{query}&rdquo;.
        </div>
      ) : (
        <div className="ll-card rounded-2xl divide-y divide-[var(--border-subtle)] overflow-hidden">
          {filtered.map((doc) => {
            const isActive = doc.id === activeDocumentId;
            const ocrPages = doc.pages.filter((p) => p.lowConfidence).length;
            return (
              <div
                key={doc.id}
                className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-[var(--bg-subtle)]/50 transition-colors duration-150"
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  <FileText
                    className="w-5 h-5 text-[var(--accent-teal)] shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <h2 className="font-display text-base font-semibold text-[var(--text-primary)] truncate">
                      {doc.title}
                    </h2>
                    <div className="flex flex-wrap items-center gap-2 text-sm text-[var(--text-secondary)] mt-0.5">
                      <span className="truncate max-w-[220px]">{doc.fileName}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        {doc.pageCount} page{doc.pageCount === 1 ? '' : 's'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{formatBytes(doc.sizeBytes)}</span>
                      {ocrPages > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[var(--warning-text)] tabular-nums font-medium">
                            {ocrPages} OCR page{ocrPages === 1 ? '' : 's'}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onSelectDocument(doc)}
                    className={isActive ? 'll-btn-primary' : 'll-btn-secondary'}
                  >
                    {isActive ? 'Currently open' : 'Open chapter'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteDocument(doc.id)}
                    aria-label={`Delete ${doc.title}`}
                    className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--danger-text)] hover:bg-[var(--danger-bg)] rounded-xl border border-transparent hover:border-[var(--danger-border)] transition-colors duration-150 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
