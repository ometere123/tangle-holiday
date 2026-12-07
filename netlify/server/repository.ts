import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { StoredRoom } from './model.ts';
import { AppError } from './errors.ts';

export interface Repository {
  readonly kind: 'local-file' | 'netlify-database';
  get(code: string): Promise<StoredRoom | null>;
  create(room: StoredRoom): Promise<boolean>;
  mutate<T>(code: string, change: (room: StoredRoom) => T): Promise<{ room: StoredRoom; value: T }>;
  remove(code: string, check: (room: StoredRoom) => void): Promise<void>;
  close(): Promise<void>;
}

/** Explicit development adapter. Never selected on Netlify. Atomic renames and a
 * process-wide queue protect local development; production uses Postgres locks. */
export class LocalRepository implements Repository {
  readonly kind = 'local-file' as const;
  private file: string;
  private queue: Promise<unknown> = Promise.resolve();
  constructor(file: string) { this.file = file; }

  private async read(): Promise<Record<string, StoredRoom>> {
    try {
      const data = JSON.parse(await readFile(this.file, 'utf8'));
      if (!data || data.schema !== 1 || !data.rooms || typeof data.rooms !== 'object') {
        throw new Error('Invalid Tangle local data file');
      }
      return data.rooms as Record<string, StoredRoom>;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
      throw error;
    }
  }

  private async write(rooms: Record<string, StoredRoom>): Promise<void> {
    await mkdir(dirname(this.file), { recursive: true, mode: 0o700 });
    const temporary = `${this.file}.${randomUUID()}.tmp`;
    await writeFile(temporary, JSON.stringify({ schema: 1, rooms }), { mode: 0o600 });
    await rename(temporary, this.file);
  }

  private serial<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.queue.then(operation, operation);
    this.queue = next.catch(() => undefined);
    return next;
  }

  get(code: string): Promise<StoredRoom | null> {
    return this.serial(async () => structuredClone((await this.read())[code] ?? null));
  }

  create(room: StoredRoom): Promise<boolean> {
    return this.serial(async () => {
      const rooms = await this.read();
      if (rooms[room.code]) return false;
      for (const [code, item] of Object.entries(rooms)) {
        if (item.expiresAt < Date.now()) delete rooms[code];
      }
      rooms[room.code] = structuredClone(room);
      await this.write(rooms);
      return true;
    });
  }

  mutate<T>(code: string, change: (room: StoredRoom) => T): Promise<{ room: StoredRoom; value: T }> {
    return this.serial(async () => {
      const rooms = await this.read();
      const room = rooms[code];
      if (!room) throw new AppError(404, 'room_not_found', 'That workshop could not be found. Check the room code.');
      const value = change(room);
      rooms[code] = room;
      await this.write(rooms);
      return { room: structuredClone(room), value };
    });
  }

  remove(code: string, check: (room: StoredRoom) => void): Promise<void> {
    return this.serial(async () => {
      const rooms = await this.read();
      const room = rooms[code];
      if (!room) throw new AppError(404, 'room_not_found', 'This workshop has already closed.');
      check(room);
      delete rooms[code];
      await this.write(rooms);
    });
  }

  async close(): Promise<void> { await this.queue; }
}

type PoolClient = {
  query: (text: string, values?: unknown[]) => Promise<{ rows: Record<string, unknown>[]; rowCount: number | null }>;
  release: () => void;
};
type Pool = {
  query: PoolClient['query'];
  connect: () => Promise<PoolClient>;
  end: () => Promise<void>;
};

export class NetlifyDatabaseRepository implements Repository {
  readonly kind = 'netlify-database' as const;
  private poolPromise: Promise<Pool> | null = null;

  private pool(): Promise<Pool> {
    if (!this.poolPromise) {
      this.poolPromise = import('@netlify/database').then(({ getDatabase }) => getDatabase().pool as unknown as Pool);
    }
    return this.poolPromise;
  }

  async get(code: string): Promise<StoredRoom | null> {
    const result = await (await this.pool()).query('SELECT state FROM tangle_rooms WHERE code = $1', [code]);
    return result.rows[0] ? result.rows[0].state as StoredRoom : null;
  }

  async create(room: StoredRoom): Promise<boolean> {
    await (await this.pool()).query('DELETE FROM tangle_rooms WHERE expires_at <= NOW()');
    const result = await (await this.pool()).query(
      'INSERT INTO tangle_rooms (code, state, expires_at) VALUES ($1, $2::jsonb, $3) ON CONFLICT (code) DO NOTHING RETURNING code',
      [room.code, JSON.stringify(room), new Date(room.expiresAt)],
    );
    return result.rows.length === 1;
  }

  async mutate<T>(code: string, change: (room: StoredRoom) => T): Promise<{ room: StoredRoom; value: T }> {
    const client = await (await this.pool()).connect();
    try {
      await client.query('BEGIN');
      const result = await client.query('SELECT state FROM tangle_rooms WHERE code = $1 FOR UPDATE', [code]);
      if (!result.rows[0]) throw new AppError(404, 'room_not_found', 'That workshop could not be found. Check the room code.');
      const room = result.rows[0].state as StoredRoom;
      const value = change(room);
      await client.query('UPDATE tangle_rooms SET state = $2::jsonb, updated_at = NOW() WHERE code = $1', [code, JSON.stringify(room)]);
      await client.query('COMMIT');
      return { room, value };
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async remove(code: string, check: (room: StoredRoom) => void): Promise<void> {
    const client = await (await this.pool()).connect();
    try {
      await client.query('BEGIN');
      const result = await client.query('SELECT state FROM tangle_rooms WHERE code = $1 FOR UPDATE', [code]);
      if (!result.rows[0]) throw new AppError(404, 'room_not_found', 'This workshop has already closed.');
      check(result.rows[0].state as StoredRoom);
      await client.query('DELETE FROM tangle_rooms WHERE code = $1', [code]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally { client.release(); }
  }

  async close(): Promise<void> {
    if (this.poolPromise) await (await this.poolPromise).end();
  }
}

