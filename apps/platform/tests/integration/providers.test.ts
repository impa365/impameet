import { generateKeyPairSync } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { signup } from '@/server/auth/service';
import type { SessionUser } from '@/server/auth/session';
import type { Sql } from '@/server/db';
import { AppError } from '@/server/errors';
import {
  getTranslationProviders,
  googleAccessToken,
  saveTranslationProvider,
  testTranslationProvider,
  translationEngineAvailability,
  workerTranslationProviders,
} from '@/server/translation/providers';
import { type TestSql, freshDatabase } from './db';

let sql: TestSql;
const db = () => sql as unknown as Sql;
const PASSWORD = 'senha-muito-segura';
const KEY = Buffer.alloc(32, 7);

const { privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});
const SERVICE_ACCOUNT = JSON.stringify({
  type: 'service_account',
  project_id: 'impa-translation',
  client_email: 'translation@impa-translation.iam.gserviceaccount.com',
  private_key: privateKey,
  token_uri: 'https://oauth2.googleapis.com/token',
});

async function expectAppError(promise: Promise<unknown>, status: number, message?: RegExp) {
  const err = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(AppError);
  expect((err as AppError).status).toBe(status);
  if (message) expect((err as AppError).message).toMatch(message);
}

async function admin(extra: Partial<SessionUser> = {}): Promise<SessionUser> {
  const { user } = await signup(
    db(),
    {
      organization: 'Tradutores',
      slug: 'tradutores',
      name: 'Admin',
      email: 'admin@tradutores.test',
      password: PASSWORD,
    },
    null,
    'enterprise',
  );
  return { ...user, isSuperadmin: true, ...extra };
}

function fetchMock(
  handler: (url: string, init?: RequestInit) => { status?: number; body?: unknown; text?: string },
): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const { status = 200, body, text } = handler(String(input), init);
    return new Response(text ?? JSON.stringify(body ?? null), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
}

beforeAll(async () => {
  sql = await freshDatabase();
});
afterAll(async () => {
  await sql?.end({ timeout: 5 });
});
beforeEach(async () => {
  await sql`truncate tenants, platform_translation_providers restart identity cascade`;
});

describe('platform translation providers', () => {
  it('saves the Google service account, the Azure key and their voices', async () => {
    const actor = await admin();
    expect(await getTranslationProviders(db(), actor)).toMatchObject([
      { engine: 'google', configured: false },
      { engine: 'azure', configured: false },
    ]);

    const google = await saveTranslationProvider(
      { sql: db(), key: KEY },
      actor,
      {
        engine: 'google',
        serviceAccount: SERVICE_ACCOUNT,
        voices: { en: 'en-US-Wavenet-D' },
      },
      '203.0.113.9',
    );
    expect(google).toMatchObject({
      engine: 'google',
      configured: true,
      projectId: 'impa-translation',
      clientEmail: 'translation@impa-translation.iam.gserviceaccount.com',
      voices: { pt: 'pt-BR-Wavenet-A', en: 'en-US-Wavenet-D', es: 'es-ES-Wavenet-B' },
    });
    expect(await translationEngineAvailability(db())).toEqual({ google: true, azure: false });

    const azure = await saveTranslationProvider(
      { sql: db(), key: KEY },
      actor,
      { engine: 'azure', key: 'azure-key-0123456789', region: 'BrazilSouth', voices: {} },
      null,
    );
    expect(azure).toMatchObject({
      engine: 'azure',
      configured: true,
      region: 'brazilsouth',
      voices: { pt: 'pt-BR-FranciscaNeural', en: 'en-US-AriaNeural', es: 'es-ES-ElviraNeural' },
    });
    expect(await translationEngineAvailability(db())).toEqual({ google: true, azure: true });

    const worker = await workerTranslationProviders(db(), KEY);
    expect(worker.google?.voices.en).toBe('en-US-Wavenet-D');
    expect(worker.azure).toMatchObject({
      key: 'azure-key-0123456789',
      region: 'brazilsouth',
    });
    expect(await workerTranslationProviders(db(), null)).toEqual({ google: null, azure: null });

    const [entry] =
      await sql`select action from audit_log where action = 'platform.translation.google_saved'`;
    expect(entry.action).toBe('platform.translation.google_saved');
  });

  it('keeps the existing secret when only the voices change', async () => {
    const actor = await admin();
    await saveTranslationProvider(
      { sql: db(), key: KEY },
      actor,
      { engine: 'google', serviceAccount: SERVICE_ACCOUNT },
      null,
    );
    const updated = await saveTranslationProvider(
      { sql: db(), key: KEY },
      actor,
      { engine: 'google', voices: { pt: 'pt-BR-Standard-A' } },
      null,
    );
    expect(updated.voices.pt).toBe('pt-BR-Standard-A');
    expect((await workerTranslationProviders(db(), KEY)).google?.voices.pt).toBe('pt-BR-Standard-A');
  });

  it('validates credentials, region and permissions', async () => {
    const actor = await admin();
    await expectAppError(
      saveTranslationProvider(
        { sql: db(), key: KEY },
        actor,
        { engine: 'google', serviceAccount: '{"type":"user"}' },
        null,
      ),
      400,
      /service account/,
    );
    await expectAppError(
      saveTranslationProvider(
        { sql: db(), key: KEY },
        actor,
        { engine: 'azure', key: 'azure-key-0123456789' },
        null,
      ),
      400,
      /região/,
    );
    await expectAppError(
      saveTranslationProvider(
        { sql: db(), key: KEY },
        actor,
        { engine: 'azure', region: 'brazilsouth' },
        null,
      ),
      400,
      /chave/,
    );
    await expectAppError(
      saveTranslationProvider(
        { sql: db(), key: null },
        actor,
        { engine: 'google', serviceAccount: SERVICE_ACCOUNT },
        null,
      ),
      400,
      /criptografia/,
    );
    await expectAppError(
      saveTranslationProvider(
        { sql: db(), key: KEY },
        { ...actor, isSuperadmin: false },
        { engine: 'azure', key: 'azure-key-0123456789', region: 'brazilsouth' },
        null,
      ),
      403,
    );
    await expectAppError(getTranslationProviders(db(), null), 403);
  });

  it('mints a Google access token from the service account', async () => {
    const actor = await admin();
    await saveTranslationProvider(
      { sql: db(), key: KEY },
      actor,
      { engine: 'google', serviceAccount: SERVICE_ACCOUNT },
      null,
    );
    const token = await googleAccessToken({
      sql: db(),
      key: KEY,
      fetch: fetchMock((url) => {
        expect(url).toBe('https://oauth2.googleapis.com/token');
        return { body: { access_token: 'google-access-token' } };
      }),
    });
    expect(token).toBe('google-access-token');
  });

  it('tests Google and Azure with one short translation', async () => {
    const actor = await admin();
    await saveTranslationProvider(
      { sql: db(), key: KEY },
      actor,
      { engine: 'google', serviceAccount: SERVICE_ACCOUNT },
      null,
    );
    await expectAppError(testTranslationProvider({ sql: db(), key: KEY }, actor, 'azure'), 400, /provedor/);
    await saveTranslationProvider(
      { sql: db(), key: KEY },
      actor,
      { engine: 'azure', key: 'azure-key-0123456789', region: 'brazilsouth' },
      null,
    );

    const ok = fetchMock((url) => {
      if (url.includes('oauth2.googleapis.com')) return { body: { access_token: 'token' } };
      if (url.includes('texttospeech.googleapis.com')) return { body: { audioContent: 'AAAA' } };
      if (url.includes('translation.googleapis.com')) {
        return { body: { data: { translations: [{ translatedText: 'hello' }] } } };
      }
      if (url.includes('tts.speech.microsoft.com')) return { text: 'RIFF....' };
      return { body: [{ translations: [{ text: 'hello' }] }] };
    });
    expect(await testTranslationProvider({ sql: db(), key: KEY, fetch: ok }, actor, 'google')).toEqual({
      ok: true,
      error: null,
    });
    expect(await testTranslationProvider({ sql: db(), key: KEY, fetch: ok }, actor, 'azure')).toEqual({
      ok: true,
      error: null,
    });

    const denied = fetchMock(() => ({ status: 401, body: { error: 'denied' } }));
    expect(
      await testTranslationProvider({ sql: db(), key: KEY, fetch: denied }, actor, 'google'),
    ).toMatchObject({ ok: false });
    expect(
      await testTranslationProvider({ sql: db(), key: KEY, fetch: denied }, actor, 'azure'),
    ).toMatchObject({ ok: false, error: /credenciais/ });
  });
});
