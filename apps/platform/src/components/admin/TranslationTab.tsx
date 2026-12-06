'use client';

import { useCallback, useEffect, useState } from 'react';
import { useT } from '@/i18n/client';
import {
  MAX_TRANSLATION_VOICES,
  TRANSLATION_LANGUAGES,
  TRANSLATION_LANGUAGE_LABEL,
  type TranslationLanguage,
  type TranslationVoice,
} from '@/lib/translation';
import { ApiError, api } from '../api';
import { VoicePicker } from './VoicePicker';

interface Draft extends TranslationVoice {
  key: string;
}

interface FishKey {
  id: string;
  name: string;
}

const blank = (): Draft => ({
  key: crypto.randomUUID(),
  name: '',
  voiceId: '',
  languages: ['pt'],
  isDefault: false,
});

/** The optional Fish voice catalogue used by live dubbing. */
export function TranslationTab() {
  const t = useT();
  const [voices, setVoices] = useState<Draft[]>([]);
  const [fishKeys, setFishKeys] = useState<FishKey[]>([]);
  const [fishKey, setFishKey] = useState('');
  const [picker, setPicker] = useState<{ key: string; language: TranslationLanguage } | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    api<{ integrations: { id: string; kind: string; name: string }[] }>('/api/admin/integrations')
      .then((res) => {
        const keys = res.integrations
          .filter((integration) => integration.kind === 'fish')
          .map(({ id, name }) => ({ id, name }));
        setFishKeys(keys);
        setFishKey((current) => current || keys[0]?.id || '');
      })
      .catch(() => undefined); // manual voice ids still work without a saved key
  }, []);

  useEffect(() => {
    api<{ voices: TranslationVoice[] }>('/api/admin/translation-voices')
      .then((res) => setVoices(res.voices.map((voice) => ({ ...voice, key: crypto.randomUUID() }))))
      .catch((err) => setError(err instanceof ApiError ? err.message : t('admin.translation.loadFailed')));
  }, [t]);

  const change = useCallback((key: string, patch: Partial<Draft>) => {
    setVoices((list) => list.map((voice) => (voice.key === key ? { ...voice, ...patch } : voice)));
  }, []);

  const toggleLanguage = useCallback(
    (voice: Draft, language: TranslationLanguage, on: boolean) => {
      const languages = on ? [...voice.languages, language] : voice.languages.filter((l) => l !== language);
      if (languages.length === 0) return; // a voice without a language is never picked
      change(voice.key, { languages: [...new Set(languages)] });
    },
    [change],
  );

  async function save() {
    setBusy(true);
    setError('');
    setStatus('');
    try {
      const res = await api<{ voices: TranslationVoice[] }>('/api/admin/translation-voices', {
        method: 'PUT',
        body: {
          voices: voices.map(({ name, voiceId, languages, isDefault }) => ({
            name,
            voiceId,
            languages,
            isDefault,
          })),
        },
      });
      setVoices(res.voices.map((voice) => ({ ...voice, key: crypto.randomUUID() })));
      setStatus(t('admin.translation.saved'));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('admin.translation.saveFailed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="translation-catalog">
      <h2>{t('admin.translation.title')}</h2>
      <p className="muted">{t('admin.translation.intro')}</p>
      <p className="muted small-print">{t('admin.translation.optional')}</p>
      <p>
        <a href="https://fish.audio/discovery/" target="_blank" rel="noreferrer">
          {t('admin.translation.fishLink')}
        </a>
      </p>

      {fishKeys.length > 0 ? (
        <label className="field-row">
          <span>{t('admin.translation.previewKey')}</span>
          <select value={fishKey} onChange={(e) => setFishKey(e.target.value)}>
            {fishKeys.map((key) => (
              <option key={key.id} value={key.id}>
                {key.name}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <p className="muted small-print">{t('admin.translation.noFishKey')}</p>
      )}
      {fishKeys.length > 0 && <p className="muted small-print">{t('admin.translation.previewHint')}</p>}

      {voices.length === 0 && <p className="muted">{t('admin.translation.empty')}</p>}

      {voices.map((voice) => (
        <fieldset className="group" key={voice.key} disabled={busy}>
          <legend>{voice.name || t('admin.translation.newVoice')}</legend>
          <label className="field-row">
            <span>{t('admin.translation.name')}</span>
            <input
              value={voice.name}
              maxLength={60}
              placeholder={t('admin.translation.namePlaceholder')}
              onChange={(e) => change(voice.key, { name: e.target.value })}
            />
          </label>
          <label className="field-row">
            <span>{t('admin.translation.voiceId')}</span>
            <input
              value={voice.voiceId}
              maxLength={64}
              placeholder={t('admin.translation.voiceIdPlaceholder')}
              onChange={(e) => change(voice.key, { voiceId: e.target.value })}
            />
          </label>
          <div className="field-row">
            <span>{t('admin.translation.languages')}</span>
            <div className="translation-languages">
              {TRANSLATION_LANGUAGES.map((language) => (
                <label className="check-row" key={language}>
                  <input
                    type="checkbox"
                    checked={voice.languages.includes(language)}
                    onChange={(e) => toggleLanguage(voice, language, e.target.checked)}
                  />
                  <span>{TRANSLATION_LANGUAGE_LABEL[language]}</span>
                </label>
              ))}
            </div>
          </div>
          <div className="row">
            <button
              type="button"
              className="btn small tonal"
              disabled={!fishKey}
              title={fishKey ? undefined : t('admin.translation.noFishKey')}
              onClick={() =>
                setPicker({
                  key: voice.key,
                  language: voice.languages[0] ?? 'pt',
                })
              }
            >
              {t('admin.translation.pickVoice')}
            </button>
          </div>
          {picker?.key === voice.key && fishKey && (
            <VoicePicker
              integrationId={fishKey}
              kind="fish"
              family=""
              language={picker.language}
              languageName={TRANSLATION_LANGUAGE_LABEL[picker.language]}
              value={voice.voiceId}
              onPick={(picked) => {
                const languages = picked.languages.filter((language): language is TranslationLanguage =>
                  (TRANSLATION_LANGUAGES as readonly string[]).includes(language),
                );
                change(voice.key, {
                  voiceId: picked.id,
                  name: voice.name || picked.name,
                  languages: languages.length > 0 ? languages : voice.languages,
                });
                setPicker(null);
              }}
              onClose={() => setPicker(null)}
            />
          )}
          <label className="check-row">
            <input
              type="checkbox"
              checked={voice.isDefault}
              onChange={(e) => change(voice.key, { isDefault: e.target.checked })}
            />
            <span>
              {t('admin.translation.default')}
              <small>{t('admin.translation.defaultHelp')}</small>
            </span>
          </label>
          <button
            type="button"
            className="btn small tonal"
            onClick={() => setVoices((list) => list.filter((v) => v.key !== voice.key))}
          >
            {t('common.delete')}
          </button>
        </fieldset>
      ))}

      <div className="row">
        <button
          type="button"
          className="btn small"
          disabled={busy || voices.length >= MAX_TRANSLATION_VOICES}
          onClick={() => setVoices((list) => [...list, blank()])}
        >
          {t('common.add')}
        </button>
        <button type="button" className="btn small primary" disabled={busy} onClick={() => void save()}>
          {t('common.save')}
        </button>
      </div>
      <p className="muted small-print">{t('admin.translation.limit', { max: MAX_TRANSLATION_VOICES })}</p>
      <p className="error" role="alert">
        {error}
      </p>
      <p className="muted" role="status" aria-live="polite">
        {status}
      </p>
    </section>
  );
}
