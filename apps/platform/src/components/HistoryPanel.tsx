'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useLocale, useT } from '@/i18n/client';
import { api } from './api';
import { messageOf, useLoad } from './admin/useLoad';
import { EmptyState, Loading } from './ui/EmptyState';

interface Summary {
  id: string;
  roomName: string;
  startedAt: string;
  endedAt: string | null;
  endedReason: 'empty' | 'closed' | null;
  people: number;
  chatCount: number;
  speechCount: number;
  reportCount: number;
}

interface Person {
  name: string;
  talkSeconds: number;
  turns: number;
}

interface Report {
  id: string;
  status: 'pending' | 'ready' | 'failed';
  agentName: string | null;
  participants: Person[];
  minutes: {
    summary: string;
    decisions: string[];
    tasks: { task: string; owner: string; due: string }[];
    topics: string[];
    nextSteps: string;
  } | null;
}

interface Detail {
  id: string;
  roomName: string;
  startedAt: string;
  endedAt: string | null;
  endedReason: 'empty' | 'closed' | null;
  history: boolean;
  participants: { identity: string; name: string; joinedAt: string }[];
  chat: { id: string; name: string; body: string; kind: 'text' | 'image'; at: string }[];
  speech: { at: number; name: string; text: string }[];
  reports: Report[];
}

type Tab = 'report' | 'chat' | 'speech';

const minutes = (from: string, to: string | null) =>
  Math.max(1, Math.round(((to ? new Date(to).getTime() : Date.now()) - new Date(from).getTime()) / 60000));

const clock = (seconds: number) =>
  [Math.floor(seconds / 3600), Math.floor((seconds % 3600) / 60), Math.floor(seconds % 60)]
    .filter((n, i) => i > 0 || n > 0)
    .map((n) => String(n).padStart(2, '0'))
    .join(':');

const time = (at: string) =>
  new Date(at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

/** Meetings saved over time, with their minutes, chat and speech in one place. */
export function HistoryPanel() {
  const t = useT();
  const locale = useLocale();
  const { data, error, setError } = useLoad<{ sessions: Summary[] }>('/api/history', 30000);
  const [open, setOpen] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('report');
  const [details, setDetails] = useState<Record<string, Detail>>({});
  const [loading, setLoading] = useState(false);

  if (!data) return error ? <div className="error">{error}</div> : <Loading />;
  if (data.sessions.length === 0) {
    return (
      <EmptyState
        icon="history"
        title={t('dashboard.history.emptyTitle')}
        action={
          <Link className="btn tonal" href="/dashboard">
            {t('dashboard.goToRooms')}
          </Link>
        }
      >
        {t('dashboard.history.emptyBody')}
      </EmptyState>
    );
  }

  function firstTab(session: Summary): Tab {
    if (session.reportCount > 0) return 'report';
    if (session.chatCount > 0) return 'chat';
    return 'speech';
  }

  async function show(session: Summary) {
    if (open === session.id) {
      setOpen(null);
      return;
    }
    setOpen(session.id);
    setTab(firstTab(session));
    setError('');
    if (details[session.id]) return;
    setLoading(true);
    try {
      const res = await api<{ session: Detail }>(`/api/history/${encodeURIComponent(session.id)}`);
      setDetails((current) => ({ ...current, [session.id]: res.session }));
    } catch (err) {
      setError(messageOf(err, t('dashboard.history.loadFailed')));
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="card">
      <h2 className="card-title">{t('dashboard.history.title')}</h2>
      <p className="muted small-print">{t('dashboard.history.intro')}</p>
      <div className="error" role="alert">
        {error}
      </div>
      <ul className="history-list">
        {data.sessions.map((session) => {
          const detail = details[session.id];
          return (
            <li key={session.id} className="history-session">
              <div className="history-head">
                <div>
                  <strong>{session.roomName}</strong>{' '}
                  {!session.endedAt && <span className="badge">{t('dashboard.history.open')}</span>}
                  {session.endedReason === 'closed' && (
                    <span className="badge">{t('dashboard.history.endedClosed')}</span>
                  )}
                  {session.endedReason === 'empty' && (
                    <span className="badge">{t('dashboard.history.endedEmpty')}</span>
                  )}
                  <div className="muted">
                    {new Date(session.startedAt).toLocaleString(locale)} ·{' '}
                    {t('dashboard.history.minutes', {
                      count: minutes(session.startedAt, session.endedAt),
                    })}{' '}
                    · {t('dashboard.history.people', { count: session.people })}
                  </div>
                </div>
                <button
                  className="btn secondary small"
                  aria-expanded={open === session.id}
                  onClick={() => void show(session)}
                >
                  {open === session.id ? t('dashboard.history.hide') : t('dashboard.history.show')}
                </button>
              </div>
              {open === session.id && (
                <div className="history-body">
                  {loading && !detail ? (
                    <Loading />
                  ) : detail ? (
                    <>
                      <div className="history-tabs" role="tablist" aria-label={t('dashboard.history.tabs')}>
                        {(
                          [
                            ['report', t('dashboard.history.report'), session.reportCount],
                            ['chat', t('dashboard.history.chat'), session.chatCount],
                            ['speech', t('dashboard.history.speech'), session.speechCount],
                          ] as const
                        ).map(([kind, label, count]) => (
                          <button
                            key={kind}
                            type="button"
                            role="tab"
                            aria-selected={tab === kind}
                            className={tab === kind ? 'history-tab active' : 'history-tab'}
                            onClick={() => setTab(kind)}
                          >
                            {label} ({count})
                          </button>
                        ))}
                      </div>
                      {tab === 'report' && <ReportSection report={detail.reports[0]} session={detail} />}
                      {tab === 'chat' && <ChatSection detail={detail} />}
                      {tab === 'speech' && <SpeechSection detail={detail} />}
                    </>
                  ) : null}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function ReportSection({ report, session }: { report: Report | undefined; session: Detail }) {
  const t = useT();
  const locale = useLocale();
  const when = new Date(session.startedAt).toLocaleString(locale);
  const length = minutes(session.startedAt, session.endedAt);
  return (
    <div className="history-report">
      <p className="muted">
        {when} · {t('dashboard.history.minutes', { count: length })}
      </p>
      <h4>{t('dashboard.history.participants')}</h4>
      {session.participants.length === 0 ? (
        <p className="muted">{t('dashboard.history.noParticipants')}</p>
      ) : (
        <ul>
          {session.participants.map((person) => (
            <li key={person.identity}>{person.name}</li>
          ))}
        </ul>
      )}
      {!report ? (
        <p className="muted">{t('dashboard.history.noReport')}</p>
      ) : (
        <>
          {report.status === 'pending' && <p className="badge">{t('dashboard.history.reportPending')}</p>}
          {report.status === 'failed' && <p className="badge warn">{t('dashboard.history.reportFailed')}</p>}
          {report.minutes?.summary && <p>{report.minutes.summary}</p>}
          {!!report.minutes?.topics.length && (
            <>
              <h4>{t('dashboard.reports.topics')}</h4>
              <ul>
                {report.minutes.topics.map((topic) => (
                  <li key={topic}>{topic}</li>
                ))}
              </ul>
            </>
          )}
          {!!report.minutes?.decisions.length && (
            <>
              <h4>{t('dashboard.reports.decisions')}</h4>
              <ul>
                {report.minutes.decisions.map((decision) => (
                  <li key={decision}>{decision}</li>
                ))}
              </ul>
            </>
          )}
          {!!report.minutes?.tasks.length && (
            <>
              <h4>{t('dashboard.reports.tasks')}</h4>
              <ul>
                {report.minutes.tasks.map((task) => (
                  <li key={task.task}>
                    {task.task}
                    {task.owner && <strong> · {task.owner}</strong>}
                    {task.due && <span className="muted"> · {task.due}</span>}
                  </li>
                ))}
              </ul>
            </>
          )}
          {report.minutes?.nextSteps && (
            <>
              <h4>{t('dashboard.reports.nextSteps')}</h4>
              <p>{report.minutes.nextSteps}</p>
            </>
          )}
          {report.minutes && (
            <a className="btn small" href={`/api/history/${session.id}?format=report`} download>
              {t('dashboard.history.downloadReport')}
            </a>
          )}
        </>
      )}
    </div>
  );
}

function ChatSection({ detail }: { detail: Detail }) {
  const t = useT();
  if (detail.chat.length === 0) return <p className="muted">{t('dashboard.history.noChat')}</p>;
  return (
    <>
      <div className="history-lines">
        {detail.chat.map((message) => (
          <div key={message.id} className="history-line">
            <time dateTime={message.at}>{time(message.at)}</time>
            <strong>{message.name}</strong>
            <span>{message.kind === 'image' ? t('dashboard.history.image') : message.body}</span>
          </div>
        ))}
      </div>
      <a className="btn small" href={`/api/history/${detail.id}?format=chat`} download>
        {t('dashboard.history.downloadChat')}
      </a>
    </>
  );
}

function SpeechSection({ detail }: { detail: Detail }) {
  const t = useT();
  if (detail.speech.length === 0) return <p className="muted">{t('dashboard.history.noSpeech')}</p>;
  return (
    <>
      <div className="history-lines">
        {detail.speech.map((line, index) => (
          <div key={`${line.at}-${index}`} className="history-line">
            <time>{clock(line.at)}</time>
            <strong>{line.name}</strong>
            <span>{line.text}</span>
          </div>
        ))}
      </div>
      <a className="btn small" href={`/api/history/${detail.id}?format=speech`} download>
        {t('dashboard.history.downloadSpeech')}
      </a>
    </>
  );
}
