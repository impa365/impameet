'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useT } from '@/i18n/client';
import { SPEECH_CATALOG, type SpeechProvider } from '@/lib/providers';
import { api } from '../api';
import { Icon } from '../ui/Icon';
import { messageOf, useLoad } from './useLoad';

interface Data {
  integrationId: string | null;
  model: string | null;
  provider: SpeechProvider | null;
  models: string[];
  integrations: { id: string; name: string; kind: SpeechProvider }[];
}

/** The organization's speech account used by transcription, with or without an AI agent. */
export function TranscriptionTab() {
  const t = useT();
  const { data, error, setError, reload } = useLoad<{ transcription: Data }>('/api/admin/transcription');
  const current = data?.transcription;
  const [integrationId, setIntegrationId] = useState('');
  const [model, setModel] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!current) return;
    setIntegrationId(current.integrationId ?? '');
    setModel(current.model ?? '');
  }, [current]);

  const chosen = current?.integrations.find((integration) => integration.id === integrationId);
  const models = chosen ? [...SPEECH_CATALOG[chosen.kind].sttModels] : [];

  async function save() {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await api('/api/admin/transcription', {
        method: 'PUT',
        body: { integrationId: integrationId || null, model: model || null },
      });
      await reload();
      setNotice(t('admin.transcription.saved'));
    } catch (err) {
      setError(messageOf(err, t('admin.transcription.couldNotSave')));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="settings-body">
      <div className="page-head">
        <p>{t('admin.transcription.intro')}</p>
      </div>
      <section className="settings-section">
        {!current ? (
          <p className="muted">{t('admin.transcription.loading')}</p>
        ) : current.integrations.length === 0 ? (
          <>
            <p>{t('admin.transcription.noIntegrations')}</p>
            <Link href="/admin?tab=integrations" className="btn secondary small">
              <Icon name="hub" size={16} />
              {t('admin.transcription.createIntegration')}
            </Link>
          </>
        ) : (
          <>
            <label className="field-row">
              <span>{t('admin.transcription.integration')}</span>
              <select
                value={integrationId}
                onChange={(event) => {
                  setIntegrationId(event.target.value);
                  setModel('');
                }}
              >
                <option value="">{t('admin.transcription.off')}</option>
                {current.integrations.map((integration) => (
                  <option key={integration.id} value={integration.id}>
                    {integration.name} · {SPEECH_CATALOG[integration.kind].name}
                  </option>
                ))}
              </select>
            </label>
            {chosen && (
              <label className="field-row">
                <span>{t('admin.transcription.model')}</span>
                <select value={model} onChange={(event) => setModel(event.target.value)}>
                  <option value="">{t('admin.transcription.chooseModel')}</option>
                  {models.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <p className="field-help">{t('admin.transcription.agentNote')}</p>
            <button
              type="button"
              className="btn"
              disabled={busy || (Boolean(integrationId) && !model)}
              onClick={() => void save()}
            >
              {busy ? t('admin.transcription.saving') : t('admin.transcription.save')}
            </button>
          </>
        )}
        {notice && (
          <p className="muted" role="status">
            {notice}
          </p>
        )}
        <div className="error" role="alert">
          {error}
        </div>
      </section>
    </div>
  );
}
