-- Granular room media controls and image attachments in the chat.
alter table rooms
  add column allow_audio boolean not null default true,
  add column allow_video boolean not null default true,
  add column allow_screen boolean not null default true,
  add column chat_images boolean not null default true;

comment on column rooms.allow_audio is 'Global microphone switch; tier policy still applies.';
comment on column rooms.allow_video is 'Global camera switch; tier policy still applies.';
comment on column rooms.allow_screen is 'Global screen-share switch; tier policy still applies.';
comment on column rooms.chat_images is 'Allow image attachments in the in-call chat.';

create table chat_images (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  room_id uuid not null references rooms(id) on delete cascade,
  created_by text not null,
  mime text not null check (mime in ('image/jpeg', 'image/png', 'image/webp')),
  bytes integer not null check (bytes > 0 and bytes <= 3 * 1024 * 1024),
  data bytea not null,
  created_at timestamptz not null default now()
);

create index chat_images_room_idx on chat_images (room_id, created_at);
