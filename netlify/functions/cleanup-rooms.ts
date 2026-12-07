import { getDatabase } from '@netlify/database';

// Scheduled production cleanup. Active reads also remove expired rooms.
export default async function cleanupRooms(): Promise<Response> {
  const db = getDatabase();
  const deleted = await db.sql<{ code: string }>`DELETE FROM tangle_rooms WHERE expires_at <= NOW() RETURNING code`;
  return Response.json({ deleted: deleted.length });
}

export const config = { schedule: '0 * * * *' };
