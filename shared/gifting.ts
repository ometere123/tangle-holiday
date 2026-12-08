import type { Parcel } from './catalog.ts';

export const CHAPTERS = ['past', 'present', 'future'] as const;
export type Chapter = typeof CHAPTERS[number];
export const CHAPTER_INFO = {
  past: { name: 'Remember', landmark: 'Memory house', prompt: 'A memory worth keeping', description: 'A moment you never want them to forget.' },
  present: { name: 'Make', landmark: 'Friendship tree', prompt: 'Something made with love', description: 'A joke, compliment, drawing in words or little wish.' },
  future: { name: 'Look forward', landmark: 'Promise lantern', prompt: 'A future memory', description: 'An invitation, plan or experience to look forward to.' },
} as const;
export const EMBLEMS = ['heart', 'star', 'tree', 'bell'] as const;
export type Emblem = typeof EMBLEMS[number];
export interface MemoryGuess { question: string; answer: string; decoy: string }
export interface GiftDraft { chapter: Chapter; title: string; message: string; emblem: Emblem; photo?: string; guess?: MemoryGuess; date?: string }
export interface GiftEntry extends GiftDraft { id: string; author: string }
export interface GiftChapter {
  chapter: Chapter; status: 'locked' | 'building' | 'revealed'; parcel: Parcel | null; count: number; entries: GiftEntry[];
}
export interface GiftView {
  recipient: string; fictional: boolean; sealed: boolean; expiresAt: number; revision: number;
  chapters: GiftChapter[]; mine: GiftDraft[]; recipientKey?: string; allRevealed: boolean;
}
export interface RecipientGift { gift: GiftView; canOpen: boolean; openedEarly: boolean }
export const MAX_PHOTO_CHARS = 24000;
export const GIFT_RETENTION_DAYS = 30;
