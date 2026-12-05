-- Optional catalogue of Fish voices for live dubbing. Empty is valid: the worker then uses
-- the voices already configured on the room's AI agent. Any number of voices is allowed.
create table translation_voices (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  name text not null,
  voice_id text not null,
  languages text[] not null default '{}'::text[],
  is_default boolean not null default false,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  unique (tenant_id, voice_id)
);

create index translation_voices_tenant_position_idx
  on translation_voices (tenant_id, position);

comment on table translation_voices is
  'Optional Fish voice catalogue for live dubbing; an empty catalogue uses the agent voices.';
comment on column translation_voices.languages is
  'Target languages this voice can speak, e.g. {pt,en,es}.';
comment on column translation_voices.is_default is
  'Prefer this voice for its languages when assigning a speaker voice.';
