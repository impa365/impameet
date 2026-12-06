import type { SessionUser } from '../auth/session';
import type { Sql } from '../db';
import { notFound } from '../errors';
import type { Minutes, ReportPerson } from '../insights/reports';
import { canManageAllRooms } from '../rooms/service';
import type { SessionEndReason } from '../rooms/sessions';
import { type TranscriptLine, formatTranscript } from '../transcripts/service';

export interface HistorySummary {
  id: string;
  roomName: string;
  startedAt: Date;
  endedAt: Date | null;
  endedReason: SessionEndReason | null;
  people: number;
  chatCount: number;
  speechCount: number;
  reportCount: number;
}

export interface HistoryPerson {
  identity: string;
  userId: string | null;
  name: string;
  joinedAt: Date;
}

export interface HistoryChatLine {
  id: string;
  name: string;
  body: string;
  kind: 'text' | 'image';
  at: Date;
}

export interface HistorySpeechLine {
  at: number;
  identity: string;
  name: string;
  text: string;
}

export interface HistoryReport {
  id: string;
  status: 'pending' | 'ready' | 'failed';
  minutes: Minutes | null;
  participants: ReportPerson[];
  agentName: string | null;
}

export interface HistoryDetail extends Omit<
  HistorySummary,
  'people' | 'chatCount' | 'speechCount' | 'reportCount'
> {
  history: boolean;
  participants: HistoryPerson[];
  chat: HistoryChatLine[];
  speech: HistorySpeechLine[];
  reports: HistoryReport[];
}

/** Admins and managers see every saved meeting; others see the ones they own or joined. */
export async function listHistory(sql: Sql, user: SessionUser): Promise<HistorySummary[]> {
  const all = canManageAllRooms(user);
  return sql<HistorySummary[]>`
    select s.id, s.room_name as "roomName", s.started_at as "startedAt", s.ended_at as "endedAt",
           s.ended_reason as "endedReason",
           (select count(distinct coalesce(p.user_id::text, p.identity))::int
             from room_session_people p where p.session_id = s.id) as people,
           (select count(*)::int from room_chat_messages m
             where m.session_id = s.id and m.deleted_at is null) as "chatCount",
           (select coalesce(sum(t.line_count), 0)::int from transcripts t
             where t.session_id = s.id) as "speechCount",
           (select count(*)::int from meeting_reports m
             where m.session_id = s.id) as "reportCount"
    from room_sessions s join rooms r on r.id = s.room_id
    where s.tenant_id = ${user.tenantId}
      and (${all}::boolean or r.owner_id = ${user.id} or s.started_by = ${user.id}
           or exists (select 1 from room_session_people p
                      where p.session_id = s.id and p.user_id = ${user.id}))
      and (s.history
           or exists (select 1 from room_chat_messages m
                      where m.session_id = s.id and m.deleted_at is null)
           or exists (select 1 from transcripts t where t.session_id = s.id)
           or exists (select 1 from meeting_reports m where m.session_id = s.id))
    order by s.started_at desc limit 200`;
}

async function visibleSession(sql: Sql, user: SessionUser, id: string): Promise<HistoryDetail> {
  const all = canManageAllRooms(user);
  const [row] = await sql<Omit<HistoryDetail, 'participants' | 'chat' | 'speech' | 'reports'>[]>`
    select s.id, s.room_name as "roomName", s.started_at as "startedAt", s.ended_at as "endedAt",
           s.ended_reason as "endedReason", s.history
    from room_sessions s join rooms r on r.id = s.room_id
    where s.id = ${id} and s.tenant_id = ${user.tenantId}
      and (${all}::boolean or r.owner_id = ${user.id} or s.started_by = ${user.id}
           or exists (select 1 from room_session_people p
                      where p.session_id = s.id and p.user_id = ${user.id}))`;
  if (!row) throw notFound('Reunião não encontrada');
  return { ...row, participants: [], chat: [], speech: [], reports: [] };
}

export async function historyDetail(sql: Sql, user: SessionUser, id: string): Promise<HistoryDetail> {
  const session = await visibleSession(sql, user, id);
  const [participants, chat, transcripts, reports] = await Promise.all([
    sql<HistoryPerson[]>`
      select identity, user_id as "userId", name, joined_at as "joinedAt"
      from room_session_people where session_id = ${id} order by joined_at`,
    sql<HistoryChatLine[]>`
      select id, name, body, kind, created_at as "at"
      from room_chat_messages
      where session_id = ${id} and deleted_at is null
      order by created_at`,
    sql<{ startedAt: Date; lines: TranscriptLine[] }[]>`
      select started_at as "startedAt", lines
      from transcripts where session_id = ${id} order by started_at`,
    sql<HistoryReport[]>`
      select m.id, m.status, m.minutes, m.participants, a.name as "agentName"
      from meeting_reports m left join agents a on a.id = m.agent_id
      where m.session_id = ${id} order by m.started_at`,
  ]);
  // The same signed-in person may have joined from more than one tab; the history shows people.
  const seen = new Set<string>();
  const people = participants.filter((person) => {
    const key = person.userId ?? person.identity;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const base = new Date(session.startedAt).getTime();
  const speech = transcripts
    .flatMap((t) =>
      (Array.isArray(t.lines) ? t.lines : []).map((line) => ({
        ...line,
        at: line.at + Math.max(0, (new Date(t.startedAt).getTime() - base) / 1000),
      })),
    )
    .sort((a, b) => a.at - b.at);
  return { ...session, participants: people, chat, speech, reports };
}

function clock(at: Date): string {
  return new Date(at).toLocaleTimeString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** Plain-text chat download. */
export async function historyChatText(sql: Sql, user: SessionUser, id: string): Promise<string> {
  const detail = await historyDetail(sql, user, id);
  if (detail.chat.length === 0) throw notFound('Chat não encontrado');
  const when = new Date(detail.startedAt).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  return [
    `Chat — ${detail.roomName} — ${when}`,
    '',
    ...detail.chat.map((m) => `[${clock(m.at)}] ${m.name}: ${m.body}`),
    '',
  ].join('\n');
}

/** Plain-text speech transcript download. */
export async function historySpeechText(sql: Sql, user: SessionUser, id: string): Promise<string> {
  const detail = await historyDetail(sql, user, id);
  if (detail.speech.length === 0) throw notFound('Transcrição não encontrada');
  return formatTranscript(detail.roomName, new Date(detail.startedAt), detail.speech);
}
