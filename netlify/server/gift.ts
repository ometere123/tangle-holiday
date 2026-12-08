import { createHmac, timingSafeEqual } from 'node:crypto';
import { CHAPTERS, EMBLEMS, MAX_PHOTO_CHARS } from '../../shared/gifting.ts';
import type { Chapter, GiftDraft, GiftEntry, GiftView, RecipientGift } from '../../shared/gifting.ts';
import type { Parcel } from '../../shared/catalog.ts';
import type { StoredRoom } from './model.ts';
import { AppError } from './errors.ts';

export interface StoredGift {
  recipient: string; fictional: boolean; sealed: boolean; entries: Array<GiftEntry & { ownerId: string }>;
  openedEarly: boolean; openedParcels?: Parcel[];
}
const DEFAULTS: Parcel[] = [
  { shape: 'wide', paper: 'cranberry', ribbon: 'gold', tag: 'heart' },
  { shape: 'tall', paper: 'mint', ribbon: 'cranberry', tag: 'tree' },
  { shape: 'round', paper: 'ice', ribbon: 'gold', tag: 'star' },
];
function invalid(message: string): never { throw new AppError(400, 'invalid_gift', message); }
function clean(value: unknown, max: number, label: string, required = true): string {
  if (typeof value !== 'string') return invalid(`Enter ${label}.`);
  const text = value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g, '').trim();
  if ((required && !text) || [...text].length > max) return invalid(`${label} must be ${required ? '1–' : 'at most '}${max} characters.`);
  return text;
}
export function newGift(value: unknown, fictional: boolean): StoredGift {
  const recipient = fictional ? 'The best of friends' : clean(value, 40, 'the recipient’s name');
  const gift: StoredGift = { recipient, fictional, sealed: fictional, entries: [], openedEarly: false };
  if (fictional) gift.entries = [
    { ownerId: 'fictional-1', id: 'demo-memory', author: 'Juniper (fictional)', chapter: 'past', emblem: 'heart', title: 'The night we missed the train', message: 'We waited in a tiny station, shared the last chocolate biscuit and laughed until the next train arrived. It was the best part of the trip.', guess: { question: 'What did we share at the station?', answer: 'The last chocolate biscuit', decoy: 'A giant pizza' } },
    { ownerId: 'fictional-2', id: 'demo-make', author: 'Merry (fictional)', chapter: 'present', emblem: 'tree', title: 'Official keeper of the good chaos', message: 'For making ordinary Tuesdays feel like tiny holidays. This tree is made of every small thing we appreciate about you.' },
    { ownerId: 'fictional-3', id: 'demo-future', author: 'Pip (fictional)', chapter: 'future', emblem: 'star', title: 'A Saturday we haven’t had yet', message: 'A slow breakfast, a board game and a walk under the stars. No errands, no rush. Just us. We’ll pick a date together.' },
  ];
  return gift;
}
export function validateDraft(value: unknown): GiftDraft {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid('Choose a chapter and write a little gift.');
  const v = value as Record<string, unknown>;
  if (!CHAPTERS.includes(v.chapter as Chapter)) return invalid('Choose Remember, Make or Look forward.');
  if (!EMBLEMS.includes(v.emblem as GiftDraft['emblem'])) return invalid('Choose a keepsake emblem.');
  const draft: GiftDraft = { chapter: v.chapter as Chapter, title: clean(v.title, 64, 'a title'), message: clean(v.message, 600, 'a message'), emblem: v.emblem as GiftDraft['emblem'] };
  if (v.photo !== undefined && v.photo !== '') {
    if (typeof v.photo !== 'string' || v.photo.length > MAX_PHOTO_CHARS || !/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(v.photo)) return invalid('Choose a small JPEG photo.');
    const bytes = Buffer.from(v.photo.slice(23), 'base64');
    if (bytes.length < 8 || bytes[0] !== 255 || bytes[1] !== 216 || bytes.at(-2) !== 255 || bytes.at(-1) !== 217) return invalid('The photo is not a complete JPEG.');
    draft.photo = v.photo;
  }
  if (v.guess !== undefined) {
    if (draft.chapter !== 'past' || !v.guess || typeof v.guess !== 'object') return invalid('Memory questions belong in Remember.');
    const g = v.guess as Record<string, unknown>;
    draft.guess = { question: clean(g.question, 100, 'a memory question'), answer: clean(g.answer, 80, 'the real answer'), decoy: clean(g.decoy, 80, 'a playful decoy') };
    if (draft.guess.answer.toLowerCase() === draft.guess.decoy.toLowerCase()) return invalid('Use two different answers.');
  }
  if (v.date !== undefined && v.date !== '') {
    if (draft.chapter !== 'future' || typeof v.date !== 'string' || !/^20\d{2}-\d{2}-\d{2}$/.test(v.date)) return invalid('Choose an actual calendar date for a future experience.');
    const date = new Date(v.date + 'T00:00:00Z');
    if (!Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 10) !== v.date) return invalid('Choose a valid calendar date.');
    draft.date = v.date;
  }
  return draft;
}
export function recipientKey(room: StoredRoom): string { return createHmac('sha256', room.seed).update('tangle-recipient-v1').digest('base64url'); }
export function requireRecipient(room: StoredRoom, key: string): StoredGift {
  const expected = Buffer.from(recipientKey(room));
  const supplied = Buffer.from(typeof key === 'string' && key.length === 43 ? key : '');
  if (!room.gift || supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) throw new AppError(401, 'gift_unauthorized', 'Use the private gift link you were sent.');
  if (!room.gift.sealed) throw new AppError(409, 'gift_unsealed', 'Your gift is still being prepared. Ask the giver to seal it.');
  return room.gift;
}
export function sealGift(room: StoredRoom): void {
  if (!room.gift || room.gift.sealed) return;
  if (!room.gift.entries.length) throw new AppError(409, 'gift_empty', 'Add at least one contribution before sealing your gift.');
  room.gift.sealed = true;
}
export function saveGiftEntry(room: StoredRoom, player: { id: string; name: string }, value: unknown): void {
  if (!room.gift || room.gift.sealed || room.phase !== 'lobby') throw new AppError(409, 'gift_locked', 'The gift is sealed. Contributions cannot be changed.');
  const draft = validateDraft(value);
  room.gift.entries = room.gift.entries.filter(e => !(e.ownerId === player.id && e.chapter === draft.chapter));
  room.gift.entries.push({ ...draft, ownerId: player.id, author: player.name, id: `${player.id}:${draft.chapter}` });
}
export function removeGiftEntry(room: StoredRoom, playerId: string, chapter: unknown): void {
  if (!room.gift || room.gift.sealed || room.phase !== 'lobby') throw new AppError(409, 'gift_locked', 'The gift is sealed. Contributions cannot be changed.');
  if (!CHAPTERS.includes(chapter as Chapter)) return invalid('Choose a chapter.');
  room.gift.entries = room.gift.entries.filter(e => e.ownerId !== playerId || e.chapter !== chapter);
}
function publicEntry(e: StoredGift['entries'][number]): GiftEntry {
  const { ownerId: _owner, ...entry } = e;
  return structuredClone(entry);
}
export function giftView(room: StoredRoom, playerId?: string, recipient = false): GiftView | null {
  const gift = room.gift;
  if (!gift) return null;
  const chapters = CHAPTERS.map((chapter, i) => {
    const recap = room.recap.find(r => r.roundIndex === i + 1);
    const early = recipient && gift.openedEarly;
    const revealed = gift.sealed && (early || !!recap);
    const building = !revealed && room.phase === 'playing' && room.roundIndex === i + 1;
    const entries = gift.entries.filter(e => e.chapter === chapter);
    return { chapter, status: revealed ? 'revealed' as const : building ? 'building' as const : 'locked' as const,
      parcel: early ? gift.openedParcels![i]! : recap ? recap.finalParcel : building ? room.parcel : null,
      count: entries.length, entries: revealed ? entries.map(publicEntry) : [] };
  });
  return { recipient: gift.recipient, fictional: gift.fictional, sealed: gift.sealed, expiresAt: room.expiresAt, revision: room.revision,
    chapters, allRevealed: chapters.every(c => c.status === 'revealed'),
    mine: !recipient && !gift.sealed ? gift.entries.filter(e => e.ownerId === playerId).map(e => {
      const { id: _id, author: _author, ...draft } = publicEntry(e); return draft;
    }) : [],
    ...(!recipient && gift.sealed && playerId === room.hostId ? { recipientKey: recipientKey(room) } : {}) };
}
export function recipientView(room: StoredRoom, key: string): RecipientGift {
  const gift = requireRecipient(room, key);
  const view = giftView(room, undefined, true)!;
  return { gift: view, canOpen: !view.allRevealed, openedEarly: gift.openedEarly };
}
export function openGift(room: StoredRoom, key: string): void {
  const gift = requireRecipient(room, key);
  if (gift.openedEarly || room.recap.length === CHAPTERS.length) return;
  gift.openedEarly = true;
  gift.openedParcels = CHAPTERS.map((_, i) => ({ ...(room.recap.find(r => r.roundIndex === i + 1)?.finalParcel ?? DEFAULTS[i]!) }));
}
