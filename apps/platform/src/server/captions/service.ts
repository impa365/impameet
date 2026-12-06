import { translatedAudio, translatedCaptions, translationEnabled } from '@/lib/translation';
import type { TranslationVoice } from '@/lib/translation';
import { roomAgents, defaultAgentId, findTenantAgent } from '../agents/service';
import { audit } from '../audit';
import type { SessionUser } from '../auth/session';
import type { Sql } from '../db';
import { badRequest, conflict, forbidden, notFound } from '../errors';
import type { LiveKitAdmin, LiveParticipant } from '../livekit-admin';
import { livekitRoomName } from '../livekit';
import { canModerate } from '../moderation/service';
import { tenantLimits } from '../plans';
import type { Room } from '../rooms/service';
import { historyEnabled } from '../rooms/sessions';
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

/** What the captions worker needs to know at dispatch: its agent and the room's translation. */
export function captionsMetadata(
  room: Pick<Room, 'translationMode' | 'translationEngine' | 'translationLanguages'>,
  agentId: string,
  voices: TranslationVoice[] = [],
): string {
  return JSON.stringify({
    mode: CAPTIONS_MODE,
    agentId,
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
 * The agent whose speech provider transcribes the meeting. When the room has no agent but the
 * meeting is saved, the organization's default agent is used: a required history cannot depend
 * on someone remembering to add an assistant to the room.
 */
async function captionAgent(sql: Sql, room: Room) {
  const [agent] = await roomAgents(sql, room);
  if (agent) return agent;
  if (!historyEnabled(room)) return null;
  const id = await defaultAgentId(sql, room.tenantId);
  if (!id) return null;
  const fallback = await findTenantAgent(sql, room.tenantId, id);
  if (!fallback?.ready) return null;
  return { id: fallback.id, name: fallback.name, description: fallback.description };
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
  // Transcription uses the STT provider, account and model chosen for the room's agent: there is
  // no server-wide fallback.
  const agent = await captionAgent(sql, room);
  if (!agent) throw badRequest('Para transcrever, a sala precisa de um assistente de IA configurado');
  const voices = await dubbingVoices(sql, room);
  await sql`
    insert into caption_sessions (room_id, started_by) values (${room.id}, ${actor.id})
    on conflict (room_id) do update set started_by = excluded.started_by, started_at = now()`;
  await lk.dispatchAgent(
    livekitRoomName(room.tenantId, room.slug),
    agentName,
    captionsMetadata(room, agent.id, voices),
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
  const lkRoom = livekitRoomName(room.tenantId, room.slug);
  const voices = await dubbingVoices(sql, room);
  if (await captionsOn(lk, room)) {
    await lk.sendData(lkRoom, translationPayload(room, voices), TRANSLATION_TOPIC).catch(() => undefined);
    return;
  }
  const agent = await captionAgent(sql, room);
  if (!agent) return;
  const startedBy = actorId ?? room.ownerId;
  if (!startedBy) return;
  await sql`
    insert into caption_sessions (room_id, started_by) values (${room.id}, ${startedBy})
    on conflict (room_id) do update set started_by = excluded.started_by, started_at = now()`;
  await lk.dispatchAgent(lkRoom, agentName, captionsMetadata(room, agent.id, voices));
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
