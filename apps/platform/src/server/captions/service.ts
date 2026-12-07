import { translatedAudio, translatedCaptions, translationEnabled } from '@/lib/translation';
import type { TranslationVoice } from '@/lib/translation';
import { roomAgents } from '../agents/service';
import { audit } from '../audit';
import type { SessionUser } from '../auth/session';
import type { Sql } from '../db';
import { badRequest, conflict, forbidden, notFound } from '../errors';
import type { LiveKitAdmin, LiveParticipant } from '../livekit-admin';
import { livekitRoomName } from '../livekit';
import { canModerate } from '../moderation/service';
import { tenantLimits } from '../plans';
import type { Room } from '../rooms/service';
import { listTranslationVoices } from '../translation/voices';

export const CAPTIONS_MODE = 'captions';
/** The platform sends the room's live translation settings on this data topic. */
export const TRANSLATION_TOPIC = 'impa.translation';

const isCaptioner = (p: LiveParticipant) => p.isAgent && p.mode === CAPTIONS_MODE;

/** The captioner also transcribes when the meeting is saved or only translated captions are on. */
export function captionsRequested(
  room: Pick<Room, 'autoTranscript' | 'autoHistory' | 'requiredHistory' | 'translationMode'>,
): boolean {
  return (
    room.autoTranscript ||
    room.autoHistory ||
    room.requiredHistory ||
    translatedCaptions(room.translationMode) ||
    translatedAudio(room.translationMode)
  );
}

/** What the captions worker needs to know at dispatch: its agent (or the transcription account). */
export function captionsMetadata(
  room: Pick<Room, 'translationMode' | 'translationEngine' | 'translationLanguages'>,
  source: { agentId?: string; transcription?: boolean },
  voices: TranslationVoice[] = [],
): string {
  return JSON.stringify({
    mode: CAPTIONS_MODE,
    ...(source.agentId ? { agentId: source.agentId } : {}),
    ...(source.transcription ? { transcription: true } : {}),
    // Without an agent there is no LLM/TTS for translation or dubbing; transcription still works.
    translation:
      source.agentId && translationEnabled(room.translationMode)
        ? {
            mode: room.translationMode,
            engine: room.translationEngine,
            languages: room.translationLanguages,
            ...(translatedAudio(room.translationMode) ? { voices } : {}),
          }
        : null,
  });
}

/** Live settings sent to a running captioner (the room changed during the meeting). */
export function translationPayload(
  room: Pick<Room, 'translationMode' | 'translationEngine' | 'translationLanguages'>,
  voices: TranslationVoice[] = [],
): string {
  return JSON.stringify({
    translation: translationEnabled(room.translationMode)
      ? {
          mode: room.translationMode,
          engine: room.translationEngine,
          languages: room.translationLanguages,
          ...(translatedAudio(room.translationMode) ? { voices } : {}),
        }
      : null,
  });
}

/** The optional catalogue is only needed when dubbing is on; captions alone skip the query. */
async function dubbingVoices(
  sql: Sql,
  room: Pick<Room, 'tenantId' | 'translationMode' | 'translationEngine'>,
): Promise<TranslationVoice[]> {
  if (!translatedAudio(room.translationMode) || room.translationEngine !== 'fish') return [];
  return listTranslationVoices(sql, room.tenantId);
}

/**
 * Where the captions get their speech account: the room's own agent wins; without one, the
 * organization's transcription account (no AI agent needed). Neither means no transcription.
 */
async function captionSource(
  sql: Sql,
  room: Room,
): Promise<{ agentId?: string; transcription?: boolean } | null> {
  const [agent] = await roomAgents(sql, room);
  if (agent) return { agentId: agent.id };
  const [configured] = await sql<{ configured: boolean }[]>`
    select (transcription_integration_id is not null and transcription_model is not null) as configured
    from tenants where id = ${room.tenantId}`;
  return configured?.configured ? { transcription: true } : null;
}

async function assertModerator(sql: Sql, lk: LiveKitAdmin, room: Room, user: SessionUser | null) {
  if (!user || !(await canModerate(lk, room, user))) throw forbidden('Só moderadores ligam as legendas');
  if (!(await tenantLimits(sql, room.tenantId)).agents) {
    throw forbidden('O plano atual não inclui legendas e transcrição');
  }
  return user;
}

export async function captionsOn(lk: LiveKitAdmin, room: Room): Promise<boolean> {
  return (await lk.listParticipants(livekitRoomName(room.tenantId, room.slug))).some(isCaptioner);
}

/** Sends the captions worker into the room; it transcribes everyone and saves the transcript. */
export async function startCaptions(
  sql: Sql,
  lk: LiveKitAdmin,
  agentName: string,
  room: Room,
  user: SessionUser | null,
  ip: string | null,
): Promise<void> {
  const actor = await assertModerator(sql, lk, room, user);
  if (await captionsOn(lk, room)) throw conflict('As legendas já estão ligadas');
  // The room's agent uses its own speech account; without one, the organization's transcription
  // account does the job (no AI agent is added to the room).
  const source = await captionSource(sql, room);
  if (!source) {
    throw badRequest('Configure a transcrição em Administração › Transcrição (ou adicione um assistente)');
  }
  const voices = source.agentId ? await dubbingVoices(sql, room) : [];
  await sql`
    insert into caption_sessions (room_id, started_by) values (${room.id}, ${actor.id})
    on conflict (room_id) do update set started_by = excluded.started_by, started_at = now()`;
  await lk.dispatchAgent(
    livekitRoomName(room.tenantId, room.slug),
    agentName,
    captionsMetadata(room, source, voices),
  );
  await audit(sql, {
    tenantId: room.tenantId,
    actorId: actor.id,
    action: 'captions.started',
    target: room.slug,
    ip,
  });
}

/** Removing the worker ends its job, which saves the transcript on the way out. */
export async function stopCaptions(
  sql: Sql,
  lk: LiveKitAdmin,
  room: Room,
  user: SessionUser | null,
  ip: string | null,
): Promise<void> {
  const actor = await assertModerator(sql, lk, room, user);
  const lkRoom = livekitRoomName(room.tenantId, room.slug);
  const workers = (await lk.listParticipants(lkRoom)).filter(isCaptioner);
  if (workers.length === 0) throw notFound('As legendas não estão ligadas');
  for (const w of workers) await lk.remove(lkRoom, w.identity);
  await audit(sql, {
    tenantId: room.tenantId,
    actorId: actor.id,
    action: 'captions.stopped',
    target: room.slug,
    ip,
  });
}

/**
 * Starts the captions worker because the room transcribes or translates captions. Idempotent:
 * does nothing when neither policy is on, the plan forbids it, there is no agent, or it already
 * runs (a running worker only receives the new translation settings).
 */
export async function ensureCaptions(
  sql: Sql,
  lk: LiveKitAdmin,
  agentName: string,
  room: Room,
  actorId: string | null,
  ip: string | null,
): Promise<void> {
  if (!captionsRequested(room)) return;
  if (!(await tenantLimits(sql, room.tenantId)).agents) return;
  const source = await captionSource(sql, room);
  if (!source) return;
  const lkRoom = livekitRoomName(room.tenantId, room.slug);
  const voices = source.agentId ? await dubbingVoices(sql, room) : [];
  if (await captionsOn(lk, room)) {
    // Translation/dubbing still need the room agent's LLM/TTS; transcription alone does not.
    if (source.agentId) {
      await lk.sendData(lkRoom, translationPayload(room, voices), TRANSLATION_TOPIC).catch(() => undefined);
    }
    return;
  }
  const startedBy = actorId ?? room.ownerId;
  if (!startedBy) return;
  await sql`
    insert into caption_sessions (room_id, started_by) values (${room.id}, ${startedBy})
    on conflict (room_id) do update set started_by = excluded.started_by, started_at = now()`;
  await lk.dispatchAgent(lkRoom, agentName, captionsMetadata(room, source, voices));
  await audit(sql, {
    tenantId: room.tenantId,
    actorId: startedBy,
    action: 'captions.started',
    target: room.slug,
    meta: { auto: room.autoTranscript, translation: room.translationMode },
    ip,
  });
}

/** Applies the room's caption policies to the live captions worker (start, update or stop). */
export async function syncCaptions(
  sql: Sql,
  lk: LiveKitAdmin,
  agentName: string,
  room: Room,
  user: SessionUser | null,
  ip: string | null,
): Promise<void> {
  if (captionsRequested(room)) {
    await ensureCaptions(sql, lk, agentName, room, user?.id ?? null, ip);
    return;
  }
  if (!(await captionsOn(lk, room))) return;
  try {
    await stopCaptions(sql, lk, room, user, ip);
  } catch {
    // Already off, or the caller cannot stop — the next leave still saves what was said.
  }
}
