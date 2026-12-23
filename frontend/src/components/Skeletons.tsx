interface AlertProps {
  tone?: 'error' | 'warn' | 'info';
  title?: string;
  message: string;
  onDismiss?: () => void;
}

export function StatusBanner({ tone = 'error', title, message, onDismiss }: AlertProps) {
  const toneClass =
    tone === 'warn' ? 'badge-warn' : tone === 'info' ? 'badge-info' : 'badge-err';

  return (
    <div
      role="alert"
      className={`${toneClass} flex items-start justify-between gap-3 rounded-xl px-3.5 py-2.5 text-sm`}
    >
      <div className="min-w-0">
        {title && <p className="font-semibold">{title}</p>}
        <p className={title ? 'mt-0.5' : ''}>{message}</p>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss notification"
          className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg hover:bg-black/10"
        >
          <svg
            viewBox="0 0 20 20"
            className="h-4 w-4"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
          >
            <path d="M5 5l10 10M15 5L5 15" strokeLinecap="round" />
          </svg>
        </button>
      )}
    </div>
  );
}

interface EmptyStateProps {
  title: string;
  description: string;
}

export function EmptyState({ title, description }: EmptyStateProps) {
  return (
    <div className="surface-muted rounded-2xl px-4 py-8 text-center">
      <p className="text-sm font-semibold">{title}</p>
      <p className="text-muted mx-auto mt-1 max-w-xs text-xs leading-relaxed">{description}</p>
    </div>
  );
}

export function FeedSkeleton() {
  return (
    <div className="flex flex-col gap-3" aria-busy="true" aria-label="Loading live feed">
      {[0, 1, 2, 3].map((item) => (
        <div key={item} className="surface-card animate-pulse rounded-2xl p-4">
          <div className="flex items-center gap-3">
            <div className="surface-muted h-10 w-10 shrink-0 rounded-full" />
            <div className="min-w-0 flex-1 space-y-2">
              <div className="surface-muted h-3 w-28 rounded" />
              <div className="surface-muted h-3 w-4/5 rounded" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

export function LeaderboardSkeleton() {
  return (
    <div className="flex flex-col gap-2" aria-busy="true" aria-label="Loading leaderboard">
      {[0, 1, 2].map((item) => (
        <div key={item} className="surface-muted flex animate-pulse items-center justify-between rounded-xl px-3 py-3">
          <div className="flex items-center gap-3">
            <div className="h-5 w-5 rounded bg-black/10" />
            <div className="h-3.5 w-28 rounded bg-black/10" />
          </div>
          <div className="h-4 w-12 rounded bg-black/10" />
        </div>
      ))}
    </div>
  );
}

export function ChatSkeleton() {
  return (
    <div className="flex flex-col gap-3" aria-busy="true" aria-label="Loading chat messages">
      {[0, 1, 2].map((item) => (
        <div key={item} className="surface-muted animate-pulse rounded-2xl p-3">
          <div className="h-3 w-24 rounded bg-black/10" />
          <div className="mt-2 h-3.5 w-3/4 rounded bg-black/10" />
        </div>
      ))}
    </div>
  );
}
