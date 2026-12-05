import { db } from '@/server/db';
import { readerUser, writerUser } from '@/server/guard';
import { clientIp, handle, json, readJson } from '@/server/http';
import { listTranslationVoices, replaceTranslationVoices } from '@/server/translation/voices';
import { translationVoicesInput } from '@/server/validation';

export const dynamic = 'force-dynamic';

export async function GET(): Promise<Response> {
  return handle(async () => {
    const actor = await readerUser();
    return json({ voices: await listTranslationVoices(db(), actor.tenantId) });
  });
}

export async function PUT(req: Request): Promise<Response> {
  return handle(async () => {
    const actor = await writerUser(req);
    const input = await readJson(req, translationVoicesInput, 64 * 1024);
    return json({
      voices: await replaceTranslationVoices(db(), actor, input.voices, clientIp(req)),
    });
  });
}
