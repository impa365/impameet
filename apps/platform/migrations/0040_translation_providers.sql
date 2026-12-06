-- Google and Azure translation engines are configured once for the whole platform by a
-- super admin. The credentials are sealed with the server encryption key; the config holds
-- only what the panel may show (project/e-mail, region and the voice per language).
create table platform_translation_providers (
  engine         text primary key check (engine in ('google', 'azure')),
  secret_sealed  text not null,
  secret_hint    text not null,
  config         jsonb not null default '{}'::jsonb,
  last_tested_at timestamptz,
  last_test_ok   boolean,
  last_test_error text,
  updated_by     uuid references users(id) on delete set null,
  updated_at     timestamptz not null default now()
);

comment on table platform_translation_providers is
  'Platform-wide Google/Azure credentials for live translation and dubbing.';
comment on column platform_translation_providers.secret_sealed is
  'Google: the service account JSON. Azure: the Speech/Translator key.';
comment on column platform_translation_providers.config is
  'Non-secret settings: projectId/clientEmail (Google), region (Azure) and voices per language.';
