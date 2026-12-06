import { db } from '@/server/db';
import { readerUser } from '@/server/guard';
import { handle, json } from '@/server/http';
import { listHistory } from '@/server/history/service';

export const dynamic = 'force-dynamic';

/** Saved meetings the signed-in person may read. */
export async function GET(): Promise<Response> {
  return handle(async () => json({ sessions: await listHistory(db(), await readerUser()) }));
}
