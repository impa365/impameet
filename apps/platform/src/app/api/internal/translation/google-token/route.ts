import { config } from '@/server/config';
import { json } from '@/server/http';
import { internalAuthorized } from '@/server/internal';
import { translationProviderDeps } from '@/server/translation/client';
import { googleAccessToken } from '@/server/translation/providers';

export const dynamic = 'force-dynamic';

/**
 * A short-lived Google OAuth token for the voice worker. The service account stays on the
 * platform; the worker only receives the token, over the internal network.
 */
export async function GET(req: Request): Promise<Response> {
  const notFound = json({ error: { code: 'not_found', message: 'Not found' } }, 404);
  if (!internalAuthorized(req, config().internalToken)) return notFound;
  try {
    return json({ token: await googleAccessToken(translationProviderDeps()) });
  } catch (err) {
    return json(
      {
        error: {
          code: 'google_token_failed',
          message: err instanceof Error ? err.message.slice(0, 200) : 'Google token failed',
        },
      },
      502,
    );
  }
}
