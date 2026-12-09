-- Producer-uploaded studio media (playout videos). The bytes live in the recordings volume;
-- the database keeps the metadata and a signed URL is used by the browser and by Egress.
create table studio_media (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references tenants(id) on delete cascade,
  room_id     uuid not null references rooms(id) on delete cascade,
  created_by  uuid references users(id) on delete set null,
  name        text not null,
  mime        text not null check (mime in ('video/mp4', 'video/webm')),
  bytes       bigint not null,
  file_name   text not null,
  created_at  timestamptz not null default now()
);

create index studio_media_room_idx on studio_media (room_id, created_at desc);

comment on table studio_media is 'Playout videos uploaded by a studio producer.';
