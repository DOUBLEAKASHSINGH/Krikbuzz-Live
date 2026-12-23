import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { AskMatchTab } from './components/AskMatchTab';
import { AuthModal } from './components/AuthModal';
import { ChatTab } from './components/ChatTab';
import { LiveFeedTab } from './components/LiveFeedTab';
import { PredictionsTab } from './components/PredictionsTab';
import { ScoreboardHeader } from './components/ScoreboardHeader';
import { StatusBanner } from './components/Skeletons';
import { useAuth } from './hooks/useAuth';
import { useMatchSocket } from './hooks/useMatchSocket';
import { fetchChatHistory, fetchLeaderboard, fetchMatches } from './lib/api';
import type {
  ChatMessage,
  LeaderboardEntry,
  MatchSummary,
  PredictionRecord,
  TabId,
} from './types/match';

const ALL_TABS: readonly { id: TabId; label: string }[] = [
  { id: 'feed', label: 'Live Feed' },
  { id: 'predictions', label: 'Predictions & Board' },
  { id: 'chat', label: 'Fan Chat' },
  { id: 'ask', label: 'Ask the Match' },
];

const DESKTOP_SIDE_TABS: readonly { id: Exclude<TabId, 'feed'>; label: string }[] = [
  { id: 'predictions', label: 'Predictions & Board' },
  { id: 'chat', label: 'Fan Chat' },
  { id: 'ask', label: 'Ask the Match' },
];

function useIsDesktop(): boolean {
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 1024px)').matches : false,
  );

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const handleChange = (event: MediaQueryListEvent) => setIsDesktop(event.matches);
    mq.addEventListener('change', handleChange);
    return () => {
      mq.removeEventListener('change', handleChange);
    };
  }, []);

  return isDesktop;
}

export function App() {
  const isDesktop = useIsDesktop();
  const auth = useAuth();

  const [matches, setMatches] = useState<MatchSummary[]>([]);
  const [selectedMatchId, setSelectedMatchId] = useState('demo');
  const [isLoadingMatches, setIsLoadingMatches] = useState(true);
  const [matchesError, setMatchesError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<TabId>('feed');
  const [sideTab, setSideTab] = useState<Exclude<TabId, 'feed'>>('predictions');
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const [initialLeaderboard, setInitialLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [isLoadingLeaderboard, setIsLoadingLeaderboard] = useState(true);
  const [leaderboardError, setLeaderboardError] = useState<string | null>(null);

  const [initialChat, setInitialChat] = useState<ChatMessage[]>([]);
  const [localSentChat, setLocalSentChat] = useState<ChatMessage[]>([]);
  const [isLoadingChat, setIsLoadingChat] = useState(true);
  const [chatError, setChatError] = useState<string | null>(null);

  const [userPredictions, setUserPredictions] = useState<PredictionRecord[]>([]);
  const [onlineSyncTick, setOnlineSyncTick] = useState(0);

  const tabButtonRefs = useRef<Partial<Record<TabId, HTMLButtonElement | null>>>({});

  const socket = useMatchSocket(selectedMatchId);

  useEffect(() => {
    const handleOnlineRefresh = () => setOnlineSyncTick((tick) => tick + 1);
    window.addEventListener('online', handleOnlineRefresh);
    return () => {
      window.removeEventListener('online', handleOnlineRefresh);
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setIsLoadingMatches(true);
    setMatchesError(null);

    fetchMatches(controller.signal)
      .then((list) => {
        if (controller.signal.aborted) {
          return;
        }
        setMatches(list);
        if (list.length > 0 && !list.some((m) => m.id === selectedMatchId)) {
          setSelectedMatchId(list[0]!.id);
        }
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted || !navigator.onLine) {
          return;
        }
        setMatchesError(
          error instanceof Error ? error.message : 'Unable to load matches from backend.',
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoadingMatches(false);
        }
      });

    return () => {
      controller.abort();
    };
    // Re-run on mount and when returning online; live scores flow over WebSocket.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onlineSyncTick]);

  useEffect(() => {
    setLocalSentChat([]);
    setUserPredictions([]);
  }, [selectedMatchId]);

  useEffect(() => {
    const controller = new AbortController();

    setIsLoadingLeaderboard(true);
    setLeaderboardError(null);
    setInitialLeaderboard([]);

    setIsLoadingChat(true);
    setChatError(null);
    setInitialChat([]);

    fetchLeaderboard(selectedMatchId, controller.signal)
      .then((entries) => {
        if (!controller.signal.aborted) {
          setInitialLeaderboard(entries);
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted && navigator.onLine) {
          setLeaderboardError(
            error instanceof Error ? error.message : 'Unable to fetch leaderboard.',
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoadingLeaderboard(false);
        }
      });

    fetchChatHistory(selectedMatchId, controller.signal)
      .then((msgs) => {
        if (!controller.signal.aborted) {
          setInitialChat(msgs);
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted && navigator.onLine) {
          setChatError(error instanceof Error ? error.message : 'Unable to fetch chat history.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoadingChat(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [selectedMatchId, onlineSyncTick]);

  // Clear local predictions when the demo match loops back to seq 0.
  const prevLastSeqRef = useRef(socket.lastSeq);
  useEffect(() => {
    if (prevLastSeqRef.current > 0 && socket.lastSeq === 0) {
      setUserPredictions([]);
    }
    prevLastSeqRef.current = socket.lastSeq;
  }, [socket.lastSeq]);

  const activeMatch = useMemo(
    () => matches.find((match) => match.id === selectedMatchId) ?? null,
    [matches, selectedMatchId],
  );

  const activeScorecard = socket.scorecard ?? activeMatch?.scorecard ?? null;
  const currentInnings = activeScorecard?.currentInnings ?? activeMatch?.currentInnings ?? 1;
  const leaderboard = socket.liveLeaderboard ?? initialLeaderboard;

  const mergedChatMessages = useMemo(() => {
    const byId = new Map<string, ChatMessage>();
    for (const msg of initialChat) {
      byId.set(msg.id, msg);
    }
    for (const msg of socket.liveChatMessages) {
      byId.set(msg.id, msg);
    }
    for (const msg of localSentChat) {
      byId.set(msg.id, msg);
    }
    return Array.from(byId.values()).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }, [initialChat, socket.liveChatMessages, localSentChat]);

  const handleChatSent = useCallback((message: ChatMessage) => {
    setLocalSentChat((prev) =>
      prev.some((item) => item.id === message.id) ? prev : [...prev, message],
    );
  }, []);

  const handlePredictionSubmitted = useCallback((record: PredictionRecord) => {
    setUserPredictions((prev) => {
      const filtered = prev.filter(
        (item) => !(item.innings === record.innings && item.over === record.over),
      );
      return [...filtered, record].sort((a, b) =>
        a.innings !== b.innings ? a.innings - b.innings : a.over - b.over,
      );
    });
  }, []);

  const handleSelectMobileTab = (tabId: TabId) => {
    setActiveTab(tabId);
    if (tabId !== 'feed') {
      setSideTab(tabId);
    }
    tabButtonRefs.current[tabId]?.scrollIntoView({
      block: 'nearest',
      inline: 'nearest',
    });
  };

  const handleSelectSideTab = (tabId: Exclude<TabId, 'feed'>) => {
    setSideTab(tabId);
    setActiveTab(tabId);
    tabButtonRefs.current[tabId]?.scrollIntoView({
      block: 'nearest',
      inline: 'nearest',
    });
  };

  const handleTabKeyDown = <T extends TabId>(
    event: KeyboardEvent<HTMLDivElement>,
    tabs: readonly { id: T; label: string }[],
    currentId: T,
    select: (id: T) => void,
  ) => {
    const currentIndex = tabs.findIndex((t) => t.id === currentId);
    if (currentIndex === -1) {
      return;
    }

    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') {
      nextIndex = (currentIndex + 1) % tabs.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = tabs.length - 1;
    }

    if (nextIndex === null) {
      return;
    }
    event.preventDefault();
    const target = tabs[nextIndex];
    if (target) {
      select(target.id);
      tabButtonRefs.current[target.id]?.focus();
    }
  };

  const effectiveRightTab = isDesktop ? sideTab : activeTab;

  return (
    <div className="flex min-h-dvh flex-col">
      <ScoreboardHeader
        matches={matches}
        selectedMatchId={selectedMatchId}
        onSelectMatch={setSelectedMatchId}
        scorecard={activeScorecard}
        recentBalls={socket.balls}
        matchResult={socket.matchResult}
        connectionStatus={socket.connectionStatus}
        instanceId={socket.instanceId}
        isLoadingMatches={isLoadingMatches}
        user={auth.user}
        onOpenAuth={() => setAuthModalOpen(true)}
      />

      <main className="page-shell mx-auto flex w-full max-w-6xl flex-1 flex-col gap-4 pt-4">
        {socket.isOffline && (
          <StatusBanner
            tone="warn"
            title="Offline mode — showing last synced score"
            message={
              socket.cachedSavedAt
                ? `Last synced at ${new Date(socket.cachedSavedAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  })}. Missed balls will sync automatically when you reconnect.`
                : 'No cached score found yet. Updates will sync automatically once online.'
            }
          />
        )}

        {matchesError && !socket.isOffline && (
          <StatusBanner
            tone="error"
            title="Could not load match list"
            message={matchesError}
          />
        )}

        {!isDesktop && (
          <div
            role="tablist"
            aria-label="Match views"
            className="tablist -mx-1 px-1"
            onKeyDown={(e) => handleTabKeyDown(e, ALL_TABS, activeTab, handleSelectMobileTab)}
          >
            {ALL_TABS.map((tab) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  ref={(el) => {
                    tabButtonRefs.current[tab.id] = el;
                  }}
                  type="button"
                  id={`tab-${tab.id}`}
                  role="tab"
                  aria-selected={selected}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => handleSelectMobileTab(tab.id)}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        )}

        <div className={isDesktop ? 'grid grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] items-start gap-6' : ''}>
          {/* Live Feed panel: always visible on desktop left column; tab panel on mobile */}
          <div
            role={isDesktop ? 'region' : 'tabpanel'}
            aria-labelledby={isDesktop ? 'desktop-feed-heading' : 'tab-feed'}
            hidden={!isDesktop && activeTab !== 'feed'}
          >
            {isDesktop && (
              <h2 id="desktop-feed-heading" className="mb-3 text-lg font-bold tracking-tight">
                Live Feed
              </h2>
            )}
            <LiveFeedTab
              balls={socket.balls}
              inningsSummaries={socket.inningsSummaries}
              matchResult={socket.matchResult}
              isLoading={isLoadingMatches || (socket.connectionStatus === 'reconnecting' && socket.balls.length === 0)}
              error={matchesError}
            />
          </div>

          {/* Interactive right column on desktop; switched tab panels on mobile */}
          <div className={isDesktop ? 'sticky top-[calc(8.5rem+env(safe-area-inset-top,0px))] flex flex-col gap-3' : ''}>
            {isDesktop && (
              <div
                role="tablist"
                aria-label="Match tools"
                className="tablist"
                onKeyDown={(e) => handleTabKeyDown(e, DESKTOP_SIDE_TABS, sideTab, handleSelectSideTab)}
              >
                {DESKTOP_SIDE_TABS.map((tab) => {
                  const selected = sideTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      ref={(el) => {
                        tabButtonRefs.current[tab.id] = el;
                      }}
                      type="button"
                      id={`tab-${tab.id}`}
                      role="tab"
                      aria-selected={selected}
                      tabIndex={selected ? 0 : -1}
                      onClick={() => handleSelectSideTab(tab.id)}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            )}

            <div
              role="tabpanel"
              aria-labelledby="tab-predictions"
              hidden={effectiveRightTab !== 'predictions'}
            >
              <PredictionsTab
                matchId={selectedMatchId}
                match={activeMatch}
                balls={socket.balls}
                currentInnings={currentInnings}
                leaderboard={leaderboard}
                isLoadingLeaderboard={isLoadingLeaderboard}
                leaderboardError={leaderboardError}
                token={auth.token}
                user={auth.user}
                onOpenAuth={() => setAuthModalOpen(true)}
                userPredictions={userPredictions}
                onPredictionSubmitted={handlePredictionSubmitted}
              />
            </div>

            <div
              role="tabpanel"
              aria-labelledby="tab-chat"
              hidden={effectiveRightTab !== 'chat'}
            >
              <ChatTab
                matchId={selectedMatchId}
                messages={mergedChatMessages}
                isLoading={isLoadingChat}
                loadError={chatError}
                token={auth.token}
                user={auth.user}
                onOpenAuth={() => setAuthModalOpen(true)}
                onMessageSent={handleChatSent}
              />
            </div>

            <div
              role="tabpanel"
              aria-labelledby="tab-ask"
              hidden={effectiveRightTab !== 'ask'}
            >
              <AskMatchTab matchId={selectedMatchId} token={auth.token} />
            </div>
          </div>
        </div>
      </main>

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        user={auth.user}
        onLogin={auth.login}
        onSignup={auth.signup}
        onLogout={auth.logout}
      />

      <footer className="page-shell border-t border-[var(--border-subtle)] py-4 text-center text-xs text-[var(--text-secondary)]">
        Krikbuzz Live &bull; Live updates over native WebSocket
      </footer>
    </div>
  );
}
