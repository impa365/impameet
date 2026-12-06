import { brandIcon } from '@/server/pwa/icon';
import { currentTenant } from '@/server/request';
import { DEFAULT_BRANDING } from '@/server/tenants/repo';

export const dynamic = 'force-dynamic';

/** The installable app's icon, generated from the organization's brand colour and name. */
export async function GET(req: Request): Promise<Response> {
  const ctx = await currentTenant();
  const branding = ctx?.branding ?? DEFAULT_BRANDING;
  const requested = Number(new URL(req.url).searchParams.get('size') ?? 512);
  const size = [180, 192, 512].includes(requested) ? requested : 512;
  const png = brandIcon(size, branding.primaryColor, branding.productName);
  return new Response(new Uint8Array(png), {
    headers: {
      'content-type': 'image/png',
      'cache-control': 'public, max-age=300, s-maxage=300',
      'content-length': String(png.length),
    },
  });
}
