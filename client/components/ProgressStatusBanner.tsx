import { useEffect, useState } from 'react';

interface ProgressStatusBannerProps {
  completed: number;
  total: number;
  statusMessage?: string | null;
  loading: boolean;
}

export function ProgressStatusBanner({
  completed,
  total,
  statusMessage,
  loading,
}: ProgressStatusBannerProps) {
  const [elapsedSec, setElapsedSec] = useState(0);
  const [lastAnnouncedCompleted, setLastAnnouncedCompleted] = useState(-1);
  const [announcement, setAnnouncement] = useState('');

  useEffect(() => {
    if (!loading) {
      setElapsedSec(0);
      return;
    }
    const timer = setInterval(() => {
      setElapsedSec((s) => s + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [loading]);

  useEffect(() => {
    if (!loading) return;
    const pct = total > 0 ? Math.round((completed / total) * 100) : 0;
    if (
      completed !== lastAnnouncedCompleted &&
      (completed === 1 || completed === total || elapsedSec % 5 === 0)
    ) {
      setLastAnnouncedCompleted(completed);
      setAnnouncement(
        statusMessage ||
          `Progress: Section ${completed} of ${total} ready (${pct} percent). Elapsed time: ${elapsedSec} seconds.`
      );
    }
  }, [completed, total, loading, elapsedSec, statusMessage, lastAnnouncedCompleted]);

  if (!loading && completed === 0) return null;

  const pct =
    total > 0
      ? Math.min(100, Math.max(0, Math.round((completed / total) * 100)))
      : loading
        ? 15
        : 100;

  return (
    <div className="ll-card rounded-xl p-4 space-y-2 border border-[var(--border-strong)] bg-[var(--bg-callout)]">
      <div className="flex flex-wrap items-center justify-between text-xs font-semibold text-[var(--text-primary)]">
        <span>
          {statusMessage || (total > 0 ? `Section ${completed} of ${total}` : 'Processing...')}
        </span>
        <span className="tabular-nums font-mono text-[var(--text-secondary)]">
          Elapsed: {elapsedSec}s
        </span>
      </div>
      <div
        className="w-full h-2.5 bg-[var(--bg-subtle)] rounded-full overflow-hidden"
        role="progressbar"
        aria-valuenow={completed}
        aria-valuemin={0}
        aria-valuemax={total || 100}
      >
        <div
          className="h-full bg-[var(--accent-teal)] transition-all duration-300"
          style={{ width: `${pct}%` }}
        />
      </div>
      <div aria-live="polite" className="sr-only">
        {announcement}
      </div>
    </div>
  );
}
