'use client';

import { useEffect, useState } from 'react';
import { useT } from '@/i18n/client';
import { Icon } from './ui/Icon';

interface InstallPrompt extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const isIos = () => {
  if (typeof navigator === 'undefined') return false;
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
};

const isAndroid = () => typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);

const isStandalone = () =>
  typeof window !== 'undefined' &&
  (window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true);

/** A large, familiar "install" button; iOS gets the Share → Add to Home Screen steps. */
export function PwaInstall({ productName, compact = false }: { productName: string; compact?: boolean }) {
  const t = useT();
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null);
  const [installed, setInstalled] = useState(false);
  const [help, setHelp] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    setInstalled(isStandalone());
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setPrompt(event as InstallPrompt);
    };
    const onInstalled = () => {
      setInstalled(true);
      setPrompt(null);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  if (!mounted || installed) return null;
  const ios = isIos();
  const android = isAndroid();

  async function install() {
    if (prompt) {
      await prompt.prompt();
      await prompt.userChoice.catch(() => undefined);
      setPrompt(null);
      return;
    }
    if (ios || android) setHelp(true);
  }

  if (!prompt && !ios && !android) return null;

  return (
    <>
      <button
        type="button"
        className={compact ? 'btn tonal pwa-install compact' : 'btn tonal pwa-install'}
        onClick={() => void install()}
      >
        <Icon name="download" size={18} />
        {t('room.pwa.install', { product: productName })}
      </button>
      {help && (
        <div className="pwa-help-backdrop" onClick={() => setHelp(false)}>
          <section
            className="pwa-help"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pwa-help-title"
            onClick={(event) => event.stopPropagation()}
          >
            <h3 id="pwa-help-title">{ios ? t('room.pwa.iosTitle') : t('room.pwa.androidTitle')}</h3>
            <ol>
              {ios ? (
                <>
                  <li>{t('room.pwa.iosStep1')}</li>
                  <li>{t('room.pwa.iosStep2')}</li>
                  <li>{t('room.pwa.iosStep3', { product: productName })}</li>
                </>
              ) : (
                <>
                  <li>{t('room.pwa.androidStep1')}</li>
                  <li>{t('room.pwa.androidStep2', { product: productName })}</li>
                </>
              )}
            </ol>
            <button type="button" className="btn" onClick={() => setHelp(false)}>
              {t('common.close')}
            </button>
          </section>
        </div>
      )}
    </>
  );
}
