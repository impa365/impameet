import { readerUser, writerUser } from '@/server/guard';
import { clientIp, handle, json, readJson } from '@/server/http';
import { translationProviderDeps } from '@/server/translation/client';
import {
  getTranslationProviders,
  saveTranslationProvider,
} from '@/server/translation/providers';
import { translationProviderInput } from '@/server/validation';

export const dynamic = 'force-dynamic';

/** Google/Azure credentials for live translation, configured once by a super admin. */
export async function GET(): Promise<Response> {
  return handle(async () =>
    json({
      providers: await getTranslationProviders(translationProviderDeps().sql, await readerUser()),
    }),
  );
}

export async function PUT(req: Request): Promise<Response> {
  return handle(async () => {
    const actor = await writerUser(req);
    const input = await readJson(req, translationProviderInput, 32 * 1024);
    return json({
      provider: await saveTranslationProvider(
        translationProviderDeps(),
        actor,
        input,
        clientIp(req),
      ),
    });
  });
}
