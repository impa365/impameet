import type { z } from 'zod';
import { SPEECH_CATALOG, type SpeechProvider, isSpeechProvider } from '@/lib/providers';
import { audit } from '../audit';
import type { SessionUser } from '../auth/session';
import type { Sql } from '../db';
import { badRequest, notFound } from '../errors';
import { integrationSecret, speechIntegrationKind } from '../integrations/service';
import { workerTranslationProviders } from '../translation/providers';
import type { transcriptionSettingsInput } from '../validation';

export interface TranscriptionSettings {
  integrationId: string | null;
  model: string | null;
  provider: SpeechProvider | null;
  models: string[];
}

export interface SpeechIntegration {
  id: string;
  name: string;
  kind: SpeechProvider;
}

/** The organization's speech accounts, for the admin picker. */
export async function speechIntegrations(sql: Sql, tenantId: string): Promise<SpeechIntegration[]> {
  const rows = await sql<{ id: string; name: string; kind: string }[]>`
    select id, name, kind from integrations where tenant_id = ${tenantId} order by kind, name`;
  return rows
    .filter((row): row is SpeechIntegration => isSpeechProvider(row.kind))
    .map((row) => ({ id: row.id, name: row.name, kind: row.kind }));
}

export async function transcriptionSettings(
  sql: Sql,
  user: SessionUser,
): Promise<TranscriptionSettings & { integrations: SpeechIntegration[] }> {
  const { requirePermission } = await import('../rbac/service');
  await requirePermission(sql, user, 'integrations.manage');
  const [row] = await sql<{ integrationId: string | null; model: string | null }[]>`
    select transcription_integration_id as "integrationId", transcription_model as model
    from tenants where id = ${user.tenantId}`;
  const integrations = await speechIntegrations(sql, user.tenantId);
  const chosen = integrations.find((i) => i.id === row?.integrationId);
  return {
    integrationId: chosen?.id ?? null,
    model: chosen ? (row?.model ?? null) : null,
    provider: chosen?.kind ?? null,
    models: chosen ? [...SPEECH_CATALOG[chosen.kind].sttModels] : [],
    integrations,
  };
}

/** Saves the organization's transcription account; nulls turn transcription off. */
export async function setTranscriptionSettings(
  sql: Sql,
  actor: SessionUser,
  input: z.infer<typeof transcriptionSettingsInput>,
  ip: string | null,
): Promise<TranscriptionSettings & { integrations: SpeechIntegration[] }> {
  const { requirePermission } = await import('../rbac/service');
  await requirePermission(sql, actor, 'integrations.manage');
  if (input.integrationId === null || input.model === null) {
    await sql`
      update tenants
      set transcription_integration_id = null, transcription_model = null
      where id = ${actor.tenantId}`;
  } else {
    const kind = await speechIntegrationKind(sql, actor.tenantId, input.integrationId).catch(() => null);
    if (!kind) throw notFound('Integração de voz não encontrada');
    if (!(SPEECH_CATALOG[kind].sttModels as readonly string[]).includes(input.model)) {
      throw badRequest('Modelo de transcrição inválido para este provedor');
    }
    await sql`
      update tenants
      set transcription_integration_id = ${input.integrationId}, transcription_model = ${input.model}
      where id = ${actor.tenantId}`;
  }
  await audit(sql, {
    tenantId: actor.tenantId,
    actorId: actor.id,
    action: 'tenant.transcription',
    meta: { integrationId: input.integrationId, model: input.model },
    ip,
  });
  return transcriptionSettings(sql, actor);
}

export interface WorkerTranscription {
  stt: { provider: SpeechProvider; apiKey: string };
  sttModel: string;
  translationProviders: Awaited<ReturnType<typeof workerTranslationProviders>>;
}

/**
 * What the captions worker needs for a room that has no agent: the organization's speech account
 * and, when the platform configured them, the Google/Azure translation providers.
 */
export async function transcriptionForWorker(
  sql: Sql,
  key: Buffer | null,
  livekitRoom: string,
): Promise<WorkerTranscription | null> {
  if (!key) return null;
  const dot = livekitRoom.indexOf('.');
  if (dot <= 0) return null;
  const tenantId = livekitRoom.slice(0, dot);
  const slug = livekitRoom.slice(dot + 1).split('~')[0];
  if (!slug) return null;
  const [row] = await sql<
    {
      integrationId: string | null;
      model: string | null;
      tenantStatus: string;
      roomId: string | null;
    }[]
  >`
    select t.transcription_integration_id as "integrationId", t.transcription_model as model,
           t.status as "tenantStatus",
           (select r.id from rooms r where r.tenant_id = t.id and r.slug = ${slug}) as "roomId"
    from tenants t where t.id = ${tenantId}`;
  if (!row || row.tenantStatus !== 'active' || !row.roomId || !row.integrationId || !row.model) {
    return null;
  }
  const provider = await speechIntegrationKind(sql, tenantId, row.integrationId).catch(() => null);
  if (!provider) return null;
  const secret = await integrationSecret(sql, key, tenantId, row.integrationId);
  return {
    stt: { provider, apiKey: secret.apiKey },
    sttModel: row.model,
    translationProviders: await workerTranslationProviders(sql, key),
  };
}
