import { z } from 'zod';
import { saveChatMessage } from '@/server/chat/service';
import { config } from '@/server/config';
import { db } from '@/server/db';
import { handle, json, readJson } from '@/server/http';
import { internalAuthorized } from '@/server/internal';
import { findRoom } from '@/server/rooms/service';
import { agentChatInput } from '@/server/validation';

export const dynamic = 'force-dynamic';

const agentId = z.string().uuid();
const hidden = () => json({ error: { code: 'not_found', message: 'Not found' } }, 404);

/**
 * The voice agent's written chat message, with the LiveKit stream id the browsers saw, so the
 * saved meeting has the same conversation and moderators can remove it for everyone.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  if (!internalAuthorized(req, config().internalToken)) return hidden();
  return handle(async () => {
    const id = agentId.parse((await params).id);
    const input = await readJson(req, agentChatInput, 16 * 1024);
    const sql = db();
    const [agent] = await sql<{ name: string; tenantId: string }[]>`
      select name, tenant_id as "tenantId" from agents where id = ${id}`;
    if (!agent) return hidden();
    const dot = input.room.indexOf('.');
    const tenantId = input.room.slice(0, dot);
    if (tenantId !== agent.tenantId) return hidden();
    const slug = input.room.slice(dot + 1).split('~')[0];
    const room = await findRoom(sql, tenantId, slug);
    if (!room) return json({ stored: false }, 201);
    const stored = await saveChatMessage(
      sql,
      room,
      { identity: `agent-${id}`, name: agent.name, agent: true },
      input.id,
      input.text,
    );
    return json({ stored }, 201);
  });
}
