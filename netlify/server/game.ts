import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { generatePuzzle, evaluateParcel, verifyPuzzle } from '../../game/puzzle.ts';
import type { Attribute, Parcel, Puzzle } from '../../game/puzzle.ts';
import { ATTRIBUTES, DOMAIN, DEFAULT_PARCEL, VALUE_LABELS } from '../../shared/catalog.ts';
import type { Action, ActionRequest, Audit, Certificate, Mode, RoomView, Score, Session } from '../../shared/types.ts';
import type { StoredPlayer, StoredRoom } from './model.ts';
import type { Repository } from './repository.ts';
import { AppError } from './errors.ts';
import { newGift, giftView, sealGift, saveGiftEntry, removeGiftEntry, recipientView, openGift, requireRecipient } from './gift.ts';
import { GIFT_RETENTION_DAYS } from '../../shared/gifting.ts';

const ROOM_LIFETIME = 24 * 60 * 60 * 1000;
const RUSH_SECONDS = 120;
const TOTAL_ROUNDS = 3;
const HELPERS = ['Juniper', 'Merry', 'Pip'];
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function normalizeCode(value: string): string {
  const code = value.toUpperCase().replace(/\s/g, '');
  if (!/^[A-Z2-9]{6}$/.test(code)) throw new AppError(400, 'invalid_code', 'Enter the six-character workshop code.');
  return code;
}

export function cleanName(value: unknown): string {
  if (typeof value !== 'string') throw new AppError(400, 'invalid_name', 'Please enter a nickname.');
  const name = value.trim().replace(/[\u0000-\u001f\u007f-\u009f]/g, '').replace(/\s+/g, ' ');
  if (!name || [...name].length > 20) throw new AppError(400, 'invalid_name', 'Use a nickname between 1 and 20 characters.');
  return name;
}

function hashToken(token: string): string { return createHash('sha256').update(token).digest('hex'); }
function makeCode(): string {
  const bytes = randomBytes(6);
  return [...bytes].map(value => ALPHABET[value % ALPHABET.length]).join('');
}

function newPlayer(name: string, now: number): { player: StoredPlayer; token: string } {
  const token = randomBytes(32).toString('base64url');
  return { player: { id: randomUUID(), name, tokenHash: hashToken(token), joinedAt: now }, token };
}

export function authorize(room: StoredRoom, token: string): StoredPlayer {
  if (typeof token !== 'string' || token.length < 32 || token.length > 100) {
    throw new AppError(401, 'unauthorized', 'Rejoin using the same browser or your saved session.');
  }
  const digest = Buffer.from(hashToken(token), 'hex');
  const player = room.players.find(item => {
    const candidate = Buffer.from(item.tokenHash, 'hex');
    return candidate.length === digest.length && timingSafeEqual(candidate, digest);
  });
  if (!player) throw new AppError(401, 'unauthorized', 'That session does not belong to this workshop.');
  return player;
}

function assertNotExpired(room: StoredRoom, now: number): void {
  if (now >= room.expiresAt) throw new AppError(410, 'room_expired', 'This workshop has closed. Start a new one to play again.');
}

function activePuzzle(room: StoredRoom): Puzzle {
  const puzzle = room.puzzles[room.roundIndex - 1];
  if (!puzzle) throw new AppError(409, 'not_started', 'The host has not started this workshop yet.');
  return puzzle;
}

function controlsFor(room: StoredRoom, playerId: string): Attribute[] {
  if (room.phase === 'lobby') return [];
  if (room.demo) return [...ATTRIBUTES];
  const playerIndex = room.players.findIndex(player => player.id === playerId);
  return [...(activePuzzle(room).hands[playerIndex]?.controls ?? [])];
}

function certificate(puzzle: Puzzle): Certificate {
  const check = verifyPuzzle(puzzle);
  return {
    puzzleId: puzzle.id,
    seed: puzzle.seed,
    solutionCount: check.solutionCount,
    withoutHand: check.withoutHand,
    hands: structuredClone(puzzle.hands),
    solution: structuredClone(puzzle.solution),
    verified: check.valid,
  };
}

function scoreFor(room: StoredRoom): Score {
  return {
    stars: room.recap.reduce((sum, round) => sum + round.stars, 0),
    maxStars: TOTAL_ROUNDS * 3,
    solved: room.recap.filter(round => round.solved).length,
    total: TOTAL_ROUNDS,
    mistakes: room.recap.reduce((sum, round) => sum + Math.max(0, round.attempts - (round.solved ? 1 : 0)), 0)
      + (room.phase === 'playing' ? room.attempts : 0),
    hintsUsed: room.recap.reduce((sum, round) => sum + round.hintsUsed, 0)
      + (room.phase === 'playing' ? room.hints.length : 0),
  };
}

function beginRound(room: StoredRoom, roundIndex: number, now: number): void {
  room.roundIndex = roundIndex;
  room.phase = 'playing';
  room.parcel = { ...DEFAULT_PARCEL };
  room.startedAt = now;
  room.deadlineAt = room.mode === 'rush' ? now + RUSH_SECONDS * 1000 : null;
  room.attempts = 0;
  room.hints = [];
  room.demoRevealed = [];
  room.lastCheckAt = 0;
  room.feedback = { kind: 'info', message: roundIndex === 1 ? 'Different clues. One perfect parcel. Talk it through together.' : 'A fresh parcel, a new tangle. Read your new clue cards.', at: now };
}

function startRoom(room: StoredRoom, now: number): void {
  const playerCount = (room.demo ? 4 : room.players.length) as 2 | 3 | 4;
  room.puzzles = ([1, 2, 3] as const).map(round => generatePuzzle({
    // Revealing one completed round must not reveal the seed of a future one.
    seed: createHmac('sha256', room.seed).update(`tangle-round-${round}`).digest('hex'),
    round, playerCount,
  }));
  for (const puzzle of room.puzzles) {
    if (!verifyPuzzle(puzzle).valid) throw new AppError(500, 'puzzle_invalid', 'The workshop could not prepare a fair puzzle. Please try again.');
  }
  beginRound(room, 1, now);
}

function finishRound(room: StoredRoom, solved: boolean, now: number): void {
  const puzzle = activePuzzle(room);
  const mistakes = Math.max(0, room.attempts - (solved ? 1 : 0));
  const stars = solved ? Math.max(1, 3 - mistakes - room.hints.length) : 0;
  room.recap.push({
    roundIndex: room.roundIndex, solved, stars, attempts: room.attempts,
    hintsUsed: room.hints.length,
    seconds: Math.max(0, Math.round((now - (room.startedAt ?? now)) / 1000)),
    finalParcel: { ...room.parcel! },
    certificate: certificate(puzzle),
  });
  room.phase = room.roundIndex === TOTAL_ROUNDS ? 'complete' : 'round-complete';
  room.deadlineAt = null;
  room.feedback = {
    kind: solved ? 'success' : 'time-up',
    message: solved ? 'That is the one. Perfectly tangled, beautifully wrapped!' : 'The sleigh bell rang! See how the clues fit, then try the next parcel.',
    at: now,
  };
  if (room.phase === 'complete') room.completedAt = now;
}

function expireRound(room: StoredRoom, now: number): boolean {
  if (room.phase !== 'playing' || room.deadlineAt === null || now < room.deadlineAt) return false;
  finishRound(room, false, room.deadlineAt);
  room.revision++;
  room.updatedAt = now;
  return true;
}

export function roomView(room: StoredRoom, playerId: string, connected = new Set<string>(), now = Date.now()): RoomView {
  const player = room.players.find(item => item.id === playerId);
  if (!player) throw new AppError(401, 'unauthorized', 'Your session is not in this workshop.');
  const playerIndex = room.players.findIndex(item => item.id === playerId);
  const puzzle = room.phase === 'lobby' ? null : activePuzzle(room);
  const players = room.players.map(item => ({
    id: item.id, name: item.name, isHost: item.id === room.hostId,
    controls: controlsFor(room, item.id), connected: connected.has(item.id),
  }));
  const me = players.find(item => item.id === playerId)!;
  return {
    code: room.code, mode: room.mode, demo: room.demo, phase: room.phase,
    revision: room.revision, serverTime: now, createdAt: room.createdAt, expiresAt: room.expiresAt,
    players, me: { ...me, clues: structuredClone(puzzle?.hands[room.demo ? 0 : playerIndex]?.clues ?? []) },
    roundIndex: room.roundIndex, totalRounds: TOTAL_ROUNDS,
    roundId: puzzle ? `${room.code}:${room.roundIndex}` : null,
    parcel: room.parcel ? { ...room.parcel } : null,
    startedAt: room.startedAt, deadlineAt: room.deadlineAt, attempts: room.attempts,
    hints: [...room.hints],
    demoHands: room.demo && puzzle ? puzzle.hands.slice(1).map(hand => ({
      playerIndex: hand.playerIndex, name: HELPERS[hand.playerIndex - 1] ?? 'Helper',
      revealed: room.demoRevealed.includes(hand.playerIndex),
      clues: room.demoRevealed.includes(hand.playerIndex) ? structuredClone(hand.clues) : [],
    })) : [],
    feedback: room.feedback ? { ...room.feedback } : null,
    chat: structuredClone(room.chat), score: scoreFor(room), recap: structuredClone(room.recap),
    certificate: room.phase === 'round-complete' || room.phase === 'complete' ? certificate(puzzle!) : null,
    ...(room.gift ? { gift: giftView(room, playerId) } : {}),
  };
}

export class RoomService {
  repository: Repository;
  now: () => number;
  constructor(repository: Repository, now: () => number = Date.now) { this.repository = repository; this.now = now; }

  async create(input: { name?: unknown; mode?: unknown; demo?: unknown; recipient?: unknown }): Promise<{ room: StoredRoom; playerId: string; session: Session }> {
    const name = cleanName(input.name);
    if (input.mode !== undefined && input.mode !== 'cozy' && input.mode !== 'rush') throw new AppError(400, 'invalid_mode', 'Choose cozy or rush mode.');
    if (input.demo !== undefined && typeof input.demo !== 'boolean') throw new AppError(400, 'invalid_demo', 'Practice mode must be true or false.');
    const now = this.now();
    const { player, token } = newPlayer(name, now);
    const room: StoredRoom = {
      code: makeCode(), mode: (input.mode ?? 'cozy') as Mode, demo: input.demo === true,
      phase: 'lobby', revision: 1, createdAt: now, updatedAt: now, expiresAt: now + ROOM_LIFETIME,
      hostId: player.id, seed: randomBytes(24).toString('hex'), players: [player],
      roundIndex: 0, puzzles: [], parcel: null, startedAt: null, deadlineAt: null,
      attempts: 0, hints: [], demoRevealed: [], feedback: null, chat: [], recap: [],
      requestIds: [], lastCheckAt: 0, completedAt: null,
    };
    if (input.recipient !== undefined) {
      room.gift = newGift(input.recipient, room.demo);
      if (!room.demo) room.expiresAt = now + GIFT_RETENTION_DAYS * ROOM_LIFETIME;
    }
    if (room.demo) startRoom(room, now);
    for (let tries = 0; tries < 8; tries++) {
      room.code = makeCode();
      if (await this.repository.create(room)) return { room, playerId: player.id, session: { code: room.code, token } };
    }
    throw new AppError(503, 'rooms_busy', 'The workshop is busy. Please try again.');
  }

  async join(codeInput: string, nameInput: unknown): Promise<{ room: StoredRoom; playerId: string; session: Session }> {
    const code = normalizeCode(codeInput);
    const name = cleanName(nameInput);
    const now = this.now();
    const { player, token } = newPlayer(name, now);
    const result = await this.repository.mutate(code, room => {
      assertNotExpired(room, now);
      if (room.demo) throw new AppError(409, 'practice_room', 'This is a solo practice workshop. Create a group workshop to play together.');
      if (room.phase !== 'lobby') throw new AppError(409, 'already_started', 'This workshop has already started. Reconnect using your original browser.');
      if (room.players.length >= 4) throw new AppError(409, 'room_full', 'This workshop already has four wrappers.');
      if (room.players.some(item => item.name.toLocaleLowerCase() === name.toLocaleLowerCase())) throw new AppError(409, 'name_taken', 'Someone in this workshop is using that nickname. Try another.');
      room.players.push(player);
      room.revision++;
      room.updatedAt = now;
    });
    return { room: result.room, playerId: player.id, session: { code, token } };
  }

  async get(codeInput: string, token: string): Promise<{ room: StoredRoom; playerId: string; changed: boolean }> {
    const code = normalizeCode(codeInput);
    let room = await this.repository.get(code);
    if (!room) throw new AppError(404, 'room_not_found', 'That workshop could not be found. Check the room code.');
    const player = authorize(room, token);
    if (this.now() >= room.expiresAt) {
      await this.repository.remove(code, current => assertNotExpiredForDeletion(current, this.now()));
      throw new AppError(410, 'room_expired', 'This workshop has expired and its gameplay data was deleted. Start a fresh one.');
    }
    let changed = false;
    if (room.phase === 'playing' && room.deadlineAt !== null && this.now() >= room.deadlineAt) {
      const result = await this.repository.mutate(code, current => expireRound(current, this.now()));
      room = result.room;
      changed = result.value;
    }
    return { room, playerId: player.id, changed };
  }

  async tick(code: string): Promise<StoredRoom | null> {
    const room = await this.repository.get(code);
    if (room && this.now() >= room.expiresAt) {
      await this.repository.remove(code, current => assertNotExpiredForDeletion(current, this.now()));
      return null;
    }
    if (!room || room.phase !== 'playing' || room.deadlineAt === null || this.now() < room.deadlineAt) return null;
    const result = await this.repository.mutate(code, current => expireRound(current, this.now()));
    return result.value ? result.room : null;
  }

  async act(codeInput: string, token: string, input: ActionRequest): Promise<{ room: StoredRoom; playerId: string }> {
    const code = normalizeCode(codeInput);
    if (!input || typeof input !== 'object' || !input.action || typeof input.action !== 'object') throw new AppError(400, 'invalid_action', 'Choose a workshop action.');
    if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 1) throw new AppError(400, 'invalid_revision', 'Refresh the workshop before trying that move.');
    if (typeof input.requestId !== 'string' || !/^[a-zA-Z0-9_-]{8,100}$/.test(input.requestId)) throw new AppError(400, 'invalid_request_id', 'That move needs a valid request ID.');
    const now = this.now();
    const result = await this.repository.mutate(code, room => {
      assertNotExpired(room, now);
      const player = authorize(room, token);
      const id = `${player.id}:${input.requestId}`;
      if (room.requestIds.includes(id)) return player.id;
      if (expireRound(room, now)) return player.id;
      if (input.expectedRevision !== room.revision) throw new AppError(409, 'stale_revision', 'Another wrapper just made a move. Your workshop is refreshing.');
      this.apply(room, player, input.action, now);
      room.requestIds = [...room.requestIds.slice(-127), id];
      room.revision++;
      room.updatedAt = now;
      return player.id;
    });
    return { room: result.room, playerId: result.value };
  }

  private apply(room: StoredRoom, player: StoredPlayer, action: Action, now: number): void {
    if (action.type === 'gift-save') { saveGiftEntry(room, player, action.draft); return; }
    if (action.type === 'gift-remove') { removeGiftEntry(room, player.id, action.chapter); return; }
    if (action.type === 'gift-seal') {
      if (player.id !== room.hostId) throw new AppError(403, 'host_only', 'Only the host can seal the gift.');
      if (!room.gift || room.phase !== 'lobby') throw new AppError(409, 'gift_locked', 'This gift cannot be sealed now.');
      sealGift(room); return;
    }
    if (action.type === 'chat') {
      if (typeof action.text !== 'string') throw new AppError(400, 'invalid_message', 'Write a short message first.');
      const text = action.text.trim().replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ');
      if (!text || [...text].length > 200) throw new AppError(400, 'invalid_message', 'Keep messages between 1 and 200 characters.');
      room.chat = [...room.chat.slice(-39), { id: randomUUID(), playerId: player.id, name: player.name, text, at: now }];
      return;
    }
    if (action.type === 'start') {
      if (player.id !== room.hostId) throw new AppError(403, 'host_only', 'Only the host can start the workshop.');
      if (room.phase !== 'lobby') throw new AppError(409, 'already_started', 'This workshop has already started.');
      if (room.players.length < 2 && !room.demo) throw new AppError(409, 'need_players', 'Invite at least one friend before starting.');
      sealGift(room);
      startRoom(room, now);
      return;
    }
    if (action.type === 'advance') {
      if (player.id !== room.hostId) throw new AppError(403, 'host_only', 'Only the host can open the next parcel.');
      if (room.phase !== 'round-complete') throw new AppError(409, 'not_ready', 'Finish this parcel before opening the next one.');
      beginRound(room, room.roundIndex + 1, now);
      return;
    }
    if (room.phase !== 'playing') throw new AppError(409, 'round_closed', 'This parcel is not accepting changes.');
    if (action.type === 'gift-demo-guide') {
      if (!room.demo || !room.gift?.fictional) throw new AppError(403, 'practice_only', 'The guided tour is only available in a fictional solo gift.');
      room.demoRevealed = [1, 2, 3];
      const target = activePuzzle(room).solution;
      const attr = ATTRIBUTES.find(key => room.parcel![key] !== target[key]);
      if (attr) {
        (room.parcel! as Record<Attribute, string>)[attr] = target[attr];
        if (room.hints.length < 2) room.hints.push(`Guided practice: ${attr} → ${VALUE_LABELS[target[attr]]}.`);
        room.feedback = { kind: 'info', message: `Guided practice built the ${attr}. Read the revealed helper clues and try the next piece.`, at: now };
      } else {
        room.feedback = { kind: 'info', message: 'All four parts match. Check the parcel to open this chapter.', at: now };
      }
      return;
    }
    if (action.type === 'set') {
      if (!ATTRIBUTES.includes(action.attribute)) throw new AppError(400, 'invalid_attribute', 'Choose shape, paper, ribbon or tag.');
      if (!(DOMAIN[action.attribute] as readonly string[]).includes(action.value)) throw new AppError(400, 'invalid_value', 'That option is not available in the workshop.');
      if (!controlsFor(room, player.id).includes(action.attribute)) throw new AppError(403, 'not_your_control', 'A teammate controls that part of the parcel. Ask them to change it.');
      (room.parcel! as Record<Attribute, string>)[action.attribute] = action.value;
      room.feedback = null;
      return;
    }
    if (action.type === 'check') {
      if (now - room.lastCheckAt < 900) throw new AppError(429, 'check_too_fast', 'Give the wrapping elf a moment before checking again.');
      room.lastCheckAt = now;
      room.attempts++;
      if (evaluateParcel(activePuzzle(room), room.parcel!)) finishRound(room, true, now);
      else room.feedback = { kind: 'error', message: 'Almost a present! At least one clue still disagrees. Talk it through and try again.', at: now };
      return;
    }
    if (action.type === 'hint') {
      if (room.hints.length >= 2) throw new AppError(409, 'hints_used', 'You have opened both hints for this parcel. Your teammates have the remaining clues.');
      const attribute = ATTRIBUTES[room.hints.length]!;
      const value = activePuzzle(room).solution[attribute];
      const label = (VALUE_LABELS as Record<string, string>)[value] ?? value;
      room.hints.push(`The ${attribute} should be ${label.toLowerCase()}.`);
      room.feedback = { kind: 'info', message: 'A little nudge from the workshop. One star goes to the helpful elf.', at: now };
      return;
    }
    if (action.type === 'demo-clue') {
      if (!room.demo) throw new AppError(403, 'practice_only', 'Ask your real teammates to share their clues.');
      if (!Number.isInteger(action.playerIndex) || action.playerIndex < 1 || action.playerIndex > 3) throw new AppError(400, 'invalid_helper', 'Choose one of the three practice helpers.');
      if (!room.demoRevealed.includes(action.playerIndex)) room.demoRevealed.push(action.playerIndex);
      return;
    }
    throw new AppError(400, 'invalid_action', 'That workshop action is not supported.');
  }

  async recipientGift(codeInput: string, key: string, action: 'read' | 'open' | 'delete') {
    const code = normalizeCode(codeInput);
    const now = this.now();
    if (action === 'read') {
      const room = await this.repository.get(code);
      if (!room) throw new AppError(404, 'room_not_found', 'This gift is no longer hosted.');
      assertNotExpired(room, now);
      return { room, result: recipientView(room, key) };
    }
    const changed = await this.repository.mutate(code, room => {
      assertNotExpired(room, now);
      requireRecipient(room, key);
      if (action === 'delete') { delete room.gift; room.revision++; room.updatedAt = now; return null; }
      openGift(room, key);
      room.revision++; room.updatedAt = now;
      return recipientView(room, key);
    });
    return { room: changed.room, result: changed.value };
  }

  async audit(code: string, token: string): Promise<Audit> {
    const { room } = await this.get(code, token);
    if (room.phase !== 'complete') throw new AppError(409, 'audit_locked', 'The full proof opens after all three parcels, so future clues stay secret.');
    return {
      schema: 'tangle-audit-v1', code: room.code, mode: room.mode, demo: room.demo,
      completedAt: room.completedAt!, score: scoreFor(room),
      rounds: room.recap.map((round, index) => ({ ...structuredClone(round), puzzle: structuredClone(room.puzzles[index]!) })),
      note: 'This report includes all completed puzzle clues and solutions. It excludes names, player tokens and session hashes. Recompute each certificate with game/puzzle.ts verifyPuzzle().',
    };
  }

  async remove(codeInput: string, token: string): Promise<void> {
    const code = normalizeCode(codeInput);
    await this.repository.remove(code, room => {
      const player = authorize(room, token);
      if (player.id !== room.hostId) throw new AppError(403, 'host_only', 'Only the host can close and delete this workshop.');
    });
  }
}

function assertNotExpiredForDeletion(room: StoredRoom, now: number): void {
  if (now < room.expiresAt) throw new AppError(409, 'room_not_expired', 'This workshop is still active.');
}
