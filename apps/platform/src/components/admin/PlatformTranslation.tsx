'use client';

import { type FormEvent, useEffect, useState } from 'react';
import { serverMessage, useT } from '@/i18n/client';
import { DEFAULT_ENGINE_VOICES, TRANSLATION_LANGUAGES, TRANSLATION_LANGUAGE_LABEL } from '@/lib/translation';
import { api } from '../api';
import { Icon } from '../ui/Icon';
import { messageOf, useLoad } from './useLoad';

interface ProviderView {
  engine: 'google' | 'azure';
  configured: boolean;
  hint: string | null;
  projectId: string | null;
  clientEmail: string | null;
  region: string | null;
  voices: Record<string, string>;
  lastTestedAt: string | null;
  lastTestOk: boolean | null;
  lastTestError: string | null;
  updatedAt: string | null;
}

type Busy = { engine: 'google' | 'azure'; action: 'save' | 'test' } | null;

/** Super admin: the platform-wide Google service account and Azure key used by live translation. */
export function PlatformTranslation() {
  const t = useT();
  const { data, error, setError, reload } = useLoad<{ providers: ProviderView[] }>(
    '/api/superadmin/translation-providers',
  );
  const google = data?.providers.find((provider) => provider.engine === 'google');
  const azure = data?.providers.find((provider) => provider.engine === 'azure');
  const [googleJson, setGoogleJson] = useState('');
  const [googleVoices, setGoogleVoices] = useState<Record<string, string>>({});
  const [azureKey, setAzureKey] = useState('');
  const [azureRegion, setAzureRegion] = useState('');
  const [azureVoices, setAzureVoices] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<Busy>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (google) setGoogleVoices(google.voices);
  }, [google]);

  useEffect(() => {
    if (azure) {
      setAzureVoices(azure.voices);
      setAzureRegion((current) => current || azure.region || '');
    }
  }, [azure]);

  async function saveGoogle(e: FormEvent) {
    e.preventDefault();
    setBusy({ engine: 'google', action: 'save' });
    setError('');
    setNotice(null);
    try {
      await api('/api/superadmin/translation-providers', {
        method: 'PUT',
        body: {
          engine: 'google',
          ...(googleJson.trim() ? { serviceAccount: googleJson.trim() } : {}),
          voices: googleVoices,
        },
      });
      setGoogleJson('');
      await reload();
      setNotice({ ok: true, text: t('admin.platformTranslation.googleSaved') });
    } catch (err) {
      setError(messageOf(err, t('admin.platformTranslation.saveFailed')));
    } finally {
      setBusy(null);
    }
  }

  async function saveAzure(e: FormEvent) {
    e.preventDefault();
    setBusy({ engine: 'azure', action: 'save' });
    setError('');
    setNotice(null);
    try {
      await api('/api/superadmin/translation-providers', {
        method: 'PUT',
        body: {
          engine: 'azure',
          ...(azureKey.trim() ? { key: azureKey.trim() } : {}),
          region: azureRegion.trim(),
          voices: azureVoices,
        },
      });
      setAzureKey('');
      await reload();
      setNotice({ ok: true, text: t('admin.platformTranslation.azureSaved') });
    } catch (err) {
      setError(messageOf(err, t('admin.platformTranslation.saveFailed')));
    } finally {
      setBusy(null);
    }
  }

  async function test(engine: 'google' | 'azure') {
    setBusy({ engine, action: 'test' });
    setError('');
    setNotice(null);
    try {
      const res = await api<{ ok: boolean; error: string | null }>(
        '/api/superadmin/translation-providers/test',
        { body: { engine } },
      );
      setNotice(
        res.ok
          ? { ok: true, text: t('admin.platformTranslation.testOk') }
          : {
              ok: false,
              text: t('admin.platformTranslation.testFailed', {
                error: serverMessage(res.error ?? ''),
              }),
            },
      );
      await reload();
    } catch (err) {
      setError(messageOf(err, t('admin.platformTranslation.saveFailed')));
    } finally {
      setBusy(null);
    }
  }

  function voices(
    values: Record<string, string>,
    onChange: (next: Record<string, string>) => void,
    defaults: Record<string, string>,
  ) {
    return (
      <div className="field-row">
        <span>{t('admin.platformTranslation.voices')}</span>
        <div className="translation-languages">
          {TRANSLATION_LANGUAGES.map((language) => (
            <label key={language} className="field-row">
              <span>{TRANSLATION_LANGUAGE_LABEL[language]}</span>
              <input
                value={values[language] ?? ''}
                maxLength={100}
                placeholder={defaults[language]}
                onChange={(e) => onChange({ ...values, [language]: e.target.value })}
              />
            </label>
          ))}
        </div>
      </div>
    );
  }

  return (
    <section className="form settings-section panel-form platform-translation">
      <header className="section-head">
        <h3>
          <Icon name="language" size={20} /> {t('admin.platformTranslation.title')}
        </h3>
        <p>{t('admin.platformTranslation.intro')}</p>
      </header>
      {notice && (
        <p className={notice.ok ? 'muted' : 'error'} role="status">
          {notice.text}
        </p>
      )}
      <div className="error" role="alert">
        {error}
      </div>

      <form className="group" onSubmit={saveGoogle} noValidate>
        <h4>{t('admin.platformTranslation.google')}</h4>
        <p className="muted small-print">{t('admin.platformTranslation.googleHelp')}</p>
        <p className="status-line">
          <span className={google?.configured ? 'status-dot' : 'status-dot idle'} aria-hidden />
          {google?.configured
            ? t('admin.platformTranslation.configured', {
                value: google.clientEmail ?? google.projectId ?? '',
              })
            : t('admin.platformTranslation.missing')}
        </p>
        <label>
          {t('admin.platformTranslation.serviceAccount')}
          <textarea
            rows={6}
            autoComplete="off"
            spellCheck={false}
            value={googleJson}
            onChange={(e) => setGoogleJson(e.target.value)}
            placeholder={
              google?.configured
                ? t('admin.platformTranslation.keepSecret')
                : t('admin.platformTranslation.googlePlaceholder')
            }
          />
        </label>
        {voices(googleVoices, setGoogleVoices, DEFAULT_ENGINE_VOICES.google)}
        <div className="row">
          <button className="btn" disabled={busy !== null || (!google?.configured && !googleJson.trim())}>
            {busy?.engine === 'google' && busy.action === 'save'
              ? t('admin.platformTranslation.saving')
              : t('common.save')}
          </button>
          <button
            type="button"
            className="btn secondary"
            disabled={busy !== null || !google?.configured}
            onClick={() => void test('google')}
          >
            {busy?.engine === 'google' && busy.action === 'test'
              ? t('admin.platformTranslation.testing')
              : t('admin.platformTranslation.test')}
          </button>
        </div>
        {google?.lastTestedAt && (
          <p className={google.lastTestOk ? 'muted small-print' : 'error small-print'}>
            {google.lastTestOk
              ? t('admin.platformTranslation.lastTestOk')
              : t('admin.platformTranslation.lastTestFailed', {
                  error: serverMessage(google.lastTestError ?? ''),
                })}
          </p>
        )}
      </form>

      <form className="group" onSubmit={saveAzure} noValidate>
        <h4>{t('admin.platformTranslation.azure')}</h4>
        <p className="muted small-print">{t('admin.platformTranslation.azureHelp')}</p>
        <p className="status-line">
          <span className={azure?.configured ? 'status-dot' : 'status-dot idle'} aria-hidden />
          {azure?.configured
            ? t('admin.platformTranslation.configured', {
                value: [azure.region, azure.hint].filter(Boolean).join(' · '),
              })
            : t('admin.platformTranslation.missing')}
        </p>
        <label>
          {t('admin.platformTranslation.azureKey')}
          <input
            type="password"
            autoComplete="new-password"
            value={azureKey}
            onChange={(e) => setAzureKey(e.target.value)}
            placeholder={
              azure?.configured
                ? t('admin.platformTranslation.keepSecret')
                : t('admin.platformTranslation.azureKeyPlaceholder')
            }
          />
        </label>
        <label>
          {t('admin.platformTranslation.region')}
          <input
            value={azureRegion}
            maxLength={40}
            onChange={(e) => setAzureRegion(e.target.value)}
            placeholder="brazilsouth"
          />
        </label>
        {voices(azureVoices, setAzureVoices, DEFAULT_ENGINE_VOICES.azure)}
        <div className="row">
          <button
            className="btn"
            disabled={busy !== null || (!azure?.configured && !azureKey.trim()) || !azureRegion.trim()}
          >
            {busy?.engine === 'azure' && busy.action === 'save'
              ? t('admin.platformTranslation.saving')
              : t('common.save')}
          </button>
          <button
            type="button"
            className="btn secondary"
            disabled={busy !== null || !azure?.configured}
            onClick={() => void test('azure')}
          >
            {busy?.engine === 'azure' && busy.action === 'test'
              ? t('admin.platformTranslation.testing')
              : t('admin.platformTranslation.test')}
          </button>
        </div>
        {azure?.lastTestedAt && (
          <p className={azure.lastTestOk ? 'muted small-print' : 'error small-print'}>
            {azure.lastTestOk
              ? t('admin.platformTranslation.lastTestOk')
              : t('admin.platformTranslation.lastTestFailed', {
                  error: serverMessage(azure.lastTestError ?? ''),
                })}
          </p>
        )}
      </form>
    </section>
  );
}
