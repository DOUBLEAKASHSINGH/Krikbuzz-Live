import { useEffect, useRef, useState } from 'react';
import { getWebSocketUrl } from '../lib/api';
import { deriveQuickScorecard } from '../lib/scorecard';
import type {
  BallData,
  ChatMessage,
  ConnectionStatus,
  InningsSummaryData,
  LeaderboardEntry,
  MatchScorecard,
} from '../types/match';

const INITIAL_BACKOFF_MS = 500;
const MAX_BACKOFF_MS = 15_000;

interface MatchSocketState {
  balls: BallData[];
  lastSeq: number;
  scorecard: MatchScorecard | null;
  liveLeaderboard: LeaderboardEntry[] | null;
  liveChatMessages: ChatMessage[];
  inningsSummaries: Record<number, InningsSummaryData>;
  matchResult: string | null;
  instanceId: string | null;
  connectionStatus: ConnectionStatus;
}

function createInitialState(): MatchSocketState {
  return {
    balls: [],
    lastSeq: 0,
    scorecard: null,
    liveLeaderboard: null,
    liveChatMessages: [],
    inningsSummaries: {},
    matchResult: null,
    instanceId: null,
    connectionStatus: navigator.onLine ? 'reconnecting' : 'offline',
  };
}

function isBallData(value: unknown): value is BallData & { scorecard?: MatchScorecard } {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const obj = value as Record<string, unknown>;
  return (
    obj.type === 'ball' &&
    typeof obj.seq === 'number' &&
    typeof obj.innings === 'number' &&
    typeof obj.over === 'number'
  );
}

function mergeBall(existing: readonly BallData[], incoming: BallData): BallData[] {
  const index = existing.findIndex((item) => item.seq === incoming.seq);
  if (index !== -1) {
    const current = existing[index];
    if (current && current.commentary === incoming.commentary) {
      return existing as BallData[];
    }
    const copy = existing.slice();
    copy[index] = { ...current, ...incoming };
    return copy;
  }

  const last = existing[existing.length - 1];
  if (!last || incoming.seq > last.seq) {
    return [...existing, incoming];
  }

  return [...existing, incoming].sort((a, b) => a.seq - b.seq);
}

function mergeChatMessage(existing: readonly ChatMessage[], incoming: ChatMessage): ChatMessage[] {
  if (existing.some((item) => item.id === incoming.id)) {
    return existing as ChatMessage[];
  }
  return [...existing, incoming];
}

export function useMatchSocket(matchId: string): MatchSocketState {
  const [state, setState] = useState<MatchSocketState>(createInitialState);
  const lastSeqRef = useRef<number>(0);
  const activeMatchRef = useRef<string>(matchId);

  useEffect(() => {
    activeMatchRef.current = matchId;
    lastSeqRef.current = 0;
    setState(createInitialState());

    let disposed = false;
    let attempt = 0;
    let currentSocket: WebSocket | null = null;
    let reconnectTimer: number | null = null;

    const clearReconnectTimer = () => {
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
    };

    const scheduleReconnect = () => {
      if (disposed) {
        return;
      }
      clearReconnectTimer();
      if (!navigator.onLine) {
        setState((prev) => ({ ...prev, connectionStatus: 'offline' }));
        return;
      }
      const baseDelay = Math.min(MAX_BACKOFF_MS, INITIAL_BACKOFF_MS * 2 ** attempt);
      const jitter = Math.floor(Math.random() * 250);
      attempt += 1;
      setState((prev) => ({ ...prev, connectionStatus: 'reconnecting' }));
      reconnectTimer = window.setTimeout(() => {
        connect();
      }, baseDelay + jitter);
    };

    const connect = () => {
      if (disposed || activeMatchRef.current !== matchId) {
        return;
      }
      clearReconnectTimer();

      const socket = new WebSocket(getWebSocketUrl(matchId, lastSeqRef.current));
      currentSocket = socket;

      socket.addEventListener('open', () => {
        if (disposed || currentSocket !== socket) {
          socket.close();
          return;
        }
        attempt = 0;
        setState((prev) => ({ ...prev, connectionStatus: 'live' }));
      });

      socket.addEventListener('message', (event) => {
        if (disposed || activeMatchRef.current !== matchId || typeof event.data !== 'string') {
          return;
        }

        let payload: unknown;
        try {
          payload = JSON.parse(event.data);
        } catch {
          return;
        }

        if (typeof payload !== 'object' || payload === null) {
          return;
        }
        const record = payload as Record<string, unknown>;

        if (record.type === 'connected') {
          const instanceId = typeof record.instanceId === 'string' ? record.instanceId : null;
          setState((prev) => ({ ...prev, instanceId, connectionStatus: 'live' }));
          return;
        }

        if (isBallData(record)) {
          const incomingBall: BallData = {
            id: String(record.id ?? `ball-${record.seq}`),
            matchId: String(record.matchId ?? matchId),
            seq: record.seq,
            innings: record.innings,
            over: record.over,
            ballInOver: Number(record.ballInOver ?? 1),
            isLegal: Boolean(record.isLegal ?? true),
            runsOffBat: Number(record.runsOffBat ?? 0),
            extras: Number(record.extras ?? 0),
            extraType: (record.extraType as BallData['extraType']) ?? 'NONE',
            isWicket: Boolean(record.isWicket ?? false),
            wicketType: typeof record.wicketType === 'string' ? record.wicketType : null,
            batterName: String(record.batterName ?? 'Batter'),
            bowlerName: String(record.bowlerName ?? 'Bowler'),
            commentary: typeof record.commentary === 'string' ? record.commentary : null,
            createdAt: typeof record.createdAt === 'string' ? record.createdAt : new Date().toISOString(),
          };
          const serverScorecard = record.scorecard;

          if (incomingBall.seq > lastSeqRef.current) {
            lastSeqRef.current = incomingBall.seq;
          }

          setState((prev) => {
            const nextBalls = mergeBall(prev.balls, incomingBall);
            const nextLastSeq = Math.max(prev.lastSeq, incomingBall.seq);
            return {
              ...prev,
              balls: nextBalls,
              lastSeq: nextLastSeq,
              scorecard: serverScorecard ?? deriveQuickScorecard(nextBalls),
            };
          });
          return;
        }

        if (
          record.type === 'commentary' &&
          typeof record.seq === 'number' &&
          typeof record.commentary === 'string'
        ) {
          const targetSeq = record.seq;
          const commentaryText = record.commentary;
          setState((prev) => ({
            ...prev,
            balls: prev.balls.map((ball) =>
              ball.seq === targetSeq ? { ...ball, commentary: commentaryText } : ball,
            ),
          }));
          return;
        }

        if (record.type === 'chat' && typeof record.message === 'object' && record.message !== null) {
          const msg = record.message as Record<string, unknown>;
          if (
            typeof msg.id === 'string' &&
            typeof msg.userId === 'string' &&
            typeof msg.userName === 'string' &&
            typeof msg.text === 'string'
          ) {
            const chatMsg: ChatMessage = {
              id: msg.id,
              userId: msg.userId,
              userName: msg.userName,
              text: msg.text,
              createdAt:
                typeof msg.createdAt === 'string' ? msg.createdAt : new Date().toISOString(),
            };
            setState((prev) => ({
              ...prev,
              liveChatMessages: mergeChatMessage(prev.liveChatMessages, chatMsg),
            }));
          }
          return;
        }

        if (record.type === 'leaderboard' && Array.isArray(record.entries)) {
          setState((prev) => ({
            ...prev,
            liveLeaderboard: record.entries as LeaderboardEntry[],
          }));
          return;
        }

        if (
          record.type === 'innings_summary' &&
          typeof record.innings === 'number' &&
          typeof record.summaryText === 'string'
        ) {
          const inningsNum = record.innings;
          const highlights = Array.isArray(record.highlights)
            ? record.highlights.filter((item): item is string => typeof item === 'string')
            : [];
          const summaryText = record.summaryText;
          setState((prev) => ({
            ...prev,
            inningsSummaries: {
              ...prev.inningsSummaries,
              [inningsNum]: {
                innings: inningsNum,
                summaryText,
                highlights,
              },
            },
          }));
          return;
        }

        if (record.type === 'match_end') {
          const result = typeof record.result === 'string' ? record.result : 'Match completed';
          const serverScorecard =
            typeof record.scorecard === 'object' && record.scorecard !== null
              ? (record.scorecard as MatchScorecard)
              : undefined;
          setState((prev) => ({
            ...prev,
            matchResult: result,
            ...(serverScorecard ? { scorecard: serverScorecard } : {}),
          }));
          return;
        }

        if (record.type === 'match_reset') {
          lastSeqRef.current = 0;
          setState((prev) => ({
            ...prev,
            balls: [],
            lastSeq: 0,
            scorecard: deriveQuickScorecard([]),
            inningsSummaries: {},
            matchResult: null,
            liveLeaderboard: [],
          }));
        }
      });

      socket.addEventListener('close', () => {
        if (currentSocket !== socket) {
          return;
        }
        currentSocket = null;
        if (!disposed) {
          scheduleReconnect();
        }
      });

      socket.addEventListener('error', () => {
        // The close handler immediately triggers exponential backoff reconnection.
      });
    };

    const handleOnline = () => {
      attempt = 0;
      if (!currentSocket) {
        connect();
      }
    };

    const handleOffline = () => {
      clearReconnectTimer();
      setState((prev) => ({ ...prev, connectionStatus: 'offline' }));
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    connect();

    return () => {
      disposed = true;
      clearReconnectTimer();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (currentSocket) {
        currentSocket.close();
        currentSocket = null;
      }
    };
  }, [matchId]);

  return state;
}
