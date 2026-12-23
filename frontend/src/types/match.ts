export type UserRole = 'fan' | 'admin';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
}

export interface AuthResponse {
  token: string;
  user: AuthUser;
}

export type MatchStatus = 'LIVE' | 'COMPLETED';
export type ExtraType = 'NONE' | 'WIDE' | 'NO_BALL' | 'BYE' | 'LEG_BYE';
export type PredictionBucket = '0-5' | '6-10' | '11+';

export interface BallData {
  id: string;
  matchId: string;
  seq: number;
  innings: number;
  over: number;
  ballInOver: number;
  isLegal: boolean;
  runsOffBat: number;
  extras: number;
  extraType: ExtraType;
  isWicket: boolean;
  wicketType: string | null;
  batterName: string;
  bowlerName: string;
  commentary: string | null;
  createdAt: string;
}

export interface BatterStats {
  name: string;
  runs: number;
  ballsFaced: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  isOut: boolean;
  wicketType: string | null;
}

export interface BowlerStats {
  name: string;
  legalBalls: number;
  overs: string;
  runsConceded: number;
  wickets: number;
  economy: number;
}

export interface OverTotal {
  over: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  deliveries: number;
}

export interface InningsScorecard {
  innings: number;
  totalRuns: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  batters: BatterStats[];
  bowlers: BowlerStats[];
  overTotals: OverTotal[];
}

export interface MatchScorecard {
  currentInnings: number;
  totalRuns: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  target: number | null;
  totalBalls: number;
  lastSeq: number;
  batters: BatterStats[];
  bowlers: BowlerStats[];
  overTotals: OverTotal[];
  innings: InningsScorecard[];
}

export interface MatchSummary {
  id: string;
  title: string;
  teamA: string;
  teamB: string;
  status: MatchStatus;
  currentInnings: number;
  currentOver: number;
  createdAt: string;
  scorecard: MatchScorecard;
}

export interface LeaderboardEntry {
  userId: string;
  name: string;
  points: number;
  correctPredictions: number;
}

export interface PredictionRecord {
  id: string;
  matchId: string;
  userId: string;
  innings: number;
  over: number;
  bucket: PredictionBucket;
  pointsAwarded: number | null;
  createdAt: string;
}

export interface ChatMessage {
  id: string;
  userId: string;
  userName: string;
  text: string;
  createdAt: string;
}

export interface InningsSummaryData {
  innings: number;
  summaryText: string;
  highlights: string[];
}

export interface AskAnswer {
  id: string;
  question: string;
  answer: string;
  askedAt: string;
  citations?: string[];
}

export type ConnectionStatus = 'live' | 'reconnecting' | 'offline';
export type TabId = 'feed' | 'predictions' | 'chat' | 'ask';
