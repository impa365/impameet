import { canAsk, tierOf, type ParticipantTier } from '@/lib/audience';
import { audit } from '../audit';
import type { SessionUser } from '../auth/session';
import type { Config } from '../config';
import type { Sql } from '../db';
import { forbidden, notFound, tooManyRequests } from '../errors';
import type { LiveKitAdmin } from '../livekit-admin';
import { livekitRoomName } from '../livekit';
import { limits } from '../limits';
import { roomModerator, tokenVerifier } from '../moderation/service';
import { joinClaims } from './hand';
import type { Room } from './service';

export type QuestionStatus = 'pending' | 'answered' | 'hidden';

export interface Question {
  id: string;
  question: string;
  authorName: string;
  authorTier: ParticipantTier;
  status: QuestionStatus;
  answer: string | null;
  createdAt: Date;
  answeredAt: Date | null;
}

const QUESTION_COLUMNS = (sql: Sql) => sql`
  id, question, author_name as "authorName", author_tier as "authorTier", status,
  answer, created_at as "createdAt", answered_at as "answeredAt"`;

function assertInRoom(
  cfg: Pick<Config, 'livekitApiKey' | 'livekitApiSecret'>,
  room: Room,
  token: string,
): { identity: string; roomName: string } {
  const claims = joinClaims(cfg, token);
  const main = livekitRoomName(room.tenantId, room.slug);
  if (!claims || !(claims.room === main || claims.room.startsWith(`${main}~`))) {
    throw forbidden('Entre na reunião antes de perguntar');
  }
  return { identity: claims.identity, roomName: claims.room };
}

/** Who is asking, according to the room (the token only proves the identity). */
async function asker(
  lk: LiveKitAdmin,
  cfg: Pick<Config, 'livekitApiKey' | 'livekitApiSecret'>,
  room: Room,
  token: string,
): Promise<{ identity: string; roomName: string; name: string; tier: ParticipantTier }> {
  const { identity, roomName } = assertInRoom(cfg, room, token);
  const live = await lk.listParticipants(roomName);
  const participant = live.find((p) => p.identity === identity && !p.isAgent);
  if (!participant) throw forbidden('Você não está nesta reunião');
  return {
    identity,
    roomName,
    name: participant.name || identity,
    tier: participant.tier ?? tierOf(participant.role, undefined),
  };
}

/** A question from the audience; the join token proves who asked (guests have no session). */
export async function askQuestion(
  sql: Sql,
  cfg: Pick<Config, 'livekitApiKey' | 'livekitApiSecret'>,
  lk: LiveKitAdmin,
  room: Room,
  token: string,
  question: string,
  ip: string | null,
): Promise<Question> {
  if (room.qaPolicy === 'off') throw forbidden('As perguntas estão desativadas nesta sala');
  const who = await asker(lk, cfg, room, token);
  if (!canAsk(who.tier, room.qaPolicy)) {
    throw forbidden('Só membros podem enviar perguntas nesta sala');
  }
  if (!limits.questionPerIp.take(`question:${ip ?? 'unknown'}`)) throw tooManyRequests();
  if (!limits.questionPerIdentity.take(`question:${who.identity}`)) throw tooManyRequests();
  const [row] = await sql<Question[]>`
    insert into room_questions
      (room_id, tenant_id, author_identity, author_name, author_tier, question)
    values (${room.id}, ${room.tenantId}, ${who.identity}, ${who.name}, ${who.tier}, ${question})
    returning ${QUESTION_COLUMNS(sql)}`;
  await audit(sql, {
    tenantId: room.tenantId,
    actorId: null,
    action: 'question.asked',
    target: room.slug,
    meta: { id: row.id, tier: who.tier },
    ip,
  });
  return row;
}

/** The moderator queue, or the author's own questions plus the public answered ones. */
export async function listQuestions(
  sql: Sql,
  cfg: Pick<Config, 'livekitApiKey' | 'livekitApiSecret'>,
  lk: LiveKitAdmin,
  room: Room,
  user: SessionUser | null,
  token: string | null,
): Promise<{
  canModerate: boolean;
  pending: Question[];
  answered: Question[];
  mine: Question[];
}> {
  const who = await roomModerator(lk, room, user, {
    token,
    verify: tokenVerifier(cfg.livekitApiKey, cfg.livekitApiSecret),
  });
  if (who) {
    const pending = await sql<Question[]>`
      select ${QUESTION_COLUMNS(sql)} from room_questions
      where room_id = ${room.id} and status = 'pending'
      order by created_at limit 100`;
    const answered = await sql<Question[]>`
      select ${QUESTION_COLUMNS(sql)} from room_questions
      where room_id = ${room.id} and status = 'answered'
      order by answered_at desc nulls last limit 100`;
    return { canModerate: true, pending, answered, mine: [] };
  }

  if (!token) throw forbidden('Entre na reunião para ver as perguntas');
  const author = await asker(lk, cfg, room, token);
  const mine = await sql<Question[]>`
    select ${QUESTION_COLUMNS(sql)} from room_questions
    where room_id = ${room.id} and author_identity = ${author.identity}
    order by created_at desc limit 50`;
  const answered = await sql<Question[]>`
    select ${QUESTION_COLUMNS(sql)} from room_questions
    where room_id = ${room.id} and status = 'answered'
    order by answered_at desc nulls last limit 100`;
  return { canModerate: false, pending: [], answered, mine };
}

/** A moderator answers or hides a question. Hiding keeps it out of the public list. */
export async function answerQuestion(
  sql: Sql,
  cfg: Pick<Config, 'livekitApiKey' | 'livekitApiSecret'>,
  lk: LiveKitAdmin,
  room: Room,
  user: SessionUser | null,
  token: string | null,
  input: { id: string; status: 'answered' | 'hidden'; answer?: string },
  ip: string | null,
): Promise<Question> {
  const who = await roomModerator(lk, room, user, {
    token,
    verify: tokenVerifier(cfg.livekitApiKey, cfg.livekitApiSecret),
  });
  if (!who) throw forbidden('Só a produção pode responder perguntas');
  const answer = input.status === 'answered' ? (input.answer ?? null) : null;
  const [row] = await sql<Question[]>`
    update room_questions set
      status = ${input.status},
      answer = ${answer},
      answered_at = case when ${input.status} = 'answered' then now() else null end
    where id = ${input.id} and room_id = ${room.id} and tenant_id = ${room.tenantId}
    returning ${QUESTION_COLUMNS(sql)}`;
  if (!row) throw notFound('Pergunta não encontrada');
  await audit(sql, {
    tenantId: room.tenantId,
    actorId: who.userId,
    action: `question.${input.status}`,
    target: `${room.slug}:${input.id}`,
    meta: who.userId ? {} : { by: who.name, identity: who.identity ?? '' },
    ip,
  });
  return row;
}
