import { rm } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { config } from '@/server/config';
import { db } from '@/server/db';
import { forbidden, notFound } from '@/server/errors';
import { assertSameOrigin, handle, json } from '@/server/http';
import { lk } from '@/server/livekit-client';
import { ROOM_TOKEN_HEADER, roomModerator, tokenVerifier } from '@/server/moderation/service';
import { recordingDeps } from '@/server/recordings/client';
import { currentTenant, currentUser } from '@/server/request';
import { findRoom } from '@/server/rooms/service';
import {
  deleteStudioMedia,
  findStudioMedia,
  openStudioMedia,
  studioMediaDir,
  studioMediaPath,
  studioMediaStream,
  validStudioMediaSignature,
} from '@/server/studio-media/service';
import { roomSlug } from '@/server/validation';

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function loadRoom(params: Promise<{ slug: string }>) {
  const ctx = await currentTenant();
  if (!ctx) throw notFound('Organização não encontrada');
  const room = await findRoom(db(), ctx.tenant.id, roomSlug.parse((await params).slug));
  if (!room) throw notFound('Sala não encontrada');
  return room;
}

function parseRange(range: string | null, size: number): { start: number; end: number } | null {
  if (!range) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  if (!match) return null;
  const [, rawStart, rawEnd] = match;
  if (!rawStart && !rawEnd) return null;
  let start: number;
  let end: number;
  if (!rawStart) {
    const suffix = Number(rawEnd);
    if (!Number.isFinite(suffix) || suffix <= 0) return null;
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(rawStart);
    end = rawEnd ? Number(rawEnd) : size - 1;
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= size) return null;
  return { start, end: Math.min(end, size - 1) };
}

/** Signed media URL: no token header, so <video> and Egress can load it directly. */
export async function GET(
  req: Request,
  { params }: { params: Promise<{ slug: string; id: string }> },
): Promise<Response> {
  return serve(req, params);
}

export async function HEAD(
  req: Request,
  { params }: { params: Promise<{ slug: string; id: string }> },
): Promise<Response> {
  return serve(req, params, true);
}

async function serve(
  req: Request,
  params: Promise<{ slug: string; id: string }>,
  head = false,
): Promise<Response> {
  return handle(async () => {
    const { slug, id } = await params;
    const room = await loadRoom(Promise.resolve({ slug }));
    if (!room.studio) throw notFound('Mídia não encontrada');
    const cfg = config();
    const url = new URL(req.url);
    if (
      !UUID.test(id) ||
      !validStudioMediaSignature(
        cfg.encryptionKey ?? cfg.livekitApiSecret,
        room,
        id,
        url.searchParams.get('exp'),
        url.searchParams.get('sig'),
      )
    ) {
      throw notFound('Mídia não encontrada');
    }
    const media = await findStudioMedia(db(), room, id);
    const recorder = recordingDeps();
    if (!media || !recorder) throw notFound('Mídia não encontrada');
    const opened = await openStudioMedia(studioMediaDir(recorder.recordingsDir), media.fileName);
    if (!opened) throw notFound('Mídia não encontrada');

    const base = {
      'content-type': media.mime,
      'accept-ranges': 'bytes',
      'cache-control': 'private, max-age=86400, immutable',
      'x-content-type-options': 'nosniff',
      'content-disposition': `inline; filename="midia.${media.mime === 'video/mp4' ? 'mp4' : 'webm'}"`,
    };
    const range = req.headers.get('range');
    if (range && !head) {
      const part = parseRange(range, opened.size);
      if (!part) {
        return new Response(null, {
          status: 416,
          headers: { ...base, 'content-range': `bytes */${opened.size}` },
        });
      }
      const stream = studioMediaStream(opened.file, part.start, part.end);
      return new Response(Readable.toWeb(stream) as unknown as ReadableStream<Uint8Array>, {
        status: 206,
        headers: {
          ...base,
          'content-length': String(part.end - part.start + 1),
          'content-range': `bytes ${part.start}-${part.end}/${opened.size}`,
        },
      });
    }
    if (head) {
      return new Response(null, {
        headers: { ...base, 'content-length': String(opened.size) },
      });
    }
    return new Response(
      Readable.toWeb(studioMediaStream(opened.file)) as unknown as ReadableStream<Uint8Array>,
      { headers: { ...base, 'content-length': String(opened.size) } },
    );
  });
}

/** Removes one uploaded video and its file. Sources already using its URL stop playing. */
export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ slug: string; id: string }> },
): Promise<Response> {
  return handle(async () => {
    assertSameOrigin(req);
    const { slug, id } = await params;
    const room = await loadRoom(Promise.resolve({ slug }));
    if (!room.studio) throw forbidden('Mídia é exclusiva do Estúdio');
    const cfg = config();
    const who = await roomModerator(lk(), room, await currentUser(), {
      token: req.headers.get(ROOM_TOKEN_HEADER),
      verify: tokenVerifier(cfg.livekitApiKey, cfg.livekitApiSecret),
    });
    if (!who) throw forbidden('Só produtores podem apagar mídia');
    if (!UUID.test(id)) throw notFound('Mídia não encontrada');
    const media = await findStudioMedia(db(), room, id);
    if (!media) throw notFound('Mídia não encontrada');
    await deleteStudioMedia(db(), room, id);
    const recorder = recordingDeps();
    if (recorder) {
      await rm(studioMediaPath(studioMediaDir(recorder.recordingsDir), media.fileName), {
        force: true,
      }).catch(() => undefined);
    }
    return json({ ok: true });
  });
}
