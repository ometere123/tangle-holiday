import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { WebSocket, WebSocketServer } from 'ws';
import { createHash } from 'node:crypto';
import type { ActionRequest, ServerEvent } from '../../shared/types.ts';
import type { StoredRoom } from './model.ts';
import type { Repository } from './repository.ts';
import { AppError } from './errors.ts';
import { RoomService, roomView } from './game.ts';

const MAX_BODY_BYTES = 16 * 1024;
const MAX_GIFT_BODY_BYTES = 32 * 1024;
interface SocketSession { code: string; playerId: string; revision: number }
interface AppOptions { repository: Repository; staticDirectory?: string; now?: () => number; rateLimits?: boolean }

class Limiter {
  private buckets = new Map<string, { count: number; resetAt: number }>();
  take(key: string, count: number, interval: number): boolean {
    const now = Date.now();
    let bucket = this.buckets.get(key);
    if (!bucket || now >= bucket.resetAt) {
      bucket = { count: 0, resetAt: now + interval };
      if (this.buckets.size > 5000) this.buckets.delete(this.buckets.keys().next().value!);
      this.buckets.set(key, bucket);
    }
    bucket.count++;
    return bucket.count <= count;
  }
}

function securityHeaders(res: ServerResponse): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Netlify-CDN-Cache-Control', 'no-store');
  res.setHeader('X-Frame-Options', 'DENY');
}

function json(res: ServerResponse, status: number, value: unknown): void {
  if (res.writableEnded) return;
  securityHeaders(res);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(value));
}

async function body(req: IncomingMessage, allowGiftPhoto = false): Promise<Record<string, unknown>> {
  const maxBytes = allowGiftPhoto ? MAX_GIFT_BODY_BYTES : MAX_BODY_BYTES;
  const contentType = req.headers['content-type'] ?? '';
  if (!contentType.startsWith('application/json')) throw new AppError(415, 'json_required', 'Send this request as JSON.');
  if (Number(req.headers['content-length'] ?? 0) > maxBytes) {
    req.resume();
    throw new AppError(413, 'payload_too_large', 'That message is too large for this workshop.');
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > maxBytes) {
      req.resume();
      throw new AppError(413, 'payload_too_large', 'That message is too large for this workshop.');
    }
    chunks.push(Buffer.from(chunk));
  }
  let parsed: unknown;
  try { parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new AppError(400, 'invalid_json', 'That request could not be read. Please try again.'); }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new AppError(400, 'invalid_json', 'Send a JSON object.');
  const input = parsed as Record<string, unknown>;
  if (size > MAX_BODY_BYTES && (!allowGiftPhoto || !input.action || typeof input.action !== 'object' || (input.action as Record<string, unknown>).type !== 'gift-save')) {
    throw new AppError(413, 'payload_too_large', 'That message is too large for this workshop.');
  }
  return input;
}

function bearer(req: IncomingMessage): string {
  const header = req.headers.authorization ?? '';
  if (!header.startsWith('Bearer ')) throw new AppError(401, 'unauthorized', 'Join this workshop before opening its private clues.');
  return header.slice(7);
}

function validOrigin(req: IncomingMessage, local: boolean): boolean {
  const origin = req.headers.origin;
  if (!origin) return true; // Non-browser callers still need a session token.
  try {
    const source = new URL(origin);
    const host = req.headers.host;
    if (source.host === host && ['http:', 'https:'].includes(source.protocol)) return true;
    return local && ['localhost', '127.0.0.1', '[::1]'].includes(source.hostname);
  } catch { return false; }
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.txt': 'text/plain; charset=utf-8',
};

async function staticResponse(req: IncomingMessage, res: ServerResponse, pathname: string, directory: string): Promise<void> {
  const base = resolve(directory);
  let target = resolve(base, `.${decodeURIComponent(pathname)}`);
  if (target !== base && !target.startsWith(base + sep)) throw new AppError(403, 'forbidden', 'That file is outside the workshop.');
  try {
    if ((await stat(target)).isDirectory()) target = resolve(target, 'index.html');
    await stat(target);
  } catch {
    target = resolve(base, 'index.html');
  }
  let bytes: Buffer;
  try { bytes = await readFile(target); }
  catch { throw new AppError(503, 'frontend_not_built', 'Build the frontend with npm run build, then open this page again.'); }
  securityHeaders(res);
  res.writeHead(200, { 'Content-Type': MIME[extname(target)] ?? 'application/octet-stream' });
  res.end(req.method === 'HEAD' ? undefined : bytes);
}

export function createTangleServer(options: AppOptions) {
  const { repository } = options;
  const local = repository.kind === 'local-file';
  const service = new RoomService(repository, options.now);
  const limiter = new Limiter();
  const sessions = new Map<WebSocket, SocketSession>();
  const authenticationPending = new Set<WebSocket>();
  const live = new Set<WebSocket>();
  const checking = new Set<string>();
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096, perMessageDeflate: false });
  let closed = false;

  function limit(key: string, count: number, interval = 60_000): void {
    if (options.rateLimits !== false && !limiter.take(key, count, interval)) throw new AppError(429, 'too_many_requests', 'The workshop needs a short breather. Please try again in a moment.');
  }
  function connected(code: string): Set<string> {
    return new Set([...sessions.values()].filter(item => item.code === code).map(item => item.playerId));
  }
  function send(socket: WebSocket, event: ServerEvent): void {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(event));
  }
  function publish(room: StoredRoom): void {
    const present = connected(room.code);
    for (const [socket, session] of sessions) {
      if (session.code !== room.code || room.revision < session.revision) continue;
      session.revision = room.revision;
      send(socket, { type: 'state', room: roomView(room, session.playerId, present, service.now()) });
    }
  }
  async function republish(code: string): Promise<void> {
    const room = await repository.get(code);
    if (room) publish(room);
    else {
      for (const [socket, session] of sessions) {
        if (session.code === code) {
          send(socket, { type: 'error', code: 'room_closed', message: 'This workshop has closed and its gameplay data was deleted.' });
          socket.close(1000, 'Workshop closed');
        }
      }
    }
  }

  const server = createServer(async (req, res) => {
    try {
      if (closed) throw new AppError(503, 'restarting', 'The workshop is reconnecting. Please try again.');
      const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
      const pathname = url.pathname;
      if (!pathname.startsWith('/api/')) {
        if (options.staticDirectory && (req.method === 'GET' || req.method === 'HEAD')) {
          await staticResponse(req, res, pathname, options.staticDirectory);
          return;
        }
        throw new AppError(404, 'not_found', 'That page is not part of this workshop.');
      }
      if (!validOrigin(req, local)) throw new AppError(403, 'origin_rejected', 'Open the workshop on its own website to play.');
      const ip = String(req.headers['x-nf-client-connection-ip'] ?? req.socket.remoteAddress ?? 'unknown').slice(0, 128);
      limit(`http:${ip}`, 360);
      if (req.method === 'GET' && pathname === '/api/health') {
        json(res, 200, {
          ok: true, app: 'Tangle', primitive: 'Netlify Server', storage: repository.kind,
          runtime: process.version, transport: 'WebSocket',
          environment: local ? 'local-development' : 'netlify', giftWorld: 'v1',
          note: local ? 'This is the explicit development adapter; production requires Netlify Database.' : 'Persistent room state uses transactional Postgres.',
        });
        return;
      }
      if (req.method === 'POST' && pathname === '/api/rooms') {
        limit(`create:${ip}`, 15);
        const input = await body(req);
        const result = await service.create(input);
        json(res, 201, { room: roomView(result.room, result.playerId, connected(result.room.code), service.now()), session: result.session });
        return;
      }
      const match = pathname.match(/^\/api\/rooms\/([A-Za-z2-9]{6})(?:\/(join|actions|audit|gift))?$/);
      if (!match) throw new AppError(404, 'not_found', 'That workshop endpoint does not exist.');
      const code = match[1]!.toUpperCase();
      const endpoint = match[2];
      if (req.method === 'POST' && endpoint === 'join') {
        limit(`join:${ip}`, 30);
        const input = await body(req);
        const result = await service.join(code, input.name);
        publish(result.room);
        json(res, 201, { room: roomView(result.room, result.playerId, connected(code), service.now()), session: result.session });
        return;
      }
      if (endpoint === 'gift') {
        const key = bearer(req);
        limit(`gift:${ip}`, 60);
        if (req.method === 'GET') {
          const result = await service.recipientGift(code, key, 'read');
          json(res, 200, result.result); return;
        }
        if (req.method === 'POST' || req.method === 'DELETE') {
          const result = await service.recipientGift(code, key, req.method === 'POST' ? 'open' : 'delete');
          publish(result.room);
          json(res, 200, result.result ?? { deleted: true }); return;
        }
        throw new AppError(405, 'method_not_allowed', 'That method is not supported here.');
      }
      const token = bearer(req);
      if (req.method === 'DELETE' && endpoint === undefined) {
        await service.remove(code, token);
        for (const [socket, session] of sessions) {
          if (session.code === code) {
            send(socket, { type: 'error', code: 'room_closed', message: 'The host closed this workshop and deleted its gameplay data.' });
            socket.close(1000, 'Workshop closed');
          }
        }
        json(res, 200, { deleted: true, code });
        return;
      }
      if (req.method === 'GET' && endpoint === undefined) {
        const result = await service.get(code, token);
        if (result.changed) publish(result.room);
        json(res, 200, { room: roomView(result.room, result.playerId, connected(code), service.now()) });
        return;
      }
      if (req.method === 'GET' && endpoint === 'audit') {
        const audit = await service.audit(code, token);
        res.setHeader('Content-Disposition', `attachment; filename="tangle-${code}-proof.json"`);
        json(res, 200, audit);
        return;
      }
      if (req.method === 'POST' && endpoint === 'actions') {
        limit(`action:${createHash('sha256').update(token).digest('hex')}`, 180);
        const input = await body(req, true) as unknown as ActionRequest;
        try {
          const result = await service.act(code, token, input);
          publish(result.room);
          json(res, 200, { room: roomView(result.room, result.playerId, connected(code), service.now()) });
        } catch (error) {
          if (error instanceof AppError && error.code === 'stale_revision') {
            const result = await service.get(code, token);
            json(res, 409, { error: { code: error.code, message: error.message }, room: roomView(result.room, result.playerId, connected(code), service.now()) });
            return;
          }
          throw error;
        }
        return;
      }
      throw new AppError(405, 'method_not_allowed', 'That method is not supported here.');
    } catch (error) {
      const known = error instanceof AppError;
      if (!known) console.error('Tangle request failed:', error instanceof Error ? error.name : 'UnknownError');
      if (known && error.status === 429) res.setHeader('Retry-After', '2');
      json(res, known ? error.status : 503, { error: { code: known ? error.code : 'service_unavailable', message: known ? error.message : 'The workshop could not save that move. Please try again shortly.' } });
    }
  });
  server.requestTimeout = 20_000;
  server.headersTimeout = 15_000;
  server.maxHeadersCount = 40;

  server.on('upgrade', (req, socket, head) => {
    try {
      const path = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`).pathname;
      if (path !== '/api/live' || !validOrigin(req, local) || closed) {
        socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); socket.destroy(); return;
      }
      const ip = String(req.headers['x-nf-client-connection-ip'] ?? req.socket.remoteAddress ?? 'unknown').slice(0, 128);
      limit(`ws:${ip}`, 60);
      if (wss.clients.size >= 120) throw new AppError(429, 'connections_full', 'The workshop is full.');
      wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws, req));
    } catch {
      socket.write('HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\n\r\n'); socket.destroy();
    }
  });

  wss.on('connection', socket => {
    live.add(socket);
    const timeout = setTimeout(() => { if (!sessions.has(socket)) socket.close(1008, 'Authenticate first'); }, 5000);
    timeout.unref();
    socket.on('pong', () => live.add(socket));
    socket.on('error', () => undefined);
    socket.on('message', async (data, isBinary) => {
      try {
        if (isBinary) throw new AppError(400, 'json_required', 'Use JSON messages.');
        const message = JSON.parse(data.toString()) as Record<string, unknown>;
        if (!message || typeof message !== 'object') throw new AppError(400, 'invalid_message', 'Use a JSON message.');
        const session = sessions.get(socket);
        if (!session) {
          if (message.type !== 'auth' || typeof message.code !== 'string' || typeof message.token !== 'string') throw new AppError(401, 'unauthorized', 'Authenticate before joining the live workshop.');
          if (authenticationPending.has(socket)) return;
          authenticationPending.add(socket);
          try {
            const result = await service.get(message.code, message.token);
            if (socket.readyState !== WebSocket.OPEN) return;
            sessions.set(socket, { code: result.room.code, playerId: result.playerId, revision: 0 });
            clearTimeout(timeout);
            publish(result.room);
          } finally { authenticationPending.delete(socket); }
          return;
        }
        limit(`ping:${session.code}:${session.playerId}`, 120);
        if (message.type === 'ping') { send(socket, { type: 'pong', serverTime: service.now() }); return; }
        throw new AppError(400, 'invalid_message', 'Use the room action endpoint for moves.');
      } catch (error) {
        const known = error instanceof AppError;
        send(socket, { type: 'error', code: known ? error.code : 'invalid_message', message: known ? error.message : 'That live message could not be read.' });
        if (!sessions.has(socket)) socket.close(1008, 'Authentication required');
      }
    });
    socket.on('close', () => {
      clearTimeout(timeout);
      const session = sessions.get(socket);
      sessions.delete(socket); live.delete(socket); authenticationPending.delete(socket);
      if (session && !closed) void republish(session.code).catch(() => undefined);
    });
  });

  const heartbeat = setInterval(() => {
    for (const socket of wss.clients) {
      if (!live.has(socket)) { socket.terminate(); continue; }
      live.delete(socket);
      socket.ping();
    }
  }, 25_000);
  heartbeat.unref();

  let ticks = 0;
  const reconcile = setInterval(() => {
    ticks++;
    for (const code of new Set([...sessions.values()].map(item => item.code))) {
      if (checking.has(code)) continue;
      checking.add(code);
      void service.tick(code).then(async changed => {
        if (changed) publish(changed);
        else if (ticks % 5 === 0) await republish(code);
      }).catch(() => undefined).finally(() => checking.delete(code));
    }
  }, 1000);
  reconcile.unref();

  async function close(): Promise<void> {
    if (closed) return;
    closed = true;
    clearInterval(heartbeat); clearInterval(reconcile);
    for (const socket of wss.clients) socket.close(1012, 'Workshop restarting');
    const terminate = setTimeout(() => { for (const socket of wss.clients) socket.terminate(); }, 500);
    terminate.unref();
    await new Promise<void>(done => wss.close(() => done()));
    clearTimeout(terminate);
    if (server.listening) await new Promise<void>(done => server.close(() => done()));
    await repository.close();
  }

  return { server, service, close, publish };
}

