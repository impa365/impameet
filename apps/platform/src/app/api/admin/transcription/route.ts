import { db } from '@/server/db';
import { readerUser, writerUser } from '@/server/guard';
import { clientIp, handle, json, readJson } from '@/server/http';
import { setTranscriptionSettings, transcriptionSettings } from '@/server/transcription/service';
import { transcriptionSettingsInput } from '@/server/validation';

export const dynamic = 'force-dynamic';

/** The organization's speech account used by rooms that transcribe without an AI agent. */
export async function GET(): Promise<Response> {
  return handle(async () => {
    const user = await readerUser();
    return json({ transcription: await transcriptionSettings(db(), user) });
  });
}

export async function PUT(req: Request): Promise<Response> {
  return handle(async () => {
    const user = await writerUser(req);
    const input = await readJson(req, transcriptionSettingsInput);
    return json({
      transcription: await setTranscriptionSettings(db(), user, input, clientIp(req)),
    });
  });
}
