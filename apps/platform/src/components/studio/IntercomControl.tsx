'use client';

import { useEffect, useRef } from 'react';
import { useT } from '@/i18n/client';
import { Icon } from '../ui/Icon';
import { StudioLevel } from './StudioLevel';
import { useIntercom } from './useIntercom';

/**
 * The backchannel control, shared by the producer and the guest. It floats above the bottom bar
 * and shows the local microphone level, who is listening and a mute/leave control.
 */
export function IntercomControl(props: {
  slug: string;
  token: string;
  floating?: boolean;
  onError?: (message: string) => void;
}) {
  const t = useT();
  const intercom = useIntercom(props.slug, props.token);
  const notified = useRef(false);
  const onError = props.onError;

  useEffect(() => {
    if (intercom.state === 'error' && !notified.current) {
      notified.current = true;
      onError?.(intercom.error ?? t('studio.intercom.failed'));
    }
    if (intercom.state !== 'error') notified.current = false;
  }, [intercom.state, intercom.error, onError, t]);

  const classes = ['studio-intercom', props.floating ? 'floating' : '', intercom.state === 'on' ? 'on' : '']
    .filter(Boolean)
    .join(' ');

  return (
    <div className={classes}>
      {intercom.state === 'on' ? (
        <>
          <span className="studio-intercom-label" title={t('studio.intercom.hint')}>
            <Icon name="headphones" size={16} />
            {t('studio.intercom.title')}
          </span>
          <StudioLevel
            track={intercom.localTrack}
            muted={intercom.muted}
            orientation="horizontal"
            compact
            label={t('studio.intercom.level')}
          />
          <button
            type="button"
            className={intercom.muted ? 'studio-intercom-talk' : 'studio-intercom-talk on'}
            aria-pressed={!intercom.muted}
            title={intercom.muted ? t('studio.intercom.talk') : t('studio.intercom.mute')}
            onClick={() => void intercom.toggleMute()}
          >
            <Icon name={intercom.muted ? 'mic' : 'mic_off'} size={15} />
            {intercom.muted ? t('studio.intercom.talk') : t('studio.intercom.mute')}
          </button>
          <span className="studio-intercom-remote">
            {t('studio.intercom.remote', { n: intercom.remote })}
          </span>
          <button
            type="button"
            className="icon-btn"
            aria-label={t('studio.intercom.leave')}
            title={t('studio.intercom.leave')}
            onClick={() => void intercom.disconnect()}
          >
            <Icon name="logout" size={16} />
          </button>
        </>
      ) : (
        <button
          type="button"
          className="studio-intercom-start"
          disabled={intercom.state === 'connecting'}
          title={t('studio.intercom.hint')}
          onClick={() => void intercom.connect()}
        >
          <Icon name="headphones" size={16} />
          {intercom.state === 'connecting' ? t('studio.intercom.connecting') : t('studio.intercom.open')}
        </button>
      )}
    </div>
  );
}
