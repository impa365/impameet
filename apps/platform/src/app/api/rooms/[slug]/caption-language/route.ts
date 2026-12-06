import { config } from '@/server/config';
import { db } from '@/server/db';
import { notFound, tooManyRequests } from '@/server/errors';
import { assertSameOrigin, clientIp, handle, json, readJson } from '@/server/http';
import { limits } from '@/server/limits';
import { lk } from '@/server/livekit-client';
import { currentTenant } from '@/server/request';
import { setCaptionLanguage } from '@/server/rooms/caption-language';
import { findRoom } from '@/server/rooms/service';
import { captionLanguageInput, roomSlug } from '@/server/validation';

export const dynamic = 'force-dynamic';

/** The language this viewer reads captions in; the join token proves who they are. */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  return handle(async () => {
    assertSameOrigin(req);
    if (!limits.captionLanguagePerIp.take(`caption-language:${clientIp(req)}`)) {
      throw tooManyRequests();
    }
    const ctx = await currentTenant();
    if (!ctx) throw notFound('Organização não encontrada');
    const room = await findRoom(db(), ctx.tenant.id, roomSlug.parse((await params).slug));
    if (!room) throw notFound('Sala não encontrada');
    const input = await readJson(req, captionLanguageInput);
    return json(await setCaptionLanguage(config(), lk(), room, input.token, input.language));
  });
}
