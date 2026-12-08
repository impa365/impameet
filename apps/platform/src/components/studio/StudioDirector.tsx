'use client';

import { useT } from '@/i18n/client';
import type { MessageKey } from '@/i18n/keys';
import {
  AUTO_PROFILE_DELAY,
  AUTO_SENSITIVITY_FACTOR,
  type StudioAutoProfile,
  type StudioAutoSensitivity,
  type StudioControl,
} from './StudioRoom';
import { Icon } from '../ui/Icon';

const PROFILES: { id: StudioAutoProfile; labelKey: MessageKey }[] = [
  { id: 'podcast', labelKey: 'studio.director.profilePodcast' },
  { id: 'show', labelKey: 'studio.director.profileShow' },
  { id: 'ritmo', labelKey: 'studio.director.profileRitmo' },
  { id: 'igreja', labelKey: 'studio.director.profileIgreja' },
];

const SENSITIVITIES: { id: StudioAutoSensitivity; labelKey: MessageKey }[] = [
  { id: 'low', labelKey: 'studio.director.sensitivityLow' },
  { id: 'medium', labelKey: 'studio.director.sensitivityMedium' },
  { id: 'high', labelKey: 'studio.director.sensitivityHigh' },
];

/** Auto-cut controls: on/off, pacing profile and how long to wait after the last edit. */
export function StudioDirector({ control }: { control: StudioControl }) {
  const t = useT();
  const delay = Math.round(
    AUTO_PROFILE_DELAY[control.autoProfile] * AUTO_SENSITIVITY_FACTOR[control.autoSensitivity],
  );
  return (
    <div className="meet-panel-body room-settings studio-settings">
      <fieldset className="group">
        <legend>{t('studio.director.title')}</legend>
        <p className="muted small-print">{t('studio.director.intro')}</p>
        <label className="switch">
          <input
            type="checkbox"
            checked={control.autoCut}
            onChange={(e) => control.setAutoCut(e.target.checked)}
          />
          <span>
            {t('studio.director.autoCut')}
            <small>{t('studio.director.autoCutHint')}</small>
          </span>
        </label>
      </fieldset>

      <fieldset className="group" disabled={!control.autoCut}>
        <legend>{t('studio.director.profile')}</legend>
        <div className="studio-segmented" role="radiogroup" aria-label={t('studio.director.profile')}>
          {PROFILES.map((p) => (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={control.autoProfile === p.id}
              className={control.autoProfile === p.id ? 'on' : undefined}
              onClick={() => control.setAutoProfile(p.id)}
            >
              {t(p.labelKey)}
            </button>
          ))}
        </div>
        <p className="muted small-print">{t('studio.director.sensitivity')}</p>
        <div className="studio-segmented" role="radiogroup" aria-label={t('studio.director.sensitivity')}>
          {SENSITIVITIES.map((s) => (
            <button
              key={s.id}
              type="button"
              role="radio"
              aria-checked={control.autoSensitivity === s.id}
              className={control.autoSensitivity === s.id ? 'on' : undefined}
              onClick={() => control.setAutoSensitivity(s.id)}
            >
              {t(s.labelKey)}
            </button>
          ))}
        </div>
        <p className="muted small-print">
          {t('studio.director.delay', { seconds: (delay / 1000).toFixed(1) })}
        </p>
      </fieldset>

      <div className="studio-director-note">
        <Icon name="auto_awesome" size={18} />
        <p>{t('studio.director.explain')}</p>
      </div>
    </div>
  );
}
