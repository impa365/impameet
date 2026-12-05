import type { TranslationLanguage, TranslationVoice } from '@/lib/translation';
import { audit } from '../audit';
import type { SessionUser } from '../auth/session';
import type { Sql } from '../db';
import { badRequest, forbidden } from '../errors';
import { sessionHas } from '../rbac/check';

export interface TranslationVoiceRow extends TranslationVoice {
  id: string;
  languages: TranslationLanguage[];
  position: number;
}

function assertAdmin(user: SessionUser): void {
  if (!sessionHas(user, 'agents.manage')) {
    throw forbidden('Só quem configura agentes de IA edita as vozes da tradução');
  }
}

/** The organization's optional catalogue; an empty list means "use the agent's voices". */
export async function listTranslationVoices(
  sql: Sql,
  tenantId: string,
): Promise<TranslationVoiceRow[]> {
  return sql<TranslationVoiceRow[]>`
    select id, name, voice_id as "voiceId", languages,
           is_default as "isDefault", position
    from translation_voices
    where tenant_id = ${tenantId}
    order by is_default desc, position, name`;
}

/** Replaces the whole catalogue in one transaction; the admin UI saves the list at once. */
export async function replaceTranslationVoices(
  sql: Sql,
  actor: SessionUser,
  voices: TranslationVoice[],
  ip: string | null,
): Promise<TranslationVoiceRow[]> {
  assertAdmin(actor);
  const seen = new Set<string>();
  const rows = voices.map((voice, index) => {
    const voiceId = voice.voiceId.trim();
    if (seen.has(voiceId)) throw badRequest(`A voz ${voiceId} está repetida`);
    seen.add(voiceId);
    return {
      name: voice.name.trim(),
      voiceId,
      languages: [...new Set(voice.languages)],
      isDefault: voice.isDefault,
      position: index,
    };
  });

  await sql.begin(async (tx) => {
    await tx`delete from translation_voices where tenant_id = ${actor.tenantId}`;
    for (const voice of rows) {
      await tx`
        insert into translation_voices
          (tenant_id, name, voice_id, languages, is_default, position)
        values (${actor.tenantId}, ${voice.name}, ${voice.voiceId}, ${voice.languages},
                ${voice.isDefault}, ${voice.position})`;
    }
  });
  await audit(sql, {
    tenantId: actor.tenantId,
    actorId: actor.id,
    action: 'translation.voices_updated',
    target: 'catalog',
    meta: { count: rows.length },
    ip,
  });
  return listTranslationVoices(sql, actor.tenantId);
}
