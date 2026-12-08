'use client';

import { useCallback, useEffect, useState } from 'react';
import { useT } from '@/i18n/client';
import {
  CHAT_POLICIES,
  PUBLISH_POLICIES,
  QA_POLICIES,
  type ChatPolicy,
  type PublishPolicy,
  type QaPolicy,
} from '@/lib/audience';
import { CHAT_LABEL, PUBLISH_LABEL, QA_LABEL, audienceHintKeys } from '@/lib/audience-labels';
import { ApiError, api } from '../api';

type CollabPolicy = 'everyone' | 'moderators';

interface Controls {
  boardPolicy: CollabPolicy;
  pollsPolicy: CollabPolicy;
  chatPolicy: ChatPolicy;
  publishPolicy: PublishPolicy;
  qaPolicy: QaPolicy;
  locked: boolean;
  thinkingSound: boolean;
  agentActions: boolean;
  autoTranscript: boolean;
  autoHistory: boolean;
  requiredHistory: boolean;
  allowAudio: boolean;
  allowVideo: boolean;
  allowScreen: boolean;
  chatImages: boolean;
}

/**
 * The meeting's controls for a moderator promoted during it (signed in or a guest): who may
 * draw and create polls, and what the AI does. Access, invites and the room's agents stay with
 * the organizer.
 */
export function MeetingControls(props: {
  slug: string;
  token: string;
  /** Studio mode keeps only the lock and the chat policy. */
  studio?: boolean;
  onChanged: (change: Partial<Controls>) => void;
}) {
  const t = useT();
  const path = `/api/rooms/${encodeURIComponent(props.slug)}/controls`;
  const headers = { 'x-room-token': props.token };
  const [controls, setControls] = useState<Controls | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await api<{ canControl: boolean } & Partial<Controls>>(path, {
        headers: { 'x-room-token': props.token },
      });
      setControls(res.canControl ? (res as Controls) : null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('room.controls.loadFailed'));
    }
  }, [path, props.token, t]);

  useEffect(() => {
    void load();
  }, [load]);

  async function change(patch: Partial<Controls>, done: string) {
    setBusy(true);
    setError('');
    try {
      const next = await api<Controls>(path, { body: patch, headers });
      setControls(next);
      props.onChanged(patch);
      setStatus(done);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('room.controls.saveFailed'));
    } finally {
      setBusy(false);
    }
  }

  if (!controls)
    return error ? <p className="error">{error}</p> : <p className="muted">{t('common.loading')}</p>;

  return (
    <div className="room-settings">
      <p className="muted small-print">{t('room.controls.intro')}</p>
      <fieldset className="group" disabled={busy}>
        <legend>{t('dashboard.roomSettings.accessLegend')}</legend>
        <label className="switch">
          <input
            type="checkbox"
            checked={controls.locked}
            onChange={(e) =>
              void change(
                { locked: e.target.checked },
                t(e.target.checked ? 'dashboard.roomSettings.lockOn' : 'dashboard.roomSettings.lockOff'),
              )
            }
          />
          <span>
            {t('dashboard.roomSettings.lockRoom')}
            <small>{t('dashboard.roomSettings.lockRoomHint')}</small>
          </span>
        </label>
      </fieldset>
      {!props.studio && (
        <fieldset className="group" disabled={busy}>
          <legend>{t('dashboard.roomSettings.permissions')}</legend>
          <label className="field-row">
            <span>{t('dashboard.roomSettings.whiteboard')}</span>
            <select
              value={controls.boardPolicy}
              onChange={(e) =>
                void change(
                  { boardPolicy: e.target.value as CollabPolicy },
                  t('dashboard.roomSettings.boardUpdated'),
                )
              }
            >
              <option value="everyone">{t('dashboard.roomSettings.boardEveryone')}</option>
              <option value="moderators">{t('dashboard.roomSettings.boardModerators')}</option>
            </select>
          </label>
          <label className="field-row">
            <span>{t('dashboard.roomSettings.polls')}</span>
            <select
              value={controls.pollsPolicy}
              onChange={(e) =>
                void change(
                  { pollsPolicy: e.target.value as CollabPolicy },
                  t('dashboard.roomSettings.pollsUpdated'),
                )
              }
            >
              <option value="everyone">{t('dashboard.roomSettings.pollsEveryone')}</option>
              <option value="moderators">{t('dashboard.roomSettings.pollsModerators')}</option>
            </select>
          </label>
        </fieldset>
      )}
      <fieldset className="group" disabled={busy}>
        <legend>
          {props.studio ? t('dashboard.roomSettings.chatLegend') : t('dashboard.roomSettings.audienceLegend')}
        </legend>
        <label className="field-row">
          <span>{t('dashboard.roomSettings.chatPolicy')}</span>
          <select
            value={controls.chatPolicy}
            onChange={(e) =>
              void change(
                { chatPolicy: e.target.value as ChatPolicy },
                t('dashboard.roomSettings.chatUpdated'),
              )
            }
          >
            {CHAT_POLICIES.map((policy) => (
              <option key={policy} value={policy}>
                {t(CHAT_LABEL[policy])}
              </option>
            ))}
          </select>
        </label>
        {!props.studio && (
          <>
            <label className="field-row">
              <span>{t('dashboard.roomSettings.publishPolicy')}</span>
              <select
                value={controls.publishPolicy}
                onChange={(e) =>
                  void change(
                    { publishPolicy: e.target.value as PublishPolicy },
                    t('dashboard.roomSettings.publishUpdated'),
                  )
                }
              >
                {PUBLISH_POLICIES.map((policy) => (
                  <option key={policy} value={policy}>
                    {t(PUBLISH_LABEL[policy])}
                  </option>
                ))}
              </select>
            </label>
            <label className="field-row">
              <span>{t('dashboard.roomSettings.qaPolicy')}</span>
              <select
                value={controls.qaPolicy}
                onChange={(e) =>
                  void change({ qaPolicy: e.target.value as QaPolicy }, t('dashboard.roomSettings.qaUpdated'))
                }
              >
                {QA_POLICIES.map((policy) => (
                  <option key={policy} value={policy}>
                    {t(QA_LABEL[policy])}
                  </option>
                ))}
              </select>
            </label>
            <p className="muted small-print">
              {t(audienceHintKeys(controls.chatPolicy, controls.publishPolicy)[0])}{' '}
              {t(audienceHintKeys(controls.chatPolicy, controls.publishPolicy)[1])}
            </p>
          </>
        )}
      </fieldset>
      {!props.studio && (
        <fieldset className="group" disabled={busy}>
          <legend>{t('dashboard.roomSettings.mediaLegend')}</legend>
          <p className="muted small-print">{t('dashboard.roomSettings.mediaHint')}</p>
          <label className="switch">
            <input
              type="checkbox"
              checked={controls.allowAudio}
              onChange={(e) =>
                void change({ allowAudio: e.target.checked }, t('dashboard.roomSettings.mediaUpdated'))
              }
            />
            <span>{t('dashboard.roomSettings.allowAudio')}</span>
          </label>
          <label className="switch">
            <input
              type="checkbox"
              checked={controls.allowVideo}
              onChange={(e) =>
                void change({ allowVideo: e.target.checked }, t('dashboard.roomSettings.mediaUpdated'))
              }
            />
            <span>{t('dashboard.roomSettings.allowVideo')}</span>
          </label>
          <label className="switch">
            <input
              type="checkbox"
              checked={controls.allowScreen}
              onChange={(e) =>
                void change({ allowScreen: e.target.checked }, t('dashboard.roomSettings.mediaUpdated'))
              }
            />
            <span>{t('dashboard.roomSettings.allowScreen')}</span>
          </label>
          <label className="switch">
            <input
              type="checkbox"
              checked={controls.chatImages}
              onChange={(e) =>
                void change({ chatImages: e.target.checked }, t('dashboard.roomSettings.mediaUpdated'))
              }
            />
            <span>{t('dashboard.roomSettings.chatImages')}</span>
          </label>
        </fieldset>
      )}
      {!props.studio && (
        <fieldset className="group" disabled={busy}>
          <legend>{t('dashboard.roomSettings.agentsLegend')}</legend>
          <label className="switch">
            <input
              type="checkbox"
              checked={controls.agentActions}
              onChange={(e) =>
                void change(
                  { agentActions: e.target.checked },
                  t(
                    e.target.checked
                      ? 'dashboard.roomSettings.agentActionsOn'
                      : 'dashboard.roomSettings.agentActionsOff',
                  ),
                )
              }
            />
            <span>
              {t('dashboard.roomSettings.agentActions')}
              <small>{t('dashboard.roomSettings.agentActionsHint')}</small>
            </span>
          </label>
          <label className="switch">
            <input
              type="checkbox"
              checked={controls.thinkingSound}
              onChange={(e) =>
                void change(
                  { thinkingSound: e.target.checked },
                  t(
                    e.target.checked
                      ? 'dashboard.roomSettings.thinkingOn'
                      : 'dashboard.roomSettings.thinkingOff',
                  ),
                )
              }
            />
            <span>
              {t('dashboard.roomSettings.thinkingSound')}
              <small>{t('dashboard.roomSettings.thinkingHint')}</small>
            </span>
          </label>
          <label className="switch">
            <input
              type="checkbox"
              checked={controls.autoTranscript}
              onChange={(e) =>
                void change(
                  { autoTranscript: e.target.checked },
                  t(
                    e.target.checked
                      ? 'dashboard.roomSettings.autoTranscriptOn'
                      : 'dashboard.roomSettings.autoTranscriptOff',
                  ),
                )
              }
            />
            <span>
              {t('dashboard.roomSettings.autoTranscript')}
              <small>{t('dashboard.roomSettings.autoTranscriptHint')}</small>
            </span>
          </label>
          <label className="switch">
            <input
              type="checkbox"
              checked={controls.requiredHistory || controls.autoHistory}
              disabled={controls.requiredHistory}
              onChange={(e) =>
                void change(
                  { autoHistory: e.target.checked },
                  t(
                    e.target.checked
                      ? 'dashboard.roomSettings.autoHistoryOn'
                      : 'dashboard.roomSettings.autoHistoryOff',
                  ),
                )
              }
            />
            <span>
              {t('dashboard.roomSettings.autoHistory')}
              <small>
                {controls.requiredHistory
                  ? t('dashboard.roomSettings.autoHistoryRequired')
                  : t('dashboard.roomSettings.autoHistoryHint')}
              </small>
            </span>
          </label>
        </fieldset>
      )}
      {props.studio && <p className="muted small-print">{t('dashboard.roomSettings.studioSettingsNote')}</p>}
      <div className="error" role="alert">
        {error}
      </div>
      <div className="muted" role="status" aria-live="polite">
        {status}
      </div>
    </div>
  );
}
