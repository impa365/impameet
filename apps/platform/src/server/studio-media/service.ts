import { createHmac, timingSafeEqual } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import type { Sql } from '../db';
import { badRequest, notFound } from '../errors';
import type { Room } from '../rooms/service';

/** Playout files above this are rejected. */
export const MAX_STUDIO_MEDIA_BYTES = 200 * 1024 * 1024;
/** Long enough for a season of a show; the producer can re-add from the library after that. */
export const STUDIO_MEDIA_URL_TTL_MS = 30 * 24 * 60 * 60_000;
/** A room keeps a small library, not a video archive. */
export const MAX_STUDIO_MEDIA_PER_ROOM = 40;
/** Unreferenced uploads expire after 30 days; a current scene keeps its file. */
export const STUDIO_MEDIA_TTL_MS = 30 * 24 * 60 * 60_000;
const ORPHAN_MIN_AGE_MS = 60 * 60_000;

export const STUDIO_MEDIA_MIME = ['video/mp4', 'video/webm'] as const;
export type StudioMediaMime = (typeof STUDIO_MEDIA_MIME)[number];

export function isStudioMediaMime(value: string): value is StudioMediaMime {
  return (STUDIO_MEDIA_MIME as readonly string[]).includes(value);
}

/** The container is read from the bytes, never trusted from the browser alone. */
export function detectStudioMediaMime(data: Uint8Array): StudioMediaMime | null {
  if (data.length >= 12 && String.fromCharCode(data[4], data[5], data[6], data[7]) === 'ftyp') {
    return 'video/mp4';
  }
  if (data.length >= 4 && data[0] === 0x1a && data[1] === 0x45 && data[2] === 0xdf && data[3] === 0xa3) {
    return 'video/webm';
  }
  return null;
}

const extensionOf = (mime: StudioMediaMime) => (mime === 'video/mp4' ? 'mp4' : 'webm');

export interface StudioMedia {
  id: string;
  name: string;
  mime: StudioMediaMime;
  bytes: number;
  fileName: string;
  createdAt: Date;
}

const COLUMNS = (sql: Sql) => sql`
  m.id, m.name, m.mime, m.bytes::float8 as bytes, m.file_name as "fileName",
  m.created_at as "createdAt"`;

export async function listStudioMedia(sql: Sql, room: Room): Promise<StudioMedia[]> {
  return sql<StudioMedia[]>`
    select ${COLUMNS(sql)} from studio_media m
    where m.room_id = ${room.id}
    order by m.created_at desc`;
}

export async function countStudioMedia(sql: Sql, room: Room): Promise<number> {
  const [{ n }] = await sql<{ n: number }[]>`
    select count(*)::int as n from studio_media where room_id = ${room.id}`;
  return n;
}

export async function findStudioMedia(sql: Sql, room: Room, id: string): Promise<StudioMedia | null> {
  const [row] = await sql<StudioMedia[]>`
    select ${COLUMNS(sql)} from studio_media m
    where m.id = ${id} and m.room_id = ${room.id}`;
  return row ?? null;
}

export async function saveStudioMedia(
  sql: Sql,
  room: Room,
  actorId: string | null,
  name: string,
  mime: StudioMediaMime,
  bytes: number,
  fileName: string,
): Promise<StudioMedia> {
  const cleanName = name.trim().slice(0, 80) || 'Mídia';
  const [row] = await sql<StudioMedia[]>`
    insert into studio_media (tenant_id, room_id, created_by, name, mime, bytes, file_name)
    values (${room.tenantId}, ${room.id}, ${actorId}, ${cleanName}, ${mime}, ${bytes}, ${fileName})
    returning id, name, mime, bytes::float8 as bytes, file_name as "fileName", created_at as "createdAt"`;
  return row;
}

export async function deleteStudioMedia(sql: Sql, room: Room, id: string): Promise<StudioMedia | null> {
  const [row] = await sql<StudioMedia[]>`
    delete from studio_media
    where id = ${id} and room_id = ${room.id}
    returning id, name, mime, bytes::float8 as bytes, file_name as "fileName", created_at as "createdAt"`;
  return row ?? null;
}

export function studioMediaDir(recordingsDir: string): string {
  return path.join(recordingsDir, 'media');
}

export function studioMediaFileName(id: string, mime: StudioMediaMime): string {
  return `${id}.${extensionOf(mime)}`;
}

const FILE_NAME = /^[0-9a-f-]{36}\.(mp4|webm)$/;

export function studioMediaPath(dir: string, fileName: string): string {
  if (!FILE_NAME.test(fileName)) throw notFound('Mídia não encontrada');
  return path.join(dir, fileName);
}

export async function openStudioMedia(
  dir: string,
  fileName: string,
): Promise<{ file: string; size: number } | null> {
  const file = studioMediaPath(dir, fileName);
  const info = await stat(file).catch(() => null);
  if (!info?.isFile()) return null;
  return { file, size: info.size };
}

export function studioMediaStream(file: string, start?: number, end?: number) {
  return createReadStream(file, start === undefined ? undefined : { start, end });
}

const signature = (secret: string, roomId: string, id: string, exp: number) =>
  createHmac('sha256', secret).update(`media.${roomId}.${id}.${exp}`).digest('base64url');

export function studioMediaUrl(
  secret: string,
  room: Pick<Room, 'id' | 'slug'>,
  id: string,
  now = Date.now(),
): string {
  const exp = Math.floor((now + STUDIO_MEDIA_URL_TTL_MS) / 1000);
  const sig = signature(secret, room.id, id, exp);
  return `/api/rooms/${encodeURIComponent(room.slug)}/media/${id}?exp=${exp}&sig=${sig}`;
}

export function validStudioMediaSignature(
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

export function assertMediaName(name: string): string {
  const clean = name.trim().slice(0, 80);
  if (!clean) throw badRequest('Informe um nome para a mídia');
  return clean;
}

/**
 * Removes old uploads that no room scene references and files left behind without a row.
 * Runs in the background worker; a file used by a scene is kept even after the age limit.
 */
export async function pruneStudioMedia(
  sql: Sql,
  dir: string,
  now = Date.now(),
): Promise<{ removed: number; orphans: number }> {
  const cutoff = new Date(now - STUDIO_MEDIA_TTL_MS);
  const old = await sql<{ id: string; fileName: string }[]>`
    select id, file_name as "fileName" from studio_media
    where created_at < ${cutoff}`;
  let removed = 0;
  for (const row of old) {
    const [used] = await sql<{ ok: number }[]>`
      select 1 as ok from rooms
      where studio_state::text like ${`%${row.id}%`}
      limit 1`;
    if (used) continue;
    await sql`delete from studio_media where id = ${row.id}`;
    await rm(studioMediaPath(dir, row.fileName), { force: true }).catch(() => undefined);
    removed += 1;
  }

  let names: string[];
  try {
    names = await readdir(dir);
  } catch {
    return { removed, orphans: 0 };
  }
  const known = new Set(
    (await sql<{ fileName: string }[]>`select file_name as "fileName" from studio_media`).map(
      (row) => row.fileName,
    ),
  );
  let orphans = 0;
  for (const name of names) {
    if (!FILE_NAME.test(name) || known.has(name)) continue;
    const file = path.join(dir, name);
    const info = await stat(file).catch(() => null);
    if (!info?.isFile() || now - info.mtimeMs < ORPHAN_MIN_AGE_MS) continue;
    await rm(file, { force: true }).catch(() => undefined);
    orphans += 1;
  }
  return { removed, orphans };
}
