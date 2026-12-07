import type { Action, RoomResponse, Session } from '../shared/types.ts';

export class RequestError extends Error {
  code: string;
  room?: RoomResponse['room'];
  constructor(message: string, code: string, room?: RoomResponse['room']) { super(message); this.code = code.toUpperCase(); this.room = room; }
}

export async function request<T>(path: string, body?: unknown, session?: Session, method?: string): Promise<T> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(path, { method: method || (body === undefined ? 'GET' : 'POST'), signal: controller.signal, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(session ? { Authorization: `Bearer ${session.token}` } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    const data = await response.json();
    if (!response.ok) throw new RequestError(data.error?.message || 'The workshop could not complete that request.', data.error?.code || 'REQUEST_FAILED', data.room);
    return data as T;
  } catch (error) {
    if (error instanceof RequestError) throw error;
    throw new RequestError('We cannot reach the workshop. Check your connection and try again.', 'NETWORK');
  } finally { clearTimeout(timeout); }
}

export function sendAction(session: Session, action: Action, revision: number) {
  return request<RoomResponse>(`/api/rooms/${session.code}/actions`, { action, expectedRevision: revision, requestId: crypto.randomUUID() }, session);
}

export function readSession(): Session | null {
  try { const value = JSON.parse(sessionStorage.getItem('tangle-seat') || 'null'); return value?.token && value?.code ? value : null; } catch { return null; }
}

export function keepSession(session: Session | null) {
  try { if (session) sessionStorage.setItem('tangle-seat', JSON.stringify(session)); else sessionStorage.removeItem('tangle-seat'); } catch { /* The current session still works when storage is disabled. */ }
}
