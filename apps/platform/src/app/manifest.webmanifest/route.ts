import { currentTenant } from '@/server/request';
import { DEFAULT_BRANDING } from '@/server/tenants/repo';

export const dynamic = 'force-dynamic';

const DESCRIPTION: Record<string, string> = {
  'pt-BR': 'Reuniões por vídeo com assistentes de IA, legendas e tradução ao vivo.',
  en: 'Video meetings with AI assistants, live captions and translation.',
  es: 'Reuniones por vídeo con asistentes de IA, subtítulos y traducción en vivo.',
};

/** White-label PWA manifest: the name, colour and icons come from the organization's brand. */
export async function GET(): Promise<Response> {
  const ctx = await currentTenant();
  const branding = ctx?.branding ?? DEFAULT_BRANDING;
  const lang = branding.defaultLocale || 'pt-BR';
  const manifest = {
    id: '/',
    name: branding.productName,
    short_name: branding.productName.slice(0, 12),
    description: DESCRIPTION[lang] ?? DESCRIPTION['pt-BR'],
    lang,
    dir: 'ltr',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    display_override: ['standalone', 'minimal-ui'],
    orientation: 'any',
    background_color: '#202124',
    theme_color: branding.primaryColor,
    categories: ['business', 'productivity'],
    prefer_related_applications: false,
    icons: [
      {
        src: '/api/pwa/icon?size=192',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/api/pwa/icon?size=512',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/api/pwa/icon?size=512',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
  return new Response(JSON.stringify(manifest), {
    headers: {
      'content-type': 'application/manifest+json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}
