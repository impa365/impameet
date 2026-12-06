import { createHmac, timingSafeEqual } from 'node:crypto';
import { canChat, type ParticipantTier, tierOf } from '@/lib/audience';
import type { Sql } from '../db';
import { badRequest, forbidden, unauthorized } from '../errors';
import { livekitRoomName } from '../livekit';
import type { LiveKitAdmin } from '../livekit-admin';
import type { VerifyToken } from '../moderation/service';
import type { Room } from '../rooms/service';

/** Files above this are rejected before touching the database. */
export const MAX_CHAT_IMAGE_BYTES = 3 * 1024 * 1024;
/** Kept for a week: enough for a meeting, short enough to keep the table small. */
export const CHAT_IMAGE_TTL_MS = 7 * 24 * 60 * 60_000;
/** Signed links live long enough for the longest meeting and a little after it. */
export const CHAT_IMAGE_URL_TTL_MS = 24 * 60 * 60_000;
/** At most this many images per room; older ones are pruned first. */
export const MAX_IMAGES_PER_ROOM = 200;

export const CHAT_IMAGE_MIME = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type ChatImageMime = (typeof CHAT_IMAGE_MIME)[number];

export function isChatImageMime(value: string): value is ChatImageMime {
  return (CHAT_IMAGE_MIME as readonly string[]).includes(value);
}

/** The format is read from the bytes, never trusted from the browser alone. */
export function detectChatImageMime(data: Buffer): ChatImageMime | null {
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg';
  if (
    data.length >= 8 &&
    data[0] === 0x89 &&
    data[1] === 0x50 &&
    data[2] === 0x4e &&
    data[3] === 0x47 &&
    data[4] === 0x0d &&
    data[5] === 0x0a &&
    data[6] === 0x1a &&
    data[7] === 0x0a
  )
    return 'image/png';
  if (
    data.length >= 12 &&
    data.toString('ascii', 0, 4) === 'RIFF' &&
    data.toString('ascii', 8, 12) === 'WEBP'
  )
    return 'image/webp';
  return null;
}

/** The caller is a live participant of this room and the current chat policy lets them write. */
export async function chatAuthor(
  lk: LiveKitAdmin,
  room: Room,
  token: string | null,
  verify: VerifyToken,
): Promise<{ identity: string; name: string; tier: ParticipantTier }> {
  if (!token) throw unauthorized();
  const claims = await verify(token);
  if (!claims) throw unauthorized('Sessão da reunião inválida; entre de novo');
  const main = livekitRoomName(room.tenantId, room.slug);
  if (claims.room !== main && !claims.room.startsWith(`${main}~`))
    throw forbidden('Este token não é desta sala');
  const live = await lk.listParticipants(claims.room).catch(() => []);
  const participant = live.find((p) => p.identity === claims.identity);
  if (!participant) throw unauthorized('Entre na reunião antes de enviar mensagens');
  if (participant.isAgent) throw forbidden('Agentes não enviam mensagens por aqui');
  const tier = participant.tier ?? tierOf(claims.role ?? undefined, claims.tier ?? undefined);
  if (!canChat(tier, room.chatPolicy)) throw forbidden('Você não pode enviar mensagens nesta sala');
  return { identity: claims.identity, name: participant.name || claims.name, tier };
}

export async function saveChatImage(
  sql: Sql,
  room: Room,
  identity: string,
  mime: ChatImageMime,
  data: Buffer,
): Promise<{ id: string }> {
  if (data.length === 0) throw badRequest('A imagem está vazia');
  if (data.length > MAX_CHAT_IMAGE_BYTES) throw badRequest('A imagem deve ter no máximo 3 MB');
  const [row] = await sql<{ id: string }[]>`
    insert into chat_images (tenant_id, room_id, created_by, mime, bytes, data)
    values (${room.tenantId}, ${room.id}, ${identity}, ${mime}, ${data.length}, ${data})
    returning id`;
  // The chat itself disappears with the call; its images do not need to live much longer.
  await sql`
    delete from chat_images
    where room_id = ${room.id} and created_at < now() - make_interval(secs => ${CHAT_IMAGE_TTL_MS / 1000})`;
  await sql`
    delete from chat_images
    where room_id = ${room.id} and id not in (
      select id from chat_images where room_id = ${room.id}
      order by created_at desc limit ${MAX_IMAGES_PER_ROOM}
    )`;
  return { id: row.id };
}

export async function readChatImage(
  sql: Sql,
  room: Room,
  id: string,
): Promise<{ mime: ChatImageMime; data: Buffer } | null> {
  const [row] = await sql<{ mime: ChatImageMime; data: Buffer }[]>`
    select mime, data from chat_images where id = ${id} and room_id = ${room.id}`;
  if (!row) return null;
  return { mime: row.mime, data: Buffer.from(row.data) };
}

const signature = (secret: string, roomId: string, id: string, exp: number) =>
  createHmac('sha256', secret).update(`${roomId}.${id}.${exp}`).digest('base64url');

export function chatImageUrl(
  secret: string,
  room: Pick<Room, 'id' | 'slug'>,
  id: string,
  now = Date.now(),
): string {
  const exp = Math.floor((now + CHAT_IMAGE_URL_TTL_MS) / 1000);
  const sig = signature(secret, room.id, id, exp);
  return `/api/rooms/${encodeURIComponent(room.slug)}/chat-images/${id}?exp=${exp}&sig=${sig}`;
}

export function validChatImageSignature(
  secret: string,
  room: Pick<Room, 'id'>,
  id: string,
  exp: string | null,
  sig: string | null,
  now = Date.now(),
): boolean {
  if (!exp || !sig || !/^\d{1,12}$/.test(exp)) return false;
  const expires = Number(exp);
  if (expires * 1000 < now) return false;
  const expected = Buffer.from(signature(secret, room.id, id, expires));
  const given = Buffer.from(sig);
  return expected.length === given.length && timingSafeEqual(expected, given);
}
