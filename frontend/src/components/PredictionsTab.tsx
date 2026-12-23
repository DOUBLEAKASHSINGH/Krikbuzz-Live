import { useState } from 'react';
import { ApiError, submitPrediction } from '../lib/api';
import { getActiveOver } from '../lib/scorecard';
import type {
  AuthUser,
  BallData,
  LeaderboardEntry,
  MatchSummary,
  PredictionBucket,
  PredictionRecord,
} from '../types/match';
import { EmptyState, LeaderboardSkeleton, StatusBanner } from './Skeletons';

const BUCKETS: readonly { value: PredictionBucket; label: string; hint: string }[] = [
  { value: '0-5', label: '0–5 runs', hint: 'Tight over' },
  { value: '6-10', label: '6–10 runs', hint: 'Balanced over' },
  { value: '11+', label: '11+ runs', hint: 'Big hitting' },
];

interface PredictionsTabProps {
  matchId: string;
  match: MatchSummary | null;
  balls: readonly BallData[];
  currentInnings: number;
  leaderboard: readonly LeaderboardEntry[];
  isLoadingLeaderboard: boolean;
  leaderboardError: string | null;
  token: string | null;
  user: AuthUser | null;
  onOpenAuth: () => void;
  userPredictions: readonly PredictionRecord[];
  onPredictionSubmitted: (record: PredictionRecord) => void;
}

export function PredictionsTab({
  matchId,
  match,
  balls,
  currentInnings,
  leaderboard,
  isLoadingLeaderboard,
  leaderboardError,
  token,
  user,
  onOpenAuth,
  userPredictions,
  onPredictionSubmitted,
}: PredictionsTabProps) {
  const [submittingBucket, setSubmittingBucket] = useState<PredictionBucket | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const liveActiveOver = Math.max(match?.currentOver ?? 0, getActiveOver(balls, currentInnings));
  const targetOver = liveActiveOver + 1;
  const isMatchCompleted = match?.status === 'COMPLETED';
  const existingPick = userPredictions.find(
    (item) => item.innings === currentInnings && item.over === targetOver,
  );
  const isLocked = isMatchCompleted || Boolean(existingPick);

  const handlePredict = async (bucket: PredictionBucket) => {
    setErrorMessage(null);
    setSuccessMessage(null);

    if (!token || !user) {
      onOpenAuth();
      return;
    }

    setSubmittingBucket(bucket);
    try {
      const created = await submitPrediction(
        matchId,
        {
          innings: currentInnings,
          over: targetOver,
          bucket,
        },
        token,
      );
      onPredictionSubmitted(created);
      setSuccessMessage(`Locked in ${bucket} runs for Innings ${currentInnings}, Over ${targetOver}.`);
    } catch (error) {
      if (error instanceof ApiError) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage('Could not submit prediction. Please try again.');
      }
    } finally {
      setSubmittingBucket(null);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <section className="surface-card rounded-2xl p-4" aria-labelledby="predict-heading">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id="predict-heading" className="text-base font-bold tracking-tight">
              Predict Over {targetOver}
            </h2>
            <p className="text-muted text-xs">
              Innings {currentInnings} &bull; 10 pts exact &bull; 3 pts adjacent
            </p>
          </div>
          {isMatchCompleted ? (
            <span className="badge-err rounded-full px-2.5 py-0.5 text-xs font-semibold">
              Match ended
            </span>
          ) : existingPick ? (
            <span className="badge-ok rounded-full px-2.5 py-0.5 text-xs font-semibold">
              Picked {existingPick.bucket}
            </span>
          ) : (
            <span className="badge-info rounded-full px-2.5 py-0.5 text-xs font-semibold">
              Open
            </span>
          )}
        </div>

        {errorMessage && (
          <div className="mt-3">
            <StatusBanner tone="warn" message={errorMessage} onDismiss={() => setErrorMessage(null)} />
          </div>
        )}

        {successMessage && (
          <div className="badge-ok mt-3 rounded-xl px-3 py-2 text-xs font-medium" role="status">
            {successMessage}
          </div>
        )}

        <div className="mt-3 grid grid-cols-3 gap-2">
          {BUCKETS.map((bucket) => {
            const isPicked = existingPick?.bucket === bucket.value;
            return (
              <button
                key={bucket.value}
                type="button"
                disabled={isLocked || submittingBucket !== null}
                onClick={() => void handlePredict(bucket.value)}
                aria-pressed={isPicked}
                className={`flex cursor-pointer flex-col items-center justify-center rounded-xl px-2 py-3 text-center transition disabled:cursor-not-allowed ${
                  isPicked
                    ? 'btn-primary ring-2 ring-emerald-400'
                    : 'surface-muted hover:brightness-95 disabled:opacity-60'
                }`}
              >
                <span className="text-sm font-bold tabular-nums">{bucket.label}</span>
                <span className={`mt-0.5 text-[11px] ${isPicked ? 'text-emerald-100' : 'text-muted'}`}>
                  {submittingBucket === bucket.value ? 'Saving...' : bucket.hint}
                </span>
              </button>
            );
          })}
        </div>

        {!user && (
          <button
            type="button"
            onClick={onOpenAuth}
            className="btn-secondary mt-3 w-full cursor-pointer rounded-xl px-3 py-2 text-xs font-semibold"
          >
            Sign in to submit predictions
          </button>
        )}

        {userPredictions.length > 0 && (
          <div className="mt-4 border-t border-[var(--border-subtle)] pt-3">
            <h3 className="text-muted text-xs font-semibold tracking-wide uppercase">
              Your picks
            </h3>
            <ul className="mt-2 flex flex-wrap gap-2">
              {userPredictions.map((pick) => (
                <li
                  key={pick.id}
                  className="surface-muted inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium tabular-nums"
                >
                  <span>
                    Inn {pick.innings} Ov {pick.over}:
                  </span>
                  <span className="font-bold">{pick.bucket}</span>
                  {pick.pointsAwarded !== null && (
                    <span className="text-emerald-700 dark:text-emerald-300">
                      +{pick.pointsAwarded}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <section className="surface-card rounded-2xl p-4" aria-labelledby="leaderboard-heading">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 id="leaderboard-heading" className="text-base font-bold tracking-tight">
            Live Leaderboard
          </h2>
          <span className="text-muted text-xs tabular-nums">{leaderboard.length} players</span>
        </div>

        {leaderboardError && (
          <StatusBanner tone="error" title="Leaderboard unavailable" message={leaderboardError} />
        )}

        {isLoadingLeaderboard ? (
          <LeaderboardSkeleton />
        ) : leaderboard.length === 0 ? (
          <EmptyState
            title="No scores on the board yet"
            description="Predictions are scored at the end of every over. Make a pick above to climb the board."
          />
        ) : (
          <ol className="flex flex-col gap-2">
            {leaderboard.map((entry, idx) => {
              const isMe = user?.id === entry.userId;
              return (
                <li
                  key={entry.userId}
                  className={`flex items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-sm ${
                    isMe
                      ? 'badge-ok font-semibold ring-1 ring-emerald-500/40'
                      : 'surface-muted'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-black/10 text-xs font-bold tabular-nums">
                      {idx + 1}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-medium">
                        {entry.name}
                        {isMe ? ' (you)' : ''}
                      </p>
                      <p className="text-xs opacity-75 tabular-nums">
                        {entry.correctPredictions} exact
                      </p>
                    </div>
                  </div>
                  <span className="shrink-0 text-sm font-bold tabular-nums">
                    {entry.points} pts
                  </span>
                </li>
              );
            })}
          </ol>
        )}
      </section>
    </div>
  );
}
