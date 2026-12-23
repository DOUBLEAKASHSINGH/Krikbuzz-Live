import { getBallBadgeLabel, getBallBadgeTone } from '../lib/scorecard';
import type {
  AuthUser,
  BallData,
  ConnectionStatus,
  MatchScorecard,
  MatchSummary,
} from '../types/match';

interface ScoreboardHeaderProps {
  matches: readonly MatchSummary[];
  selectedMatchId: string;
  onSelectMatch: (matchId: string) => void;
  scorecard: MatchScorecard | null;
  recentBalls: readonly BallData[];
  matchResult: string | null;
  connectionStatus: ConnectionStatus;
  instanceId: string | null;
  isLoadingMatches: boolean;
  user: AuthUser | null;
  onOpenAuth: () => void;
}

function getConnectionMeta(status: ConnectionStatus): { label: string; dotClass: string; pillClass: string } {
  if (status === 'live') {
    return {
      label: 'Live',
      dotClass: 'bg-emerald-300 animate-pulse',
      pillClass: 'bg-emerald-900/70 text-emerald-100 ring-emerald-300/35',
    };
  }
  if (status === 'reconnecting') {
    return {
      label: 'Reconnecting',
      dotClass: 'bg-amber-300 animate-pulse',
      pillClass: 'bg-amber-950/70 text-amber-100 ring-amber-300/35',
    };
  }
  return {
    label: 'Offline',
    dotClass: 'bg-rose-400',
    pillClass: 'bg-rose-950/70 text-rose-100 ring-rose-300/35',
  };
}

export function ScoreboardHeader({
  matches,
  selectedMatchId,
  onSelectMatch,
  scorecard,
  recentBalls,
  matchResult,
  connectionStatus,
  instanceId,
  isLoadingMatches,
  user,
  onOpenAuth,
}: ScoreboardHeaderProps) {
  const activeMatch = matches.find((match) => match.id === selectedMatchId) ?? matches[0] ?? null;
  const conn = getConnectionMeta(connectionStatus);
  const currentInnings = scorecard?.currentInnings ?? activeMatch?.currentInnings ?? 1;
  const battingTeam = activeMatch
    ? currentInnings === 1
      ? activeMatch.teamA
      : activeMatch.teamB
    : 'IND';
  const bowlingTeam = activeMatch
    ? currentInnings === 1
      ? activeMatch.teamB
      : activeMatch.teamA
    : 'AUS';

  const lastSix = recentBalls.slice(-6);

  return (
    <header className="site-header sticky top-0 z-20 shadow-md">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-400/20 ring-1 ring-emerald-300/40">
              <svg
                viewBox="0 0 24 24"
                className="h-5 w-5 text-emerald-200"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="9" />
                <path d="M8.5 4.2c1.8 3.2 1.8 12.4 0 15.6" strokeDasharray="2 2" />
                <path d="M15.5 4.2c-1.8 3.2-1.8 12.4 0 15.6" strokeDasharray="2 2" />
              </svg>
            </span>
            <div className="min-w-0">
              <span className="block text-sm font-bold tracking-tight sm:text-base">
                Krikbuzz Live
              </span>
            </div>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ${conn.pillClass}`}
              title={instanceId ? `Connected to ${instanceId}` : undefined}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${conn.dotClass}`} aria-hidden="true" />
              {conn.label}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {matches.length > 0 && (
              <div>
                <label htmlFor="match-selector" className="visually-hidden">
                  Select match
                </label>
                <select
                  id="match-selector"
                  name="match"
                  value={selectedMatchId}
                  onChange={(event) => onSelectMatch(event.target.value)}
                  className="rounded-lg bg-emerald-950/75 px-2.5 py-1.5 text-xs font-medium text-emerald-50 ring-1 ring-emerald-300/30 focus-visible:outline-2 focus-visible:outline-emerald-300"
                >
                  {matches.map((match) => (
                    <option key={match.id} value={match.id} className="bg-emerald-950 text-white">
                      {match.teamA} vs {match.teamB} ({match.id})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <button
              type="button"
              onClick={onOpenAuth}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-950 transition hover:bg-white focus-visible:outline-2 focus-visible:outline-emerald-300"
            >
              {user ? (
                <>
                  <span className="max-w-28 truncate">{user.name}</span>
                  <span className="text-emerald-700">&bull; Account</span>
                </>
              ) : (
                'Sign in'
              )}
            </button>
          </div>
        </div>

        <div
          aria-live="polite"
          aria-atomic="false"
          className="flex flex-col gap-2 rounded-xl bg-emerald-950/55 px-3.5 py-2.5 ring-1 ring-emerald-300/20 sm:flex-row sm:items-center sm:justify-between"
        >
          {isLoadingMatches && !scorecard ? (
            <div className="flex w-full animate-pulse items-center justify-between gap-4 py-1">
              <div className="h-6 w-36 rounded bg-emerald-800/70" />
              <div className="h-6 w-28 rounded bg-emerald-800/70" />
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h1 className="text-lg font-bold tracking-tight text-white tabular-nums sm:text-2xl">
                  {battingTeam}{' '}
                  <span className="text-emerald-300">
                    {scorecard?.totalRuns ?? 0}/{scorecard?.wickets ?? 0}
                  </span>
                </h1>
                <span className="text-sm font-medium text-emerald-100 tabular-nums">
                  ({scorecard?.overs ?? '0.0'} ov)
                </span>
                <span className="text-xs font-medium text-emerald-200/90 tabular-nums">
                  RR {(scorecard?.runRate ?? 0).toFixed(2)}
                </span>
                <span className="text-xs text-emerald-200/80">
                  vs {bowlingTeam} &bull; Inn {currentInnings}
                </span>
                {scorecard?.target !== null && scorecard?.target !== undefined && (
                  <span className="rounded-full bg-amber-400/20 px-2 py-0.5 text-xs font-semibold text-amber-200 tabular-nums ring-1 ring-amber-300/30">
                    Target {scorecard.target}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5" aria-label="Recent 6 balls">
                <span className="mr-1 text-[11px] font-medium tracking-wide text-emerald-200/80 uppercase">
                  Last 6
                </span>
                {lastSix.length === 0 ? (
                  <span className="text-xs text-emerald-200/70">Waiting for first ball</span>
                ) : (
                  lastSix.map((ball) => (
                    <span
                      key={ball.seq}
                      title={`Over ${ball.over}.${ball.ballInOver}: ${ball.commentary ?? ball.batterName}`}
                      className={`${getBallBadgeTone(ball)} inline-flex min-w-7 items-center justify-center rounded-full px-1.5 py-0.5 text-xs font-bold tabular-nums`}
                    >
                      {getBallBadgeLabel(ball)}
                    </span>
                  ))
                )}
              </div>
            </>
          )}
        </div>

        {matchResult && (
          <p className="rounded-lg bg-amber-400/20 px-3 py-1.5 text-center text-xs font-semibold text-amber-100 ring-1 ring-amber-300/35">
            {matchResult}
          </p>
        )}
      </div>
    </header>
  );
}
