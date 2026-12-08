import type { StoredGift } from './gift.ts';
import type { Parcel, Puzzle } from '../../game/puzzle.ts';
import type { ChatMessage, Feedback, Mode, Phase, RoundRecap } from '../../shared/types.ts';

export interface StoredPlayer {
  id: string;
  name: string;
  tokenHash: string;
  joinedAt: number;
}
export interface StoredRoom {
  code: string;
  mode: Mode;
  demo: boolean;
  phase: Phase;
  revision: number;
  createdAt: number;
  updatedAt: number;
  expiresAt: number;
  hostId: string;
  seed: string;
  players: StoredPlayer[];
  roundIndex: number;
  puzzles: Puzzle[];
  parcel: Parcel | null;
  startedAt: number | null;
  deadlineAt: number | null;
  attempts: number;
  hints: string[];
  demoRevealed: number[];
  feedback: Feedback | null;
  chat: ChatMessage[];
  recap: RoundRecap[];
  requestIds: string[];
  lastCheckAt: number;
  completedAt: number | null;
  gift?: StoredGift;
}

