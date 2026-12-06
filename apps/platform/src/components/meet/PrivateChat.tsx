'use client';

import { formatChatMessageLinks } from '@livekit/components-react';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { useT } from '@/i18n/client';
import { Icon } from '../ui/Icon';

export interface PrivateMessage {
  id: string;
  from: string;
  text: string;
  at: number;
  mine: boolean;
}

/**
 * A conversation only the two people see. Messages are sent straight to the other participant
 * over the meeting's encrypted connection and are never stored by the platform.
 */
export function PrivateChat({
  name,
  messages,
  onSend,
  onClose,
}: {
  name: string;
  messages: PrivateMessage[];
  onSend: (text: string) => Promise<void>;
  onClose: () => void;
}) {
  const t = useT();
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [messages]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const message = text.trim();
    if (!message || sending) return;
    setSending(true);
    try {
      await onSend(message);
      setText('');
    } finally {
      setSending(false);
    }
  }

  return (
    <aside className="dm-panel" aria-label={t('room.privateChat.title', { name })}>
      <header className="dm-head">
        <div>
          <strong>{name}</strong>
          <small>{t('room.privateChat.note')}</small>
        </div>
        <button className="icon-btn" aria-label={t('common.close')} onClick={onClose}>
          <Icon name="close" size={22} />
        </button>
      </header>
      <div className="dm-list" ref={list} role="log" aria-label={t('room.privateChat.log')}>
        {messages.length === 0 && <p className="muted">{t('room.privateChat.empty')}</p>}
        {messages.map((m) => (
          <div key={m.id} className={m.mine ? 'dm-msg mine' : 'dm-msg'}>
            <div className="dm-bubble">{formatChatMessageLinks(m.text)}</div>
          </div>
        ))}
      </div>
      <form className="dm-form" onSubmit={submit}>
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t('room.privateChat.placeholder')}
          aria-label={t('room.privateChat.placeholder')}
          maxLength={2000}
          disabled={sending}
        />
        <button
          className="icon-btn"
          aria-label={t('room.privateChat.send')}
          disabled={sending || !text.trim()}
        >
          <Icon name="send" size={20} />
        </button>
      </form>
    </aside>
  );
}
