'use client';

import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { useLocale, useT } from '@/i18n/client';
import { ApiError, api } from '../api';
import { Icon } from '../ui/Icon';

interface Question {
  id: string;
  question: string;
  authorName: string;
  authorTier: string;
  status: 'pending' | 'answered' | 'hidden';
  answer: string | null;
  createdAt: string;
  answeredAt: string | null;
}

interface State {
  canModerate: boolean;
  pending: Question[];
  answered: Question[];
  mine: Question[];
}

const time = (value: string, locale: string) =>
  new Date(value).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });

/**
 * Audience questions: the audience can ask without writing in the main chat; the production
 * sees a queue and answers. The join token proves who asked (guests have no session).
 */
export function QuestionsView({ slug, token, canAsk }: { slug: string; token: string; canAsk: boolean }) {
  const t = useT();
  const locale = useLocale();
  const path = `/api/rooms/${encodeURIComponent(slug)}/questions`;
  const headers = { 'x-room-token': token };
  const [state, setState] = useState<State | null>(null);
  const [question, setQuestion] = useState('');
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  const load = useCallback(async () => {
    try {
      setState(await api<State>(path, { headers }));
      setError('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('room.questions.loadFailed'));
    }
  }, [path, token]); // eslint-disable-line react-hooks/exhaustive-deps -- headers only depends on token

  useEffect(() => {
    void load();
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, [load]);

  async function ask(e: FormEvent) {
    e.preventDefault();
    const text = question.trim();
    if (!text) return;
    setBusy('ask');
    setError('');
    try {
      await api(path, { method: 'POST', body: { question: text }, headers });
      setQuestion('');
      setSent(true);
      await load();
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 429
          ? t('room.questions.rate')
          : err instanceof ApiError
            ? err.message
            : t('room.questions.sendFailed'),
      );
    } finally {
      setBusy(null);
    }
  }

  async function answer(id: string, status: 'answered' | 'hidden') {
    setBusy(id);
    setError('');
    try {
      await api(path, {
        method: 'PATCH',
        body: {
          id,
          status,
          ...(status === 'answered' && answers[id]?.trim() ? { answer: answers[id].trim() } : {}),
        },
        headers,
      });
      setAnswers((current) => {
        const next = { ...current };
        delete next[id];
        return next;
      });
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('room.questions.answerFailed'));
    } finally {
      setBusy(null);
    }
  }

  const publicAnswered = state
    ? state.answered.filter((q) => !state.mine.some((mine) => mine.id === q.id))
    : [];

  return (
    <div className="meet-panel-body questions-panel">
      <p className="muted small-print">{t('room.questions.intro')}</p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      {canAsk && (
        <form className="qa-form" onSubmit={ask}>
          <label htmlFor="qa-question">{t('room.questions.label')}</label>
          <textarea
            id="qa-question"
            rows={2}
            maxLength={500}
            value={question}
            onChange={(e) => {
              setQuestion(e.target.value);
              setSent(false);
            }}
            placeholder={t('room.questions.placeholder')}
            disabled={busy === 'ask'}
          />
          <button className="btn small" disabled={busy === 'ask' || !question.trim()}>
            <Icon name="send" size={18} />
            {t('room.questions.send')}
          </button>
          {sent && (
            <p className="muted" role="status">
              {t('room.questions.sent')}
            </p>
          )}
        </form>
      )}

      {!canAsk && <p className="wizard-note">{t('room.questions.notAllowed')}</p>}

      {state?.canModerate && (
        <section className="qa-section">
          <h4>{t('room.questions.queue', { count: state.pending.length })}</h4>
          {state.pending.length === 0 && <p className="muted">{t('room.questions.emptyQueue')}</p>}
          {state.pending.map((q) => (
            <article key={q.id} className="qa-item">
              <header className="qa-meta">
                <strong>{t('room.questions.from', { name: q.authorName })}</strong>
                <span>{time(q.createdAt, locale)}</span>
              </header>
              <p className="qa-text">{q.question}</p>
              <textarea
                rows={2}
                maxLength={1000}
                value={answers[q.id] ?? ''}
                onChange={(e) => setAnswers((current) => ({ ...current, [q.id]: e.target.value }))}
                placeholder={t('room.questions.answerPlaceholder')}
                aria-label={t('room.questions.answerLabel', { name: q.authorName })}
              />
              <div className="qa-actions">
                <button
                  className="btn small"
                  disabled={busy === q.id || !answers[q.id]?.trim()}
                  onClick={() => void answer(q.id, 'answered')}
                >
                  {t('room.questions.answer')}
                </button>
                <button
                  className="btn text small"
                  disabled={busy === q.id}
                  onClick={() => void answer(q.id, 'hidden')}
                >
                  {t('room.questions.hide')}
                </button>
              </div>
            </article>
          ))}
        </section>
      )}

      {!state?.canModerate && state && state.mine.length > 0 && (
        <section className="qa-section">
          <h4>{t('room.questions.mine')}</h4>
          {state.mine.map((q) => (
            <article key={q.id} className="qa-item">
              <header className="qa-meta">
                <span className={`qa-status qa-${q.status}`}>{t(`room.questions.status.${q.status}`)}</span>
                <span>{time(q.createdAt, locale)}</span>
              </header>
              <p className="qa-text">{q.question}</p>
              {q.answer && <p className="qa-answer">{q.answer}</p>}
            </article>
          ))}
        </section>
      )}

      {publicAnswered.length > 0 && (
        <section className="qa-section">
          <h4>{t('room.questions.answered')}</h4>
          {publicAnswered.map((q) => (
            <article key={q.id} className="qa-item">
              <header className="qa-meta">
                <strong>{t('room.questions.from', { name: q.authorName })}</strong>
                <span>{time(q.answeredAt ?? q.createdAt, locale)}</span>
              </header>
              <p className="qa-text">{q.question}</p>
              {q.answer && <p className="qa-answer">{q.answer}</p>}
            </article>
          ))}
        </section>
      )}
    </div>
  );
}
