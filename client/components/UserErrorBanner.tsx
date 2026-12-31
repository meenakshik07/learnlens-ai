import { AlertCircle, RefreshCw } from 'lucide-react';

interface UserErrorBannerProps {
  title?: string;
  message?: string | null;
  onRetry?: () => void;
}

export function UserErrorBanner({
  title = 'Unable to complete request',
  message,
  onRetry,
}: UserErrorBannerProps) {
  return (
    <div
      role="alert"
      className="ll-card rounded-2xl p-6 border border-[var(--danger-border)] space-y-4 bg-[var(--danger-bg)] text-[var(--danger-text)]"
    >
      <div className="flex items-start gap-3">
        <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
        <div className="space-y-1.5">
          <h3 className="font-display font-semibold text-lg">
            {title}
          </h3>
          <p className="text-sm leading-relaxed">
            {message || 'We encountered a temporary connection issue while processing your study request.'}
          </p>
          <p className="text-xs font-medium opacity-90 pt-0.5">
            What to do next: Please verify your network connection or API keys in Settings, then try again.
          </p>
        </div>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-2 min-h-[42px] px-5 py-2.5 text-sm font-semibold text-white bg-[var(--accent-teal)] rounded-xl hover:bg-[var(--accent-teal-hover)] cursor-pointer shadow-xs"
        >
          <RefreshCw className="w-4 h-4" aria-hidden="true" />
          <span>Try again</span>
        </button>
      )}
    </div>
  );
}
