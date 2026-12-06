import { TRANSLATION_VOICE_ATTRIBUTE } from '@/lib/translation';
import type { Config } from '../config';
import { badRequest, forbidden } from '../errors';
import type { LiveKitAdmin } from '../livekit-admin';
import { livekitRoomName } from '../livekit';
import { joinClaims } from './hand';
import type { Room } from './service';
import { listTranslationVoices } from '../translation/voices';

/**
 * Stores the speaker's own voice in the organization catalogue. The listener never writes
 * this: it changes how everyone hears that speaker, not how they listen.
 */
export async function setTranslationVoice(
  sql: Parameters<typeof listTranslationVoices>[0],
  cfg: Pick<Config, 'livekitApiKey' | 'livekitApiSecret'>,
  lk: LiveKitAdmin,
  room: Room,
  token: string,
  voiceId: string,
): Promise<{ voiceId: string }> {
  const claims = joinClaims(cfg, token);
  const main = livekitRoomName(room.tenantId, room.slug);
  if (!claims || !(claims.room === main || claims.room.startsWith(`${main}~`))) {
    throw forbidden('Entre na reunião antes de escolher a voz');
  }
  if (room.translationEngine !== 'fish') {
    throw forbidden('A voz do falante só se aplica ao motor Fish Audio');
  }
  const live = await lk.listParticipants(claims.room);
  const me = live.find((p) => p.identity === claims.identity && !p.isAgent);
  if (!me) {
    throw forbidden('Você não está nesta reunião');
  }
  if (me.canPublish === false) {
    throw forbidden('Apenas quem pode falar escolhe uma voz');
  }
  if (voiceId) {
    const catalogue = await listTranslationVoices(sql, room.tenantId);
    if (!catalogue.some((voice) => voice.voiceId === voiceId)) {
      throw badRequest('Essa voz não está no catálogo da organização');
    }
  }
  await lk.setAttributes(claims.room, claims.identity, {
    [TRANSLATION_VOICE_ATTRIBUTE]: voiceId,
  });
  return { voiceId };
}
