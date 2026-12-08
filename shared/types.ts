import type { GiftDraft, GiftView, Chapter } from './gifting.ts';
import type { Attribute, Clue, Hand, Parcel, Puzzle } from '../game/puzzle.ts';

export type Mode = 'cozy' | 'rush';
export type Phase = 'lobby' | 'playing' | 'round-complete' | 'complete';

export interface Session { code: string; token: string }
export interface PlayerView {
  id: string;
  name: string;
  isHost: boolean;
  controls: Attribute[];
  connected: boolean;
}
export interface MeView extends PlayerView { clues: Clue[] }
export interface Feedback {
  kind: 'info' | 'error' | 'success' | 'time-up';
  message: string;
  at: number;
}
export interface ChatMessage { id: string; playerId: string; name: string; text: string; at: number }
export interface DemoHand { playerIndex: number; name: string; revealed: boolean; clues: Clue[] }
export interface Certificate {
  puzzleId: string;
  seed: string;
  solutionCount: number;
  withoutHand: number[];
  hands: Hand[];
  solution: Parcel;
  verified: boolean;
}
export interface RoundRecap {
  roundIndex: number;
  solved: boolean;
  stars: number;
  attempts: number;
  hintsUsed: number;
  seconds: number;
  finalParcel: Parcel;
  certificate: Certificate;
}
export interface Score {
  stars: number;
  maxStars: number;
  solved: number;
  total: number;
  mistakes: number;
  hintsUsed: number;
}
export interface RoomView {
  code: string;
  mode: Mode;
  demo: boolean;
  phase: Phase;
  revision: number;
  serverTime: number;
  createdAt: number;
  expiresAt: number;
  players: PlayerView[];
  me: MeView;
  roundIndex: number;
  totalRounds: number;
  roundId: string | null;
  parcel: Parcel | null;
  startedAt: number | null;
  deadlineAt: number | null;
  attempts: number;
  hints: string[];
  demoHands: DemoHand[];
  feedback: Feedback | null;
  chat: ChatMessage[];
  score: Score;
  recap: RoundRecap[];
  certificate: Certificate | null;
  gift?: GiftView | null;
}

export type Action =
  | { type: 'gift-save'; draft: GiftDraft }
  | { type: 'gift-remove'; chapter: Chapter }
  | { type: 'gift-seal' }
  | { type: 'gift-demo-guide' }
  | { type: 'start' }
  | { type: 'set'; attribute: Attribute; value: string }
  | { type: 'check' }
  | { type: 'advance' }
  | { type: 'hint' }
  | { type: 'demo-clue'; playerIndex: number }
  | { type: 'chat'; text: string };

export interface ActionRequest { action: Action; expectedRevision: number; requestId: string }
export interface RoomResponse { room: RoomView; session?: Session }
export interface ApiError { error: { code: string; message: string }; room?: RoomView }
export type ServerEvent =
  | { type: 'state'; room: RoomView }
  | { type: 'error'; code: string; message: string }
  | { type: 'pong'; serverTime: number };
export type ClientEvent =
  | { type: 'auth'; code: string; token: string }
  | { type: 'ping' };

export interface Audit {
  schema: 'tangle-audit-v1';
  code: string;
  mode: Mode;
  demo: boolean;
  completedAt: number;
  score: Score;
  rounds: Array<RoundRecap & { puzzle: Puzzle }>;
  note: string;
}
