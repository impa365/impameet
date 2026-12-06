'use client';

import { formatChatMessageLinks, useChat } from '@livekit/components-react';
import { type ChangeEvent, type FormEvent, useEffect, useRef, useState } from 'react';
import { serverMessage, useLocale, useT } from '@/i18n/client';
import { parseChatImageMessage } from '@/lib/chat';
import { Icon } from '../ui/Icon';
import { displayName } from './MeetTile';

const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

const time = (at: number, locale: string) =>
  new Date(at).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });

/**
 * The in-call chat. It stays mounted while the panel is closed, because the chat only keeps
 * the messages that arrived while it was listening.
 */
export function ChatView({
  slug,
  token,
  visible,
  onCount,
  onIncoming,
  canSend,
  canImages,
  readOnlyNote,
}: {
  slug: string;
  /** This participant's meeting token: the upload endpoint identifies them with it. */
  token: string;
  visible: boolean;
  onCount: (count: number) => void;
  onIncoming: (from: string, text: string) => void;
  /** False for the audience (and when the room turns chat off): they read, but cannot write. */
  canSend: boolean;
  /** The room allows image attachments and this person may send them. */
  canImages: boolean;
  /** Why the input is hidden; defaults to the audience note. */
  readOnlyNote?: string;
}) {
  const t = useT();
  const locale = useLocale();
  const { chatMessages, send, isSending } = useChat();
  const [text, setText] = useState('');
  const [imageError, setImageError] = useState('');
  const [uploading, setUploading] = useState(false);
  const [preview, setPreview] = useState<{ url: string; alt: string } | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const seen = useRef(0);
  const tRef = useRef(t);
  tRef.current = t;

  useEffect(() => {
    onCount(chatMessages.length);
    const tr = tRef.current;
    for (const m of chatMessages.slice(seen.current)) {
      if (!m.from?.isLocal) {
        const who = m.from ? displayName(m.from, tr('room.aiAssistant')) : tr('room.participant');
        onIncoming(who, parseChatImageMessage(m.message) ? tr('room.chat.imageAnnounce') : m.message);
      }
    }
    seen.current = chatMessages.length;
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [chatMessages, onCount, onIncoming]);

  useEffect(() => {
    if (!visible) setPreview(null);
    else list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [visible]);

  useEffect(() => {
    if (!preview) return;
    const close = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPreview(null);
    };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [preview]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const message = text.trim();
    if (!message) return;
    await send(message).catch(() => undefined);
    setText('');
  }

  async function attach(e: ChangeEvent<HTMLInputElement>) {
    const picked = e.target.files?.[0];
    e.target.value = '';
    if (!picked) return;
    setImageError('');
    if (!IMAGE_TYPES.includes(picked.type)) {
      setImageError(t('room.chat.imageType'));
      return;
    }
    if (picked.size > MAX_IMAGE_BYTES) {
      setImageError(t('room.chat.imageTooLarge'));
      return;
    }
    setUploading(true);
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(slug)}/chat-images`, {
        method: 'POST',
        headers: { 'content-type': picked.type, 'x-room-token': token },
        body: picked,
        credentials: 'same-origin',
      });
      const body = (await res.json().catch(() => ({}))) as {
        id?: string;
        url?: string;
        error?: { message?: string };
      };
      if (!res.ok || !body.id || !body.url)
        throw new Error(serverMessage(body.error?.message ?? '') || t('room.chat.imageUploadFailed'));
      await send(JSON.stringify({ impa: 'image', id: body.id, url: body.url }));
    } catch (err) {
      setImageError(err instanceof Error ? err.message : t('room.chat.imageUploadFailed'));
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="chat" hidden={!visible}>
      <p className="chat-note">{t('room.chat.note')}</p>
      <div className="chat-list" ref={list} role="log" aria-label={t('room.chat.log')}>
        {chatMessages.map((m, i) => {
          const prev = chatMessages[i - 1];
          const grouped =
            prev && prev.from?.identity === m.from?.identity && m.timestamp - prev.timestamp < 60_000;
          const who = m.from?.isLocal
            ? t('room.you')
            : m.from
              ? displayName(m.from, t('room.aiAssistant'))
              : t('room.participant');
          const image = parseChatImageMessage(m.message);
          return (
            <div key={m.id ?? i} className={grouped ? 'chat-msg grouped' : 'chat-msg'}>
              {!grouped && (
                <div className="chat-meta">
                  <strong>{who}</strong> <span>{time(m.timestamp, locale)}</span>
                </div>
              )}
              {image ? (
                <button
                  type="button"
                  className="chat-image"
                  aria-label={t('room.chat.openImage', { name: who })}
                  onClick={() => setPreview({ url: image.url, alt: t('room.chat.imageAlt', { name: who }) })}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- served by this app under a signed link */}
                  <img src={image.url} alt={t('room.chat.imageAlt', { name: who })} loading="lazy" />
                </button>
              ) : (
                <div className="chat-text">{formatChatMessageLinks(m.message)}</div>
              )}
            </div>
          );
        })}
      </div>
      {imageError && (
        <p className="chat-image-error" role="alert">
          {imageError}
        </p>
      )}
      {canSend ? (
        <form className="chat-form" onSubmit={submit}>
          {canImages && (
            <>
              <input
                ref={file}
                type="file"
                accept={IMAGE_TYPES.join(',')}
                hidden
                onChange={(e) => void attach(e)}
              />
              <button
                type="button"
                className="icon-btn"
                aria-label={t('room.chat.attachImage')}
                aria-busy={uploading}
                data-tip={t('room.chat.attachImage')}
                disabled={uploading || isSending}
                onClick={() => file.current?.click()}
              >
                <Icon name={uploading ? 'sync' : 'upload_file'} size={22} />
              </button>
            </>
          )}
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={t('room.chat.placeholder')}
            aria-label={t('room.chat.inputLabel')}
            maxLength={2000}
            disabled={isSending}
          />
          <button
            className="icon-btn"
            aria-label={t('room.chat.send')}
            disabled={isSending || uploading || !text.trim()}
          >
            <Icon name="send" size={22} />
          </button>
        </form>
      ) : (
        <p className="chat-read-only" role="note">
          {readOnlyNote ?? t('room.chat.readOnly')}
        </p>
      )}
      {preview && (
        <div
          className="chat-preview"
          role="dialog"
          aria-modal="true"
          aria-label={t('room.chat.imagePreview')}
          onClick={() => setPreview(null)}
        >
          <button
            type="button"
            className="chat-preview-close"
            aria-label={t('room.chat.closeImage')}
            onClick={() => setPreview(null)}
          >
            <Icon name="close" size={26} />
          </button>
          {/* eslint-disable-next-line @next/next/no-img-element -- the same signed link, enlarged */}
          <img src={preview.url} alt={preview.alt} onClick={(e) => e.stopPropagation()} />
        </div>
      )}
    </div>
  );
}
