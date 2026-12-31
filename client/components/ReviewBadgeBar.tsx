import { AlertTriangle, CheckCircle2 } from 'lucide-react';

interface ReviewBadgeBarProps {
  reviewed: boolean;
  onToggle: () => void;
  contextLabel: string;
}

export function ReviewBadgeBar({ reviewed, onToggle, contextLabel }: ReviewBadgeBarProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-4 mb-6">
      <div className="flex flex-wrap items-center gap-2.5 text-sm">
        {reviewed ? (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[var(--success-bg)] border border-[var(--success-border)] text-[var(--success-text)] font-medium">
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Faculty reviewed</span>
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[var(--warning-bg)] border border-[var(--warning-border)] text-[var(--warning-text)] font-medium">
            <AlertTriangle className="w-4 h-4 text-[var(--warning-amber)] shrink-0" aria-hidden="true" />
            <span>Machine-generated, not yet reviewed</span>
          </span>
        )}
        <span className="text-[var(--text-secondary)] opacity-60" aria-hidden="true">
          ·
        </span>
        <span className="text-[var(--text-secondary)]">{contextLabel}</span>
      </div>

      <button
        type="button"
        onClick={onToggle}
        aria-pressed={reviewed}
        className={`inline-flex items-center gap-2 min-h-[44px] px-4 py-2 text-sm font-medium rounded-lg border transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
          reviewed
            ? 'bg-[var(--success-bg)] border-[var(--success-border)] text-[var(--success-text)] hover:opacity-90'
            : 'bg-[var(--bg-surface)] border-[var(--border-strong)] text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
        }`}
      >
        <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>{reviewed ? 'Reviewed (Mark unreviewed)' : 'Mark as reviewed'}</span>
      </button>
    </div>
  );
}
