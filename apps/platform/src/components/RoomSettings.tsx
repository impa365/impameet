'use client';

import { type FormEvent, useCallback, useEffect, useId, useState } from 'react';
import { useT } from '@/i18n/client';
import type { MessageKey } from '@/i18n/keys';
import {
  CHAT_POLICIES,
  PUBLISH_POLICIES,
  QA_POLICIES,
  type ChatPolicy,
  type PublishPolicy,
  type QaPolicy,
} from '@/lib/audience';
import { CHAT_LABEL, PUBLISH_LABEL, QA_LABEL, audienceHintKeys } from '@/lib/audience-labels';
import {
  TRANSLATION_ENGINES,
  TRANSLATION_LANGUAGE_LABEL,
  TRANSLATION_LANGUAGES,
  type EngineAvailability,
  type TranslationEngine,
  type TranslationLanguage,
  type TranslationMode,
  engineAvailable,
} from '@/lib/translation';
import { ApiError, api } from './api';

export type RoomAccess = 'open' | 'trusted' | 'restricted';
export type CollabPolicy = 'everyone' | 'moderators';

export const ACCESS_LABEL: Record<RoomAccess, MessageKey> = {
  open: 'dashboard.roomSettings.access.open',
  trusted: 'dashboard.roomSettings.access.trusted',
  restricted: 'dashboard.roomSettings.access.restricted',
};

const ACCESS_HELP: Record<RoomAccess, MessageKey> = {
  open: 'dashboard.roomSettings.accessHelp.open',
  trusted: 'dashboard.roomSettings.accessHelp.trusted',
  restricted: 'dashboard.roomSettings.accessHelp.restricted',
};

const ACCESS_CHANGED: Record<RoomAccess, MessageKey> = {
  open: 'dashboard.roomSettings.accessChanged.open',
  trusted: 'dashboard.roomSettings.accessChanged.trusted',
  restricted: 'dashboard.roomSettings.accessChanged.restricted',
};

export interface AgentChoice {
  id: string;
  name: string;
  description: string;
  isDefault: boolean;
  /** Has every provider, model and voice chosen; others cannot be put in a room. */
  ready: boolean;
}

export const MAX_ROOM_AGENTS = 4;

interface Settings {
  canManage: boolean;
  access: RoomAccess;
  locked: boolean;
  allowGuests: boolean;
  boardPolicy: CollabPolicy;
  pollsPolicy: CollabPolicy;
  chatPolicy: ChatPolicy;
  publishPolicy: PublishPolicy;
  qaPolicy: QaPolicy;
  thinkingSound: boolean;
  agentActions: boolean;
  autoTranscript: boolean;
  autoHistory: boolean;
  requiredHistory: boolean;
  allowAudio: boolean;
  allowVideo: boolean;
  allowScreen: boolean;
  chatImages: boolean;
  translationMode: TranslationMode;
  translationEngine: TranslationEngine;
  translationLanguages: TranslationLanguage[];
  translationEngines: EngineAvailability;
  studio: boolean;
  invites: string[];
  agentsAllowed: boolean;
  agentIds: string[];
  agents: AgentChoice[];
}

/** The organizer's settings that are fetched only when someone opens them (no cost otherwise). */
export function useRoomSettings(slug: string, enabled: boolean) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const reload = useCallback(async () => {
    const s = await api<Settings | { canManage: false }>(
      `/api/rooms/${encodeURIComponent(slug)}/access`,
    ).catch(() => null);
    setSettings(s && s.canManage ? (s as Settings) : null);
    return s?.canManage ?? false;
  }, [slug]);
  useEffect(() => {
    if (enabled) void reload();
  }, [enabled, reload]);
  return { settings, setSettings, reload };
}

/**
 * Who enters without asking (Google Meet's open / trusted / restricted), the invite list,
 * whiteboard and polls permissions and, inside a call, the room's AI agent.
 */
export function RoomSettingsEditor(props: {
  slug: string;
  showAgent?: boolean;
  /** Studio rooms only get access, invites, lock and chat — not meeting-only controls. */
  studio?: boolean;
  onChanged?: (patch: Partial<Settings>, live?: { removed: number; dispatched: number } | null) => void;
}) {
  const { slug } = props;
  const t = useT();
  const { settings, setSettings } = useRoomSettings(slug, true);
  const [invites, setInvites] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const id = useId();

  useEffect(() => {
    if (settings) setInvites(settings.invites.join('\n'));
  }, [settings?.invites]); // eslint-disable-line react-hooks/exhaustive-deps -- only when the saved list changes

  async function patch(change: Partial<Settings>, done: string) {
    setBusy(true);
    setError('');
    try {
      const res = await api<{ live: { removed: number; dispatched: number } | null }>(
        `/api/rooms/${encodeURIComponent(slug)}`,
        { method: 'PATCH', body: change },
      );
      setSettings((s) => (s ? { ...s, ...change } : s));
      setStatus(done);
      props.onChanged?.(change, res.live);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('dashboard.roomSettings.saveFailed'));
    } finally {
      setBusy(false);
    }
  }

  async function saveInvites(e: FormEvent) {
    e.preventDefault();
    const emails = invites
      .split(/[\s,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    setBusy(true);
    setError('');
    try {
      const res = await api<{ invites: string[] }>(`/api/rooms/${encodeURIComponent(slug)}/access`, {
        method: 'PUT',
        body: { emails },
      });
      setSettings((s) => (s ? { ...s, invites: res.invites } : s));
      setStatus(t('dashboard.roomSettings.listSaved', { count: res.invites.length }));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('dashboard.roomSettings.saveListFailed'));
    } finally {
      setBusy(false);
    }
  }

  if (!settings) return <p className="muted">{t('dashboard.roomSettings.loading')}</p>;

  const setTranslationMode = (mode: TranslationMode) => {
    const change: Partial<Settings> = { translationMode: mode };
    if (mode !== 'off' && settings.translationLanguages.length === 0) {
      change.translationLanguages = [...TRANSLATION_LANGUAGES];
    }
    void patch(
      change,
      t(
        mode === 'off'
          ? 'dashboard.roomSettings.translationOffStatus'
          : 'dashboard.roomSettings.translationOnStatus',
      ),
    );
  };

  const setTranslationLanguage = (language: TranslationLanguage, on: boolean) => {
    const languages = on
      ? [...settings.translationLanguages, language]
      : settings.translationLanguages.filter((l) => l !== language);
    if (settings.translationMode !== 'off' && languages.length === 0) {
      setError(t('dashboard.roomSettings.translationNeedsLanguage'));
      return;
    }
    void patch({ translationLanguages: languages }, t('dashboard.roomSettings.translationLanguagesSaved'));
  };

  const engineLabel: Record<TranslationEngine, MessageKey> = {
    fish: 'dashboard.roomSettings.translationEngineFish',
    google: 'dashboard.roomSettings.translationEngineGoogle',
    azure: 'dashboard.roomSettings.translationEngineAzure',
  };

  return (
    <div className="room-settings">
      <fieldset className="group" disabled={busy}>
        <legend>{t('dashboard.roomSettings.accessLegend')}</legend>
        {(Object.keys(ACCESS_LABEL) as RoomAccess[]).map((a) => (
          <label key={a} className="radio-row">
            <input
              type="radio"
              name={`${id}-access`}
              checked={settings.access === a}
              onChange={() => void patch({ access: a }, t(ACCESS_CHANGED[a]))}
            />
            <span>
              <strong>{t(ACCESS_LABEL[a])}</strong>
              <small>{t(ACCESS_HELP[a])}</small>
            </span>
          </label>
        ))}
        <p className="muted small-print">
          {props.studio
            ? t('dashboard.roomSettings.accessNoteStudio')
            : t('dashboard.roomSettings.accessNote')}
        </p>
        <label className="switch">
          <input
            type="checkbox"
            checked={settings.locked}
            onChange={(e) =>
              void patch(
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

      <form className="group-form" onSubmit={saveInvites}>
        <label htmlFor={`${id}-invites`}>
          <strong>{t('dashboard.roomSettings.invitesLabel')}</strong>
          <small className="muted"> {t('dashboard.roomSettings.invitesHint')}</small>
        </label>
        <textarea
          id={`${id}-invites`}
          rows={4}
          value={invites}
          onChange={(e) => setInvites(e.target.value)}
          placeholder={t('dashboard.roomSettings.invitesPlaceholder')}
          disabled={busy}
        />
        <button className="btn small" disabled={busy}>
          {t('dashboard.roomSettings.saveList')}
        </button>
      </form>

      {!props.studio && (
        <fieldset className="group" disabled={busy}>
          <legend>{t('dashboard.roomSettings.permissions')}</legend>
          <label className="field-row">
            <span>{t('dashboard.roomSettings.whiteboard')}</span>
            <select
              value={settings.boardPolicy}
              onChange={(e) =>
                void patch(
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
              value={settings.pollsPolicy}
              onChange={(e) =>
                void patch(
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
            value={settings.chatPolicy}
            onChange={(e) =>
              void patch(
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
                value={settings.publishPolicy}
                onChange={(e) =>
                  void patch(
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
                value={settings.qaPolicy}
                onChange={(e) =>
                  void patch({ qaPolicy: e.target.value as QaPolicy }, t('dashboard.roomSettings.qaUpdated'))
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
              {t(audienceHintKeys(settings.chatPolicy, settings.publishPolicy)[0])}{' '}
              {t(audienceHintKeys(settings.chatPolicy, settings.publishPolicy)[1])}
            </p>
          </>
        )}
      </fieldset>

      {!props.studio && props.showAgent && settings.agentsAllowed && (
        <fieldset className="group" disabled={busy}>
          <legend>{t('dashboard.roomSettings.agentsLegend')}</legend>
          <AgentChecklist
            agents={settings.agents}
            selected={settings.agentIds}
            onChange={(agentIds, name, on) =>
              void patch(
                { agentIds },
                t(on ? 'dashboard.roomSettings.agentAdded' : 'dashboard.roomSettings.agentRemoved', { name }),
              )
            }
          />
          <p className="muted small-print">{t('dashboard.roomSettings.agentsNote')}</p>
          <label className="switch">
            <input
              type="checkbox"
              checked={settings.thinkingSound}
              onChange={(e) =>
                void patch(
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
              checked={settings.agentActions}
              onChange={(e) =>
                void patch(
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
              checked={settings.autoTranscript}
              onChange={(e) =>
                void patch(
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
              checked={settings.requiredHistory || settings.autoHistory}
              disabled={settings.requiredHistory}
              onChange={(e) =>
                void patch(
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
                {settings.requiredHistory
                  ? t('dashboard.roomSettings.autoHistoryRequired')
                  : t('dashboard.roomSettings.autoHistoryHint')}
              </small>
            </span>
          </label>
          <div className="group-sub">
            <strong>{t('dashboard.roomSettings.translationLegend')}</strong>
            <p className="muted small-print">{t('dashboard.roomSettings.translationHint')}</p>
            <label className="field-row">
              <span>{t('dashboard.roomSettings.translationMode')}</span>
              <select
                value={settings.translationMode}
                onChange={(e) => setTranslationMode(e.target.value as TranslationMode)}
              >
                <option value="off">{t('dashboard.roomSettings.translationModeOff')}</option>
                <option value="captions">{t('dashboard.roomSettings.translationModeCaptions')}</option>
                <option value="dubbing">{t('dashboard.roomSettings.translationModeDubbing')}</option>
                <option value="both">{t('dashboard.roomSettings.translationModeBoth')}</option>
              </select>
            </label>
            <label className="field-row">
              <span>{t('dashboard.roomSettings.translationEngine')}</span>
              <select
                value={settings.translationEngine}
                onChange={(e) =>
                  void patch(
                    { translationEngine: e.target.value as TranslationEngine },
                    t('dashboard.roomSettings.translationEngineSaved'),
                  )
                }
              >
                {TRANSLATION_ENGINES.map((engine) => (
                  <option
                    key={engine}
                    value={engine}
                    disabled={!engineAvailable(engine, settings.translationEngines)}
                  >
                    {t(engineLabel[engine])}
                    {!engineAvailable(engine, settings.translationEngines)
                      ? ` (${t('dashboard.roomSettings.translationEngineMissing')})`
                      : ''}
                  </option>
                ))}
              </select>
            </label>
            {settings.translationEngine === 'fish' && settings.translationMode !== 'off' && (
              <p className="muted small-print">{t('dashboard.roomSettings.translationModelHint')}</p>
            )}
            <div className="field-row">
              <span>{t('dashboard.roomSettings.translationLanguages')}</span>
              <div className="translation-languages">
                {TRANSLATION_LANGUAGES.map((language) => (
                  <label key={language} className="check-row">
                    <input
                      type="checkbox"
                      checked={settings.translationLanguages.includes(language)}
                      onChange={(e) => setTranslationLanguage(language, e.target.checked)}
                    />
                    <span>{TRANSLATION_LANGUAGE_LABEL[language]}</span>
                  </label>
                ))}
              </div>
            </div>
            <p className="muted small-print">{t('dashboard.roomSettings.translationNote')}</p>
          </div>
        </fieldset>
      )}
      {!props.studio && (
        <fieldset className="group" disabled={busy}>
          <legend>{t('dashboard.roomSettings.mediaLegend')}</legend>
          <p className="muted small-print">{t('dashboard.roomSettings.mediaHint')}</p>
          <label className="switch">
            <input
              type="checkbox"
              checked={settings.allowAudio}
              onChange={(e) =>
                void patch({ allowAudio: e.target.checked }, t('dashboard.roomSettings.mediaUpdated'))
              }
            />
            <span>{t('dashboard.roomSettings.allowAudio')}</span>
          </label>
          <label className="switch">
            <input
              type="checkbox"
              checked={settings.allowVideo}
              onChange={(e) =>
                void patch({ allowVideo: e.target.checked }, t('dashboard.roomSettings.mediaUpdated'))
              }
            />
            <span>{t('dashboard.roomSettings.allowVideo')}</span>
          </label>
          <label className="switch">
            <input
              type="checkbox"
              checked={settings.allowScreen}
              onChange={(e) =>
                void patch({ allowScreen: e.target.checked }, t('dashboard.roomSettings.mediaUpdated'))
              }
            />
            <span>{t('dashboard.roomSettings.allowScreen')}</span>
          </label>
          <label className="switch">
            <input
              type="checkbox"
              checked={settings.chatImages}
              onChange={(e) =>
                void patch({ chatImages: e.target.checked }, t('dashboard.roomSettings.mediaUpdated'))
              }
            />
            <span>
              {t('dashboard.roomSettings.chatImages')}
              <small>{t('dashboard.roomSettings.chatImagesHint')}</small>
            </span>
          </label>
        </fieldset>
      )}
      {!props.showAgent && (
        <fieldset className="group" disabled={busy}>
          <legend>{t('studio.kind.title')}</legend>
          <label className="switch">
            <input
              type="checkbox"
              checked={settings.studio}
              onChange={(e) =>
                void patch(
                  { studio: e.target.checked },
                  t(
                    e.target.checked ? 'dashboard.roomSettings.studioOn' : 'dashboard.roomSettings.studioOff',
                  ),
                )
              }
            />
            <span>
              {t('studio.kind.studio')}
              <small>{t('studio.kind.studioText')}</small>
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

/** One checkbox per agent: checked agents join the room's meetings, unchecked ones leave. */
export function AgentChecklist(props: {
  agents: AgentChoice[];
  selected: string[];
  onChange: (agentIds: string[], name: string, on: boolean) => void;
}) {
  const t = useT();
  const full = props.selected.length >= MAX_ROOM_AGENTS;
  if (props.agents.length === 0) return <p className="muted">{t('dashboard.roomSettings.noAgents')}</p>;
  return (
    <div className="agent-checklist">
      {props.agents.map((a) => {
        const on = props.selected.includes(a.id);
        return (
          <label key={a.id} className="agent-check">
            <input
              type="checkbox"
              checked={on}
              disabled={!on && (full || !a.ready)}
              onChange={(e) =>
                props.onChange(
                  e.target.checked ? [...props.selected, a.id] : props.selected.filter((id) => id !== a.id),
                  a.name,
                  e.target.checked,
                )
              }
            />
            <span>
              <strong>
                {a.name}
                {a.isDefault ? ` ${t('dashboard.roomSettings.defaultTag')}` : ''}
              </strong>
              {a.description && <small>{a.description}</small>}
              {!a.ready && <small className="warn-text">{t('dashboard.roomSettings.agentIncomplete')}</small>}
            </span>
          </label>
        );
      })}
      {full && (
        <p className="muted small-print">
          {t('dashboard.roomSettings.agentLimit', { max: MAX_ROOM_AGENTS })}
        </p>
      )}
    </div>
  );
}
