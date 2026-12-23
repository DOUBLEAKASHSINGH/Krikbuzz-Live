import { getBallBadgeLabel, getBallBadgeTone } from '../lib/scorecard';
import type { BallData, InningsSummaryData } from '../types/match';
import { EmptyState, FeedSkeleton, StatusBanner } from './Skeletons';

interface LiveFeedTabProps {
  balls: readonly BallData[];
  inningsSummaries: Readonly<Record<number, InningsSummaryData>>;
  matchResult: string | null;
  isLoading: boolean;
  error: string | null;
}

export function LiveFeedTab({
  balls,
  inningsSummaries,
  matchResult,
  isLoading,
  error,
}: LiveFeedTabProps) {
  const summaries = Object.values(inningsSummaries).sort((a, b) => b.innings - a.innings);
  const newestFirst = [...balls].reverse();

  return (
    <div className="flex flex-col gap-3">
      {error && <StatusBanner tone="error" title="Could not load match feed" message={error} />}

      {matchResult && (
        <div className="badge-warn rounded-2xl px-4 py-3 text-sm font-semibold" role="status">
          Match complete: {matchResult}
        </div>
      )}

      {summaries.map((summary) => (
        <article
          key={summary.innings}
          className="surface-card rounded-2xl border-l-4 border-l-emerald-500 p-4"
        >
          <p className="text-xs font-bold tracking-wide text-emerald-700 uppercase dark:text-emerald-300">
            Innings {summary.innings} AI Summary
          </p>
          <p className="mt-1.5 text-sm leading-relaxed">{summary.summaryText}</p>
          {summary.highlights.length > 0 && (
            <ul className="text-muted mt-2.5 list-disc space-y-1 pl-5 text-xs">
              {summary.highlights.map((highlight, idx) => (
                <li key={idx}>{highlight}</li>
              ))}
            </ul>
          )}
        </article>
      ))}

      {isLoading && balls.length === 0 ? (
        <FeedSkeleton />
      ) : newestFirst.length === 0 ? (
        <EmptyState
          title="No deliveries yet"
          description="As soon as the next ball is bowled, live commentary and scores will appear here automatically."
        />
      ) : (
        <ol className="flex flex-col gap-2.5" aria-label="Ball-by-ball commentary feed">
          {newestFirst.map((ball, index) => (
            <li
              key={ball.seq}
              className={`surface-card rounded-2xl p-3.5 transition ${
                index === 0 ? 'ring-1 ring-emerald-500/40' : ''
              }`}
            >
              <div className="flex items-start gap-3">
                <div className="flex shrink-0 flex-col items-center gap-1">
                  <span
                    className={`${getBallBadgeTone(ball)} inline-flex h-10 min-w-10 items-center justify-center rounded-full px-2 text-sm font-bold tabular-nums`}
                  >
                    {getBallBadgeLabel(ball)}
                  </span>
                  <span className="text-muted text-[11px] font-semibold tabular-nums">
                    {ball.over}.{ball.ballInOver}
                  </span>
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold">
                      {ball.bowlerName} <span className="text-muted font-normal">to</span>{' '}
                      {ball.batterName}
                    </p>
                    <span className="surface-muted text-muted rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums">
                      #{ball.seq} &bull; Inn {ball.innings}
                    </span>
                  </div>

                  <p className="mt-1 text-sm leading-relaxed">
                    {ball.commentary ??
                      (ball.isWicket
                        ? `Wicket! ${ball.batterName} dismissed.`
                        : `${ball.runsOffBat + ball.extras} run(s).`)}
                  </p>

                  {(ball.isWicket || ball.extraType !== 'NONE') && (
                    <div className="mt-1.5 flex flex-wrap gap-1.5 text-[11px] font-medium">
                      {ball.isWicket && (
                        <span className="badge-err rounded-full px-2 py-0.5">
                          Wicket{ball.wicketType ? ` · ${ball.wicketType}` : ''}
                        </span>
                      )}
                      {ball.extraType !== 'NONE' && (
                        <span className="badge-warn rounded-full px-2 py-0.5">
                          {ball.extraType.replace('_', ' ')} (+{ball.extras})
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
