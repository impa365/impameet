import { writerUser } from '@/server/guard';
import { handle, json, readJson } from '@/server/http';
import { translationProviderDeps } from '@/server/translation/client';
import { testTranslationProvider } from '@/server/translation/providers';
import { translationProviderTestInput } from '@/server/validation';

export const dynamic = 'force-dynamic';

/** Calls the provider once with the saved credentials (a short translation). */
export async function POST(req: Request): Promise<Response> {
  return handle(async () => {
    const actor = await writerUser(req);
    const input = await readJson(req, translationProviderTestInput);
    return json(await testTranslationProvider(translationProviderDeps(), actor, input.engine));
  });
}
