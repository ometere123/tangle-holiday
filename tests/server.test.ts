import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { WebSocket } from 'ws';
import { ATTRIBUTES, DOMAIN } from '../shared/catalog.ts';
import { verifyPuzzle } from '../game/puzzle.ts';
import type { Action, RoomView, Session, ServerEvent } from '../shared/types.ts';
import { RoomService, roomView } from '../netlify/server/game.ts';
import { LocalRepository } from '../netlify/server/repository.ts';
import { createTangleServer } from '../netlify/server/app.ts';
import type { StoredRoom } from '../netlify/server/model.ts';

async function fixture(t: test.TestContext, now?: () => number) {
  const directory = await mkdtemp(join(tmpdir(), 'tangle-test-'));
  const file = join(directory, 'rooms.json');
  const repository = new LocalRepository(file);
  const service = new RoomService(repository, now);
  t.after(async () => { await repository.close(); await rm(directory, { recursive: true, force: true }); });
  return { directory, file, repository, service };
}

async function group(service: RoomService, count = 2) {
  const host = await service.create({ name: 'Ada' });
  const members = [host];
  for (let i = 1; i < count; i++) members.push(await service.join(host.room.code, ['Bisi', 'Chen', 'Dev'][i - 1]));
  const room = (await service.act(host.room.code, host.session.token, {
    action: { type: 'start' }, expectedRevision: members.at(-1)!.room.revision, requestId: randomUUID(),
  })).room;
  return { room, members };
}

async function act(service: RoomService, room: StoredRoom, session: Session, action: Action): Promise<StoredRoom> {
  return (await service.act(room.code, session.token, { action, expectedRevision: room.revision, requestId: randomUUID() })).room;
}

async function solve(service: RoomService, initial: StoredRoom, members: { playerId: string; session: Session }[]) {
  let room = initial;
  const target = room.puzzles[room.roundIndex - 1]!.solution;
  for (const attribute of ATTRIBUTES) {
    const owner = members.find(member => roomView(room, member.playerId).me.controls.includes(attribute))!;
    room = await act(service, room, owner.session, { type: 'set', attribute, value: target[attribute] });
  }
  return act(service, room, members[0]!.session, { type: 'check' });
}

test('live private views omit secrets and other players’ clue hands; controls are enforced', async t => {
  const { service } = await fixture(t);
  const { room, members } = await group(service, 4);
  const view = roomView(room, members[0]!.playerId);
  assert.equal(view.me.controls.length, 1);
  assert.deepEqual(view.me.clues, room.puzzles[0]!.hands[0]!.clues);
  assert.equal(view.demoHands.length, 0);
  assert.equal(view.certificate, null);
  const serialized = JSON.stringify(view);
  for (const secret of [room.seed, ...members.map(member => member.session.token), ...room.puzzles.map(puzzle => puzzle.seed)]) {
    assert.equal(serialized.includes(secret), false);
  }
  for (const key of ['"solution":', '"puzzles":', '"tokenHash":', '"seed":']) assert.equal(serialized.includes(key), false);
  const forbidden = ATTRIBUTES.find(attribute => !view.me.controls.includes(attribute))!;
  await assert.rejects(act(service, room, members[0]!.session, { type: 'set', attribute: forbidden, value: DOMAIN[forbidden][0] }), { code: 'not_your_control' });
  await assert.rejects(service.get(room.code, 'x'.repeat(43)), { code: 'unauthorized' });
  await assert.rejects(service.audit(room.code, members[0]!.session.token), { code: 'audit_locked' });
});

test('only hosts start; full and started rooms reject new players; input validation is server-owned', async t => {
  const { service } = await fixture(t);
  const host = await service.create({ name: 'Ada' });
  await assert.rejects(act(service, host.room, host.session, { type: 'start' }), { code: 'need_players' });
  const other = await service.join(host.room.code, 'Bisi');
  await assert.rejects(act(service, other.room, other.session, { type: 'start' }), { code: 'host_only' });
  await assert.rejects(service.join(host.room.code, 'Ada'), { code: 'name_taken' });
  const third = await service.join(host.room.code, 'Chen');
  const fourth = await service.join(host.room.code, 'Dev');
  await assert.rejects(service.join(host.room.code, 'Extra'), { code: 'room_full' });
  const room = await act(service, fourth.room, host.session, { type: 'start' });
  await assert.rejects(service.join(host.room.code, 'Later'), { code: 'already_started' });
  await assert.rejects(act(service, room, host.session, { type: 'set', attribute: 'shape', value: 'exploit' }), { code: 'invalid_value' });
  await assert.rejects(service.create({ name: '', mode: 'cozy' }), { code: 'invalid_name' });
  assert.ok(third.playerId);
});

test('simultaneous stale moves cannot silently overwrite; repeated request IDs are idempotent', async t => {
  const { service, repository } = await fixture(t);
  const { room, members } = await group(service);
  const a = roomView(room, members[0]!.playerId).me.controls[0]!;
  const b = roomView(room, members[1]!.playerId).me.controls[0]!;
  const outcomes = await Promise.allSettled([
    act(service, room, members[0]!.session, { type: 'set', attribute: a, value: DOMAIN[a][1] }),
    act(service, room, members[1]!.session, { type: 'set', attribute: b, value: DOMAIN[b][2] }),
  ]);
  assert.equal(outcomes.filter(result => result.status === 'fulfilled').length, 1);
  const rejected = outcomes.find(result => result.status === 'rejected') as PromiseRejectedResult;
  assert.equal(rejected.reason.code, 'stale_revision');
  const current = (await repository.get(room.code))!;
  assert.equal(current.revision, room.revision + 1);
  const request = { action: { type: 'chat', text: 'Check the ribbon!' } as Action, expectedRevision: current.revision, requestId: randomUUID() };
  const first = await service.act(room.code, members[0]!.session.token, request);
  const duplicate = await service.act(room.code, members[0]!.session.token, request);
  assert.equal(first.room.revision, duplicate.room.revision);
  assert.equal(duplicate.room.chat.length, 1);
});

test('three delivered parcels expose independently verifiable, redacted proof only after completion', async t => {
  const { service } = await fixture(t);
  const { room: initial, members } = await group(service, 3);
  let room = initial;
  for (let i = 1; i <= 3; i++) {
    room = await solve(service, room, members);
    const view = roomView(room, members[0]!.playerId);
    assert.equal(view.certificate?.verified, true);
    assert.equal(view.certificate?.solutionCount, 1);
    assert.ok(view.certificate!.withoutHand.every(count => count > 1));
    assert.notEqual(view.certificate!.seed, room.seed);
    if (i < 3) {
      assert.equal(room.phase, 'round-complete');
      await assert.rejects(service.audit(room.code, members[0]!.session.token), { code: 'audit_locked' });
      room = await act(service, room, members[0]!.session, { type: 'advance' });
    }
  }
  assert.equal(room.phase, 'complete');
  const audit = await service.audit(room.code, members[0]!.session.token);
  assert.equal(audit.score.stars, 9);
  assert.equal(audit.rounds.length, 3);
  assert.ok(audit.rounds.every(round => verifyPuzzle(round.puzzle).valid));
  assert.ok(audit.rounds.every(round => round.solved));
  const text = JSON.stringify(audit);
  for (const secret of ['Ada', 'Bisi', 'Chen', room.seed, ...members.map(member => member.session.token)]) assert.equal(text.includes(secret), false);
});

test('solo practice discloses helper hands on demand and unlocks all four controls', async t => {
  const { service } = await fixture(t);
  const result = await service.create({ name: 'You', demo: true });
  let view = roomView(result.room, result.playerId);
  assert.equal(view.phase, 'playing');
  assert.equal(view.players.length, 1);
  assert.deepEqual(view.me.controls, [...ATTRIBUTES]);
  assert.equal(view.demoHands.length, 3);
  assert.ok(view.demoHands.every(hand => !hand.revealed && hand.clues.length === 0));
  const room = await act(service, result.room, result.session, { type: 'demo-clue', playerIndex: 1 });
  view = roomView(room, result.playerId);
  assert.ok(view.demoHands[0]!.revealed && view.demoHands[0]!.clues.length > 0);
  assert.equal(view.demoHands[1]!.revealed, false);
  await assert.rejects(service.join(room.code, 'Friend'), { code: 'practice_room' });
});

test('rush deadlines are authoritative and reconnecting after expiry closes the round', async t => {
  let now = Date.now();
  const { service } = await fixture(t, () => now);
  const demo = await service.create({ name: 'You', demo: true, mode: 'rush' });
  assert.equal(demo.room.deadlineAt, now + 120_000);
  now += 120_001;
  const refreshed = await service.get(demo.room.code, demo.session.token);
  assert.equal(refreshed.changed, true);
  assert.equal(refreshed.room.phase, 'round-complete');
  assert.equal(refreshed.room.recap[0]!.stars, 0);
  assert.equal(refreshed.room.feedback!.kind, 'time-up');
  const second = await service.get(demo.room.code, demo.session.token);
  assert.equal(second.changed, false);
  assert.equal(second.room.recap.length, 1);
});

test('persistent development state and hashed sessions survive repository restart', async t => {
  const { service, repository, file } = await fixture(t);
  const demo = await service.create({ name: 'You', demo: true });
  const changed = await act(service, demo.room, demo.session, { type: 'set', attribute: 'tag', value: 'heart' });
  await repository.close();
  const fresh = new LocalRepository(file);
  t.after(() => fresh.close());
  const reconnected = await new RoomService(fresh).get(changed.code, demo.session.token);
  assert.equal(reconnected.room.parcel!.tag, 'heart');
  assert.equal(reconnected.room.revision, changed.revision);
  const onDisk = await readFile(file, 'utf8');
  assert.equal(onDisk.includes(demo.session.token), false);
  assert.ok(onDisk.includes('tokenHash'));
});

test('only the host can delete a room, and 24-hour expiry removes retained state', async t => {
  let now = Date.now();
  const { service, repository } = await fixture(t, () => now);
  const { room, members } = await group(service);
  assert.equal(room.expiresAt - room.createdAt, 24 * 60 * 60 * 1000);
  await assert.rejects(service.remove(room.code, members[1]!.session.token), { code: 'host_only' });
  assert.ok(await repository.get(room.code));
  await service.remove(room.code, members[0]!.session.token);
  assert.equal(await repository.get(room.code), null);
  const demo = await service.create({ name: 'You', demo: true });
  now = demo.room.expiresAt + 1;
  await assert.rejects(service.get(demo.room.code, demo.session.token), { code: 'room_expired' });
  assert.equal(await repository.get(demo.room.code), null);
});

async function apiFixture(t: test.TestContext) {
  const data = await fixture(t);
  const app = createTangleServer({ repository: data.repository, rateLimits: false });
  app.server.listen(0, '127.0.0.1');
  await once(app.server, 'listening');
  const address = app.server.address();
  assert.ok(address && typeof address === 'object');
  const url = `http://127.0.0.1:${address.port}`;
  t.after(() => app.close());
  async function request(path: string, method = 'GET', value?: unknown, token?: string, headers?: Record<string, string>) {
    const response = await fetch(url + path, {
      method, headers: { ...(value === undefined ? {} : { 'Content-Type': 'application/json' }), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
      body: value === undefined ? undefined : JSON.stringify(value),
    });
    return { status: response.status, data: await response.json() as any };
  }
  return { ...data, app, url, request };
}

function nextState(socket: WebSocket): Promise<RoomView> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { socket.off('message', onMessage); reject(new Error('Timed out waiting for live state')); }, 3000);
    function onMessage(data: Buffer) {
      const event = JSON.parse(data.toString()) as ServerEvent;
      if (event.type === 'state') { clearTimeout(timer); socket.off('message', onMessage); resolve(event.room); }
    }
    socket.on('message', onMessage);
  });
}

test('real HTTP and two WebSocket clients synchronize without leaking private cards', async t => {
  const { request, url } = await apiFixture(t);
  const host = (await request('/api/rooms', 'POST', { name: 'Ada' })).data;
  const guest = (await request(`/api/rooms/${host.room.code}/join`, 'POST', { name: 'Bisi' })).data;
  const start = await request(`/api/rooms/${host.room.code}/actions`, 'POST', {
    action: { type: 'start' }, expectedRevision: guest.room.revision, requestId: randomUUID(),
  }, host.session.token);
  assert.equal(start.status, 200);
  const sockets = [new WebSocket(url.replace('http:', 'ws:') + '/api/live'), new WebSocket(url.replace('http:', 'ws:') + '/api/live')];
  t.after(() => { for (const socket of sockets) socket.terminate(); });
  await Promise.all(sockets.map(socket => once(socket, 'open')));
  const first = nextState(sockets[0]!);
  sockets[0]!.send(JSON.stringify({ type: 'auth', ...host.session }));
  const hostState = await first;
  const second = nextState(sockets[1]!);
  sockets[1]!.send(JSON.stringify({ type: 'auth', ...guest.session }));
  const guestState = await second;
  assert.notDeepEqual(hostState.me.clues, guestState.me.clues);
  assert.equal(guestState.players.filter(player => player.connected).length, 2);
  const attribute = hostState.me.controls[0]!;
  const statePromise = nextState(sockets[1]!);
  const moved = await request(`/api/rooms/${host.room.code}/actions`, 'POST', {
    action: { type: 'set', attribute, value: DOMAIN[attribute][2] }, expectedRevision: hostState.revision, requestId: randomUUID(),
  }, host.session.token);
  assert.equal(moved.status, 200);
  const mirrored = await statePromise;
  assert.equal(mirrored.parcel![attribute], DOMAIN[attribute][2]);
  assert.equal(mirrored.revision, moved.data.room.revision);
  const stale = await request(`/api/rooms/${host.room.code}/actions`, 'POST', {
    action: { type: 'check' }, expectedRevision: hostState.revision, requestId: randomUUID(),
  }, host.session.token);
  assert.equal(stale.status, 409);
  assert.equal(stale.data.error.code, 'stale_revision');
  assert.equal(stale.data.room.revision, mirrored.revision);
});

test('HTTP refuses missing auth, foreign origins and oversized bodies; reports development mode honestly', async t => {
  const { request } = await apiFixture(t);
  const health = await request('/api/health');
  assert.equal(health.data.environment, 'local-development');
  assert.equal(health.data.storage, 'local-file');
  const demo = (await request('/api/rooms', 'POST', { name: 'You', demo: true })).data;
  assert.equal((await request(`/api/rooms/${demo.room.code}`)).status, 401);
  assert.equal((await request('/api/rooms', 'POST', { name: 'Nope' }, undefined, { Origin: 'https://unrelated.example' })).status, 403);
  assert.equal((await request('/api/rooms', 'POST', { name: 'x'.repeat(20_000) })).status, 413);
  const oversizeMove = await request(`/api/rooms/${demo.room.code}/actions`, 'POST', {
    action: { type: 'chat', text: 'x'.repeat(20_000) }, expectedRevision: demo.room.revision, requestId: randomUUID(),
  }, demo.session.token);
  assert.equal(oversizeMove.status, 413);
  const gift = (await request('/api/rooms', 'POST', { name: 'Giver', recipient: 'Friend' })).data;
  const photoDraft = { chapter: 'past', title: 'A photo', message: 'Memory', emblem: 'heart', photo: 'x'.repeat(20_000) };
  const invalidPhoto = await request(`/api/rooms/${gift.room.code}/actions`, 'POST', {
    action: { type: 'gift-save', draft: photoDraft }, expectedRevision: gift.room.revision, requestId: randomUUID(),
  }, gift.session.token);
  assert.equal(invalidPhoto.status, 400); // Large gift requests reach the bounded photo validator.
  assert.equal(invalidPhoto.data.error.code, 'invalid_gift');
  const oversizedPhoto = await request(`/api/rooms/${gift.room.code}/actions`, 'POST', {
    action: { type: 'gift-save', draft: { ...photoDraft, photo: 'x'.repeat(33_000) } }, expectedRevision: gift.room.revision, requestId: randomUUID(),
  }, gift.session.token);
  assert.equal(oversizedPhoto.status, 413);
  const future = await request(`/api/rooms/${demo.room.code}/audit`, 'GET', undefined, demo.session.token);
  assert.equal(future.status, 409);
  assert.equal(future.data.error.code, 'audit_locked');
});
