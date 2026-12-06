import { createSign } from 'node:crypto';
import { DEFAULT_ENGINE_VOICES, type EngineAvailability, type TranslationLanguage } from '@/lib/translation';
import { audit } from '../audit';
import type { SessionUser } from '../auth/session';
import type { Sql } from '../db';
import { badRequest } from '../errors';
import { openSecret, sealSecret, secretHint } from '../security/secrets';
import { assertSuperadmin } from '../superadmin/service';

export type ProviderEngine = 'google' | 'azure';

export interface TranslationProviderView {
  engine: ProviderEngine;
  configured: boolean;
  /** Only ever the last characters of a key; Google shows the service account e-mail. */
  hint: string | null;
  projectId: string | null;
  clientEmail: string | null;
  region: string | null;
  voices: Record<TranslationLanguage, string>;
  lastTestedAt: Date | null;
  lastTestOk: boolean | null;
  lastTestError: string | null;
  updatedAt: Date | null;
}

export interface ProviderDeps {
  sql: Sql;
  /** Null without an encryption key: then no credential can be stored or read. */
  key: Buffer | null;
  fetch?: typeof fetch;
}

interface ProviderRow {
  engine: ProviderEngine;
  sealed: string;
  hint: string;
  config: unknown;
  lastTestedAt: Date | null;
  lastTestOk: boolean | null;
  lastTestError: string | null;
  updatedAt: Date;
}

export interface GoogleProviderInput {
  engine: 'google';
  serviceAccount?: string;
  voices?: Partial<Record<TranslationLanguage, string>>;
}

export interface AzureProviderInput {
  engine: 'azure';
  key?: string;
  region?: string;
  voices?: Partial<Record<TranslationLanguage, string>>;
}

export type ProviderInput = GoogleProviderInput | AzureProviderInput;

export interface WorkerTranslationProviders {
  google: {
    voices: Record<TranslationLanguage, string>;
  } | null;
  azure: {
    key: string;
    region: string;
    voices: Record<TranslationLanguage, string>;
  } | null;
}

const AAD = (engine: ProviderEngine) => `translation:platform:${engine}`;
const LANGUAGES: TranslationLanguage[] = ['pt', 'en', 'es'];
const TIMEOUT_MS = 15_000;
const REGION = /^[a-z0-9-]{2,40}$/;

function needKey(deps: Pick<ProviderDeps, 'key'>): Buffer {
  if (!deps.key) {
    throw badRequest(
      'Configure a chave de criptografia do servidor (ENCRYPTION_KEY) para guardar credenciais',
    );
  }
  return deps.key;
}

function cleanVoices(engine: ProviderEngine, raw: unknown): Record<TranslationLanguage, string> {
  const defaults = DEFAULT_ENGINE_VOICES[engine];
  const values: Record<TranslationLanguage, string> = { ...defaults };
  if (typeof raw !== 'object' || raw === null) return values;
  for (const language of LANGUAGES) {
    const value = (raw as Record<string, unknown>)[language];
    if (typeof value === 'string' && value.trim()) values[language] = value.trim().slice(0, 100);
  }
  return values;
}

function configOf(raw: unknown): Record<string, unknown> {
  return typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
}

function view(engine: ProviderEngine, row: ProviderRow | undefined): TranslationProviderView {
  const config = configOf(row?.config);
  return {
    engine,
    configured: Boolean(row),
    hint: row?.hint ?? null,
    projectId: typeof config.projectId === 'string' ? config.projectId : null,
    clientEmail: typeof config.clientEmail === 'string' ? config.clientEmail : null,
    region: typeof config.region === 'string' ? config.region : null,
    voices: cleanVoices(engine, config.voices),
    lastTestedAt: row?.lastTestedAt ?? null,
    lastTestOk: row?.lastTestOk ?? null,
    lastTestError: row?.lastTestError ?? null,
    updatedAt: row?.updatedAt ?? null,
  };
}

async function rows(sql: Sql): Promise<ProviderRow[]> {
  return sql<ProviderRow[]>`
    select engine, secret_sealed as sealed, secret_hint as hint, config,
           last_tested_at as "lastTestedAt", last_test_ok as "lastTestOk",
           last_test_error as "lastTestError", updated_at as "updatedAt"
    from platform_translation_providers`;
}

export async function getTranslationProviders(
  sql: Sql,
  actor: SessionUser | null,
): Promise<TranslationProviderView[]> {
  assertSuperadmin(actor);
  const found = await rows(sql);
  return (['google', 'azure'] as const).map((engine) =>
    view(
      engine,
      found.find((row) => row.engine === engine),
    ),
  );
}

function parseServiceAccount(raw: string): {
  sealed: string;
  projectId: string | null;
  clientEmail: string;
} {
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    throw badRequest('O JSON da service account do Google é inválido');
  }
  const email = data.client_email;
  const privateKey = data.private_key;
  const tokenUri = data.token_uri;
  if (
    data.type !== 'service_account' ||
    typeof email !== 'string' ||
    !email.includes('@') ||
    typeof privateKey !== 'string' ||
    !privateKey.includes('PRIVATE KEY') ||
    (tokenUri !== undefined && typeof tokenUri !== 'string')
  ) {
    throw badRequest('O JSON não é uma service account válida do Google Cloud');
  }
  return {
    sealed: JSON.stringify(data),
    projectId: typeof data.project_id === 'string' ? data.project_id : null,
    clientEmail: email,
  };
}

export async function saveTranslationProvider(
  deps: ProviderDeps,
  actor: SessionUser | null,
  input: ProviderInput,
  ip: string | null,
): Promise<TranslationProviderView> {
  assertSuperadmin(actor);
  const key = needKey(deps);
  const found = await rows(deps.sql);
  const current = found.find((row) => row.engine === input.engine);
  let sealed: string;
  let hint: string;
  let config: Record<string, unknown>;
  let action: string;

  if (input.engine === 'google') {
    if (!input.serviceAccount?.trim() && !current) {
      throw badRequest('Informe o JSON da service account do Google');
    }
    if (input.serviceAccount?.trim()) {
      const parsed = parseServiceAccount(input.serviceAccount.trim());
      sealed = sealSecret(key, parsed.sealed, AAD('google'));
      hint = parsed.clientEmail;
      config = {
        projectId: parsed.projectId,
        clientEmail: parsed.clientEmail,
        voices: cleanVoices('google', input.voices ?? configOf(current?.config).voices),
      };
    } else {
      sealed = current!.sealed;
      hint = current!.hint;
      config = {
        ...configOf(current!.config),
        voices: cleanVoices('google', input.voices ?? configOf(current!.config).voices),
      };
    }
    action = 'platform.translation.google_saved';
  } else {
    const region = (input.region ?? (configOf(current?.config).region as string | undefined) ?? '')
      .trim()
      .toLowerCase();
    if (!REGION.test(region)) throw badRequest('Informe a região do Azure (ex.: brazilsouth)');
    if (!input.key?.trim() && !current) throw badRequest('Informe a chave do Azure');
    if (input.key?.trim()) {
      sealed = sealSecret(key, input.key.trim(), AAD('azure'));
      hint = secretHint(input.key.trim());
    } else {
      sealed = current!.sealed;
      hint = current!.hint;
    }
    config = {
      region,
      voices: cleanVoices('azure', input.voices ?? configOf(current?.config).voices),
    };
    action = 'platform.translation.azure_saved';
  }

  await deps.sql`
    insert into platform_translation_providers
      (engine, secret_sealed, secret_hint, config, last_tested_at, last_test_ok, last_test_error, updated_by)
    values (${input.engine}, ${sealed}, ${hint}, ${deps.sql.json(config)}::jsonb, null, null, null, ${actor.id})
    on conflict (engine) do update set
      secret_sealed = excluded.secret_sealed,
      secret_hint = excluded.secret_hint,
      config = excluded.config,
      last_tested_at = null,
      last_test_ok = null,
      last_test_error = null,
      updated_by = excluded.updated_by,
      updated_at = now()`;
  await audit(deps.sql, {
    tenantId: actor.tenantId,
    actorId: actor.id,
    action,
    target: input.engine,
    meta: { secretChanged: Boolean(input.engine === 'google' ? input.serviceAccount : input.key) },
    ip,
  });
  return view(
    input.engine,
    (await rows(deps.sql)).find((row) => row.engine === input.engine),
  );
}

interface GoogleServiceAccount {
  client_email: string;
  private_key: string;
  token_uri: string;
}

function googleAccount(sealed: string): GoogleServiceAccount {
  const data = JSON.parse(sealed) as Record<string, unknown>;
  const email = data.client_email;
  const privateKey = data.private_key;
  const tokenUri = data.token_uri;
  if (typeof email !== 'string' || typeof privateKey !== 'string') {
    throw new Error('service account incompleta');
  }
  return {
    client_email: email,
    private_key: privateKey,
    token_uri: typeof tokenUri === 'string' ? tokenUri : 'https://oauth2.googleapis.com/token',
  };
}

function base64url(value: string | Buffer): string {
  return Buffer.from(value).toString('base64url');
}

/** A short-lived OAuth token for a Google service account (JWT bearer flow). */
async function googleToken(fetchImpl: typeof fetch, account: GoogleServiceAccount): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = base64url(
    JSON.stringify({
      iss: account.client_email,
      scope: 'https://www.googleapis.com/auth/cloud-platform',
      aud: account.token_uri,
      iat: now,
      exp: now + 3600,
    }),
  );
  const signature = createSign('RSA-SHA256').update(`${header}.${claims}`).sign(account.private_key);
  const assertion = `${header}.${claims}.${base64url(signature)}`;
  const res = await fetchImpl(account.token_uri, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const body = (await res.json().catch(() => null)) as { access_token?: string; error?: string } | null;
  if (!res.ok || !body?.access_token) {
    throw new Error(`O Google recusou a service account${body?.error ? `: ${body.error}` : ''}`);
  }
  return body.access_token;
}

function providerError(status: number): string {
  if (status === 401 || status === 403) return 'O provedor recusou as credenciais';
  if (status === 429) return 'O provedor limitou as requisições (429)';
  return `O provedor respondeu com erro ${status}`;
}

export async function testTranslationProvider(
  deps: ProviderDeps,
  actor: SessionUser | null,
  engine: ProviderEngine,
): Promise<{ ok: boolean; error: string | null }> {
  assertSuperadmin(actor);
  const key = needKey(deps);
  const row = (await rows(deps.sql)).find((item) => item.engine === engine);
  if (!row) throw badRequest('Configure o provedor antes de testar');
  const fetchImpl = deps.fetch ?? fetch;
  const secret = openSecret(key, row.sealed, AAD(engine));
  const config = configOf(row.config);
  let ok = false;
  let error: string | null = null;
  try {
    if (engine === 'google') {
      const token = await googleToken(fetchImpl, googleAccount(secret));
      const res = await fetchImpl('https://translation.googleapis.com/language/translate/v2', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ q: 'olá', target: 'en', format: 'text' }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(providerError(res.status));
      const body = (await res.json().catch(() => null)) as {
        data?: { translations?: { translatedText?: string }[] };
      } | null;
      ok = Boolean(body?.data?.translations?.[0]?.translatedText);
      if (!ok) {
        error = 'O Google respondeu sem tradução';
      } else {
        const tts = await fetchImpl('https://texttospeech.googleapis.com/v1/text:synthesize', {
          method: 'POST',
          headers: {
            authorization: `Bearer ${token}`,
            'content-type': 'application/json',
          },
          body: JSON.stringify({
            input: { text: 'olá' },
            voice: { languageCode: 'pt-BR', name: cleanVoices('google', config.voices).pt },
            audioConfig: { audioEncoding: 'LINEAR16', sampleRateHertz: 24_000 },
          }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        if (!tts.ok) throw new Error(providerError(tts.status));
        const ttsBody = (await tts.json().catch(() => null)) as { audioContent?: string } | null;
        if (!ttsBody?.audioContent) {
          ok = false;
          error = 'O Google respondeu sem áudio';
        }
      }
    } else {
      const region = typeof config.region === 'string' ? config.region : '';
      if (!REGION.test(region)) throw new Error('Região do Azure ausente');
      const res = await fetchImpl(
        'https://api.cognitive.microsofttranslator.com/translate?api-version=3.0&to=en',
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'Ocp-Apim-Subscription-Key': secret,
            'Ocp-Apim-Subscription-Region': region,
          },
          body: JSON.stringify([{ Text: 'olá' }]),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        },
      );
      if (!res.ok) throw new Error(providerError(res.status));
      const body = (await res.json().catch(() => null)) as { translations?: { text?: string }[] }[] | null;
      ok = Boolean(body?.[0]?.translations?.[0]?.text);
      if (!ok) {
        error = 'O Azure respondeu sem tradução';
      } else {
        const voice = cleanVoices('azure', config.voices).pt.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
        const ssml =
          '<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="pt-BR">' +
          `<voice name="${voice}">olá</voice></speak>`;
        const tts = await fetchImpl(`https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`, {
          method: 'POST',
          headers: {
            'Ocp-Apim-Subscription-Key': secret,
            'content-type': 'application/ssml+xml',
            'X-Microsoft-OutputFormat': 'riff-24khz-16bit-mono-pcm',
            'User-Agent': 'impa-meet',
          },
          body: ssml,
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        if (!tts.ok) throw new Error(providerError(tts.status));
        if ((await tts.arrayBuffer()).byteLength === 0) {
          ok = false;
          error = 'O Azure respondeu sem áudio';
        }
      }
    }
  } catch (err) {
    error = err instanceof Error ? err.message.slice(0, 200) : 'Falha ao falar com o provedor';
  }
  await deps.sql`
    update platform_translation_providers
    set last_tested_at = now(), last_test_ok = ${ok}, last_test_error = ${error}
    where engine = ${engine}`;
  return { ok, error };
}

export async function translationEngineAvailability(sql: Sql): Promise<EngineAvailability> {
  const found = await sql<{ engine: ProviderEngine }[]>`
    select engine from platform_translation_providers`;
  return {
    google: found.some((row) => row.engine === 'google'),
    azure: found.some((row) => row.engine === 'azure'),
  };
}

/**
 * A short-lived Google OAuth token minted from the saved service account. The worker asks for
 * this through the internal API, so the service account itself never leaves the platform.
 */
export async function googleAccessToken(deps: ProviderDeps): Promise<string> {
  const key = needKey(deps);
  const row = (await rows(deps.sql)).find((item) => item.engine === 'google');
  if (!row) throw badRequest('O Google ainda não está configurado na plataforma');
  const account = googleAccount(openSecret(key, row.sealed, AAD('google')));
  return googleToken(deps.fetch ?? fetch, account);
}

/**
 * The decrypted provider credentials the voice worker needs. Only served on the internal
 * network, next to the agent's own keys. A malformed row is skipped instead of breaking the
 * agent: the room simply keeps the captions it can produce.
 */
export async function workerTranslationProviders(
  sql: Sql,
  key: Buffer | null,
): Promise<WorkerTranslationProviders> {
  if (!key) return { google: null, azure: null };
  const found = await rows(sql);
  const result: WorkerTranslationProviders = { google: null, azure: null };
  const google = found.find((row) => row.engine === 'google');
  if (google) {
    try {
      const config = configOf(google.config);
      result.google = { voices: cleanVoices('google', config.voices) };
    } catch {
      result.google = null;
    }
  }
  const azure = found.find((row) => row.engine === 'azure');
  if (azure) {
    try {
      const config = configOf(azure.config);
      const region = typeof config.region === 'string' ? config.region : '';
      if (REGION.test(region)) {
        result.azure = {
          key: openSecret(key, azure.sealed, AAD('azure')),
          region,
          voices: cleanVoices('azure', config.voices),
        };
      }
    } catch {
      result.azure = null;
    }
  }
  return result;
}
