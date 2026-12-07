import { config } from '@/server/config';
import { db } from '@/server/db';
import { json } from '@/server/http';
import { internalAuthorized } from '@/server/internal';
import { parseMasterKey } from '@/server/security/secrets';
import { transcriptionForWorker } from '@/server/transcription/service';

export const dynamic = 'force-dynamic';

/** The captions worker fetches the room's transcription account (X-Internal-Token required). */
export async function GET(req: Request): Promise<Response> {
  const notFound = json({ error: { code: 'not_found', message: 'Not found' } }, 404);
  if (!internalAuthorized(req, config().internalToken)) return notFound;
  const room = new URL(req.url).searchParams.get('room');
  if (!room || room.length > 200) return notFound;
  const raw = config().encryptionKey;
  const transcription = await transcriptionForWorker(db(), raw ? parseMasterKey(raw) : null, room);
  return transcription ? json({ transcription }) : notFound;
}
