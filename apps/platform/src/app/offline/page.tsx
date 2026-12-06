import Link from 'next/link';
import { currentTenant } from '@/server/request';
import { DEFAULT_BRANDING } from '@/server/tenants/repo';

export const dynamic = 'force-dynamic';

const TEXT: Record<string, { title: string; body: string; back: string }> = {
  'pt-BR': {
    title: 'Você está offline',
    body: 'Verifique a conexão. Quando a internet voltar, é só abrir a reunião de novo.',
    back: 'Tentar de novo',
  },
  en: {
    title: "You're offline",
    body: 'Check your connection. When the internet is back, open the meeting again.',
    back: 'Try again',
  },
  es: {
    title: 'Estás sin conexión',
    body: 'Revisa la conexión. Cuando vuelva internet, vuelve a abrir la reunión.',
    back: 'Intentar de nuevo',
  },
};

/** Fallback shown by the service worker when a navigation fails without a network. */
export default async function OfflinePage() {
  const ctx = await currentTenant();
  const branding = ctx?.branding ?? DEFAULT_BRANDING;
  const text = TEXT[branding.defaultLocale] ?? TEXT['pt-BR'];
  return (
    <main className="call-screen theme-dark">
      <h1>{text.title}</h1>
      <p className="muted">{text.body}</p>
      <p className="muted small-print">{branding.productName}</p>
      <Link className="btn" href="/">
        {text.back}
      </Link>
    </main>
  );
}
