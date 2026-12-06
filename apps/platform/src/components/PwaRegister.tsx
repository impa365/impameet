'use client';

import { useEffect } from 'react';

/** Registers the app shell service worker (installable PWA), never in local development. */
export function PwaRegister() {
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    if (process.env.NODE_ENV !== 'production') return;
    const secure = window.location.protocol === 'https:' || window.location.hostname === 'localhost';
    if (!secure) return;
    void navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => undefined);
  }, []);
  return null;
}
