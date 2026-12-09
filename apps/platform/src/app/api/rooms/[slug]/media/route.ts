import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';
import { config } from '@/server/config';
import { db } from '@/server/db';
import { AppError, badRequest, forbidden, notFound, tooManyRequests } from '@/server/errors';
import { assertSameOrigin, clientIp, handle, json } from '@/server/http';
import { limits } from '@/server/limits';
import { lk } from '@/server/livekit-client';
import { ROOM_TOKEN_HEADER, roomModerator, tokenVerifier } from '@/server/moderation/service';
import { recordingDeps } from '@/server/recordings/client';
import { currentTenant, currentUser } from '@/server/request';
import { findRoom } from '@/server/rooms/service';
import {
  MAX_STUDIO_MEDIA_BYTES,
  MAX_STUDIO_MEDIA_PER_ROOM,
  assertMediaName,
  countStudioMedia,
  detectStudioMediaMime,
  isStudioMediaMime,
  listStudioMedia,
  saveStudioMedia,
  studioMediaDir,
  studioMediaFileName,
  studioMediaUrl,
} from '@/server/studio-media/service';
import { roomSlug } from '@/server/validation';

export const dynamic = 'force-dynamic';

async function loadRoom(params: Promise<{ slug: string }>) {
  const ctx = await currentTenant();
  if (!ctx) throw notFound('Organização não encontrada');
  const room = await findRoom(db(), ctx.tenant.id, roomSlug.parse((await params).slug));
  if (!room) throw notFound('Sala não encontrada');
  return room;
}

async function producer(req: Request, room: Awaited<ReturnType<typeof loadRoom>>) {
  const cfg = config();
  const who = await roomModerator(lk(), room, await currentUser(), {
    token: req.headers.get(ROOM_TOKEN_HEADER),
    verify: tokenVerifier(cfg.livekitApiKey, cfg.livekitApiSecret),
  });
  if (!who) throw forbidden('Só produtores podem usar a biblioteca de mídia');
  return { cfg, who };
}

function mediaName(raw: string | null): string {
  if (!raw) throw badRequest('Informe um nome para a mídia');
  try {
    return assertMediaName(decodeURIComponent(raw));
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw badRequest('Nome de mídia inválido');
  }
}

/** The producer's uploaded media, with fresh signed links. */
export async function GET(
  req: Request,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  return handle(async () => {
    const room = await loadRoom(params);
    if (!room.studio) throw forbidden('Mídia é exclusiva do Estúdio');
    const { cfg } = await producer(req, room);
    const media = await listStudioMedia(db(), room);
    return json({
      media: media.map((item) => ({
        ...item,
        url: studioMediaUrl(cfg.encryptionKey ?? cfg.livekitApiSecret, room, item.id),
      })),
    });
  });
}

/**
 * Streams a producer's MP4/WebM into the recordings volume. The browser sends the file as the
 * raw body (no multipart) so a large upload never has to sit in memory.
 */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  return handle(async () => {
    assertSameOrigin(req);
    const room = await loadRoom(params);
    if (!room.studio) throw forbidden('Mídia é exclusiva do Estúdio');
    const { cfg, who } = await producer(req, room);
    const key = who.userId ?? who.identity ?? clientIp(req) ?? 'media';
    if (!limits.studioMediaUploadPerUser.take(key)) throw tooManyRequests();

    const recorder = recordingDeps();
    if (!recorder) {
      throw new AppError(501, 'media_unavailable', 'O armazenamento de mídia não está configurado');
    }
    if ((await countStudioMedia(db(), room)) >= MAX_STUDIO_MEDIA_PER_ROOM) {
      throw badRequest(`A biblioteca desta sala já tem ${MAX_STUDIO_MEDIA_PER_ROOM} vídeos`);
    }

    const mime = (req.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    if (!isStudioMediaMime(mime)) throw badRequest('Envie um vídeo MP4 ou WebM');
    const declared = Number(req.headers.get('content-length') ?? 0);
    if (declared > MAX_STUDIO_MEDIA_BYTES) {
      throw new AppError(413, 'media_too_large', 'O vídeo deve ter no máximo 200 MB');
    }
    const name = mediaName(req.headers.get('x-media-name'));
    if (!req.body) throw badRequest('Envie o vídeo');

    const id = randomUUID();
    const fileName = studioMediaFileName(id, mime);
    const dir = studioMediaDir(recorder.recordingsDir);
    await mkdir(dir, { recursive: true });
    const finalPath = path.join(dir, fileName);
    const tempPath = `${finalPath}.part`;
    let total = 0;
    let sniffed = false;
    const limit = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        total += chunk.length;
        if (total > MAX_STUDIO_MEDIA_BYTES) {
          callback(new AppError(413, 'media_too_large', 'O vídeo deve ter no máximo 200 MB'));
          return;
        }
        if (!sniffed) {
          sniffed = true;
          if (!detectStudioMediaMime(chunk)) {
            callback(badRequest('O arquivo não é um vídeo MP4 ou WebM válido'));
            return;
          }
        }
        callback(null, chunk);
      },
    });

    try {
      await pipeline(
        Readable.fromWeb(req.body as unknown as NodeReadableStream<Uint8Array>),
        limit,
        createWriteStream(tempPath),
      );
      const info = await stat(tempPath);
      if (!info.isFile() || info.size === 0) throw badRequest('O vídeo está vazio');
      await rename(tempPath, finalPath);
      const media = await saveStudioMedia(db(), room, who.userId, name, mime, info.size, fileName);
      return json({
        media: {
          ...media,
          url: studioMediaUrl(cfg.encryptionKey ?? cfg.livekitApiSecret, room, media.id),
        },
      });
    } catch (error) {
      await rm(tempPath, { force: true }).catch(() => undefined);
      await rm(finalPath, { force: true }).catch(() => undefined);
      throw error;
    }
  });
}
