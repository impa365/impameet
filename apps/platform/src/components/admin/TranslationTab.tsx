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

interface Draft extends TranslationVoice {
  key: string;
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
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    api<{ voices: TranslationVoice[] }>('/api/admin/translation-voices')
      .then((res) =>
        setVoices(res.voices.map((voice) => ({ ...voice, key: crypto.randomUUID() }))),
      )
      .catch((err) =>
        setError(err instanceof ApiError ? err.message : t('admin.translation.loadFailed')),
      );
  }, [t]);

  const change = useCallback((key: string, patch: Partial<Draft>) => {
    setVoices((list) => list.map((voice) => (voice.key === key ? { ...voice, ...patch } : voice)));
  }, []);

  const toggleLanguage = useCallback(
    (voice: Draft, language: TranslationLanguage, on: boolean) => {
      const languages = on
        ? [...voice.languages, language]
        : voice.languages.filter((l) => l !== language);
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
