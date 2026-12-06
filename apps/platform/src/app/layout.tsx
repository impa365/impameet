import '@fontsource-variable/inter/wght.css';
import '@livekit/components-styles';
import './globals.css';
import type { Metadata, Viewport } from 'next';
import { cookies } from 'next/headers';
import type { CSSProperties, ReactNode } from 'react';
import { I18nProvider } from '@/i18n/client';
import { clientI18n, getLocale } from '@/i18n/server';
import { PwaRegister } from '@/components/PwaRegister';
import { THEME_COOKIE, parseTheme } from '@/lib/theme';
import { currentTenant } from '@/server/request';
import { DEFAULT_BRANDING } from '@/server/tenants/repo';

export const dynamic = 'force-dynamic';

export async function generateViewport(): Promise<Viewport> {
  const ctx = await currentTenant();
  return {
    themeColor: ctx?.branding.primaryColor ?? DEFAULT_BRANDING.primaryColor,
    width: 'device-width',
    initialScale: 1,
    viewportFit: 'cover',
    interactiveWidget: 'resizes-content',
  };
}

export async function generateMetadata(): Promise<Metadata> {
  const ctx = await currentTenant();
  const name = ctx?.branding.productName ?? DEFAULT_BRANDING.productName;
  return {
    title: { default: name, template: `%s · ${name}` },
    applicationName: name,
    robots: { index: false },
    manifest: '/manifest.webmanifest',
    formatDetection: { telephone: false, email: false, address: false },
    appleWebApp: { capable: true, title: name, statusBarStyle: 'black-translucent' },
    icons: {
      icon: [
        { url: '/api/pwa/icon?size=192', sizes: '192x192', type: 'image/png' },
        { url: '/api/pwa/icon?size=512', sizes: '512x512', type: 'image/png' },
      ],
      apple: [{ url: '/api/pwa/icon?size=180', sizes: '180x180', type: 'image/png' }],
    },
  };
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const ctx = await currentTenant();
  const brand = ctx?.branding.primaryColor ?? DEFAULT_BRANDING.primaryColor;
  const theme = parseTheme((await cookies()).get(THEME_COOKIE)?.value);
  const locale = await getLocale();
  return (
    <html lang={locale} data-theme={theme} style={{ '--brand': brand } as CSSProperties}>
      <body>
        <I18nProvider {...clientI18n(locale)}>
          {children}
          <PwaRegister />
        </I18nProvider>
      </body>
    </html>
  );
}
