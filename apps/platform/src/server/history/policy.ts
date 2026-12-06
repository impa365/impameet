import { audit } from '../audit';
import type { SessionUser } from '../auth/session';
import type { Sql } from '../db';

/** The organization saves every meeting's history (chat and speech), whatever the room says. */
export async function setRequireHistory(
  sql: Sql,
  actor: SessionUser,
  required: boolean,
  ip: string | null,
): Promise<void> {
  const { requirePermission } = await import('../rbac/service');
  await requirePermission(sql, actor, 'security.manage');
  await sql`update tenants set require_history = ${required} where id = ${actor.tenantId}`;
  await audit(sql, {
    tenantId: actor.tenantId,
    actorId: actor.id,
    action: 'tenant.require_history',
    meta: { required },
    ip,
  });
}
