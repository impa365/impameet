import { ensureCaptions } from '@/server/captions/service';
import { config } from '@/server/config';
import { setRequireMfa } from '@/server/auth/mfa';
import { db } from '@/server/db';
import { forbidden } from '@/server/errors';
import { readerUser, writerUser } from '@/server/guard';
import { setRequireHistory } from '@/server/history/policy';
import { clientIp, handle, json, readJson } from '@/server/http';
import { livekitRoomName } from '@/server/livekit';
import { lk } from '@/server/livekit-client';
import { POLICY_TOPIC, roomPolicies } from '@/server/rooms/join';
import { findRoom } from '@/server/rooms/service';
import { securityPolicyInput } from '@/server/validation';

export const dynamic = 'force-dynamic';

/** The organization's sign-in and meeting-history policies. */
export async function GET(): Promise<Response> {
  return handle(async () => {
    const actor = await readerUser();
    if (actor.role !== 'admin') throw forbidden();
    const [row] = await db()<
      { requireMfa: boolean; requireHistory: boolean; users: number; withMfa: number }[]
    >`
      select t.require_mfa as "requireMfa", t.require_history as "requireHistory",
             count(u.id)::int as users,
             count(u.id) filter (where exists (
               select 1 from user_mfa m where m.user_id = u.id
                 and (m.totp_enabled_at is not null or m.email_enabled_at is not null))
               or exists (select 1 from webauthn_credentials w where w.user_id = u.id))::int as "withMfa"
      from tenants t left join users u on u.tenant_id = t.id and u.status = 'active'
      where t.id = ${actor.tenantId} group by t.require_mfa, t.require_history`;
    return json({ security: row });
  });
}

export async function PUT(req: Request): Promise<Response> {
  return handle(async () => {
    const actor = await writerUser(req);
    const patch = await readJson(req, securityPolicyInput);
    const ip = clientIp(req);
    if (patch.required !== undefined) await setRequireMfa(db(), actor, patch.required, ip);
    if (patch.requireHistory !== undefined) {
      await setRequireHistory(db(), actor, patch.requireHistory, ip);
      // Meetings already running also change right away: the note and, when on, the recording.
      void syncHistoryPolicyInLiveRooms(actor, patch.requireHistory).catch(() => undefined);
    }
    return json({ ok: true });
  });
}

async function syncHistoryPolicyInLiveRooms(
  actor: { id: string; tenantId: string },
  enabled: boolean,
): Promise<void> {
  const sql = db();
  const open = new Map(
    (
      await lk()
        .listRooms()
        .catch(() => [])
    ).map((r) => [r.name, r.participants]),
  );
  const rooms = await sql<{ slug: string }[]>`select slug from rooms where tenant_id = ${actor.tenantId}`;
  for (const { slug } of rooms) {
    const room = await findRoom(sql, actor.tenantId, slug);
    if (!room) continue;
    const name = livekitRoomName(room.tenantId, room.slug);
    if (!open.get(name)) continue;
    if (enabled) {
      await ensureCaptions(sql, lk(), config().agentName, room, actor.id, null).catch(() => undefined);
    }
    await lk()
      .sendData(name, JSON.stringify(roomPolicies(room)), POLICY_TOPIC)
      .catch(() => undefined);
  }
}
