import { CAPTION_LANGUAGE_ATTRIBUTE } from '@/lib/captions';
import { DUB_LANGUAGE_ATTRIBUTE } from '@/lib/translation';
import type { Config } from '../config';
import { forbidden } from '../errors';
import type { LiveKitAdmin } from '../livekit-admin';
import { livekitRoomName } from '../livekit';
import { joinClaims } from './hand';
import type { Room } from './service';

export type CaptionLanguageChoice = 'original' | 'pt' | 'en' | 'es';

/**
 * Stores the viewer's caption language on their LiveKit participant. Participants cannot
 * change their own attributes (the role/hand live there), so the join token proves who is
 * asking and the server writes only this one attribute.
 */
export async function setCaptionLanguage(
  cfg: Pick<Config, 'livekitApiKey' | 'livekitApiSecret'>,
  lk: LiveKitAdmin,
  room: Room,
  token: string,
  language: CaptionLanguageChoice,
): Promise<{ language: CaptionLanguageChoice }> {
  const claims = joinClaims(cfg, token);
  const main = livekitRoomName(room.tenantId, room.slug);
  if (!claims || !(claims.room === main || claims.room.startsWith(`${main}~`))) {
    throw forbidden('Entre na reunião antes de escolher o idioma');
  }
  const live = await lk.listParticipants(claims.room);
  if (!live.some((p) => p.identity === claims.identity && !p.isAgent)) {
    throw forbidden('Você não está nesta reunião');
  }
  await lk.setAttributes(claims.room, claims.identity, {
    [CAPTION_LANGUAGE_ATTRIBUTE]: language === 'original' ? '' : language,
    [DUB_LANGUAGE_ATTRIBUTE]: language === 'original' ? '' : language,
  });
  return { language };
}
