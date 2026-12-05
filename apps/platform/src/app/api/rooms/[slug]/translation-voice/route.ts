import { config } from '@/server/config';
import { db } from '@/server/db';
import { notFound, tooManyRequests } from '@/server/errors';
import { assertSameOrigin, clientIp, handle, json, readJson } from '@/server/http';
import { limits } from '@/server/limits';
import { lk } from '@/server/livekit-client';
import { currentTenant } from '@/server/request';
import { findRoom } from '@/server/rooms/service';
import { setTranslationVoice } from '@/server/rooms/translation-voice';
import { roomSlug, translationVoiceChoiceInput } from '@/server/validation';

export const dynamic = 'force-dynamic';

/** The speaker's own voice in the dubbing catalogue; empty means automatic. */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  return handle(async () => {
    assertSameOrigin(req);
    if (!limits.captionLanguagePerIp.take(`translation-voice:${clientIp(req)}`)) {
      throw tooManyRequests();
    }
    const ctx = await currentTenant();
    if (!ctx) throw notFound('Organização não encontrada');
    const room = await findRoom(db(), ctx.tenant.id, roomSlug.parse((await params).slug));
    if (!room) throw notFound('Sala não encontrada');
    const input = await readJson(req, translationVoiceChoiceInput);
    return json(
      await setTranslationVoice(db(), config(), lk(), room, input.token, input.voiceId),
    );
  });
}
