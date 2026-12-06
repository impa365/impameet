-- Each period a room stays open for a meeting is one session: it starts at the first join and
-- ends when the room is empty for ten minutes or when the organizer ends it for everyone.
-- Chat, speech transcripts and meeting reports hang from this row, so the history is one place.

alter table tenants add column require_history boolean not null default false;
alter table rooms add column auto_history boolean not null default false;

create table room_sessions (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references tenants(id) on delete cascade,
  room_id         uuid not null references rooms(id) on delete cascade,
  room_name       text not null,
  started_by      uuid references users(id) on delete set null,
  started_at      timestamptz not null default now(),
  last_activity_at timestamptz not null default now(),
  ended_at        timestamptz,
  ended_reason    text check (ended_reason in ('empty', 'closed')),
  history         boolean not null default false,
  check ((ended_at is null and ended_reason is null)
      or (ended_at is not null and ended_reason is not null))
);

-- A room has at most one open meeting; the next join after it closes starts a new one.
create unique index room_sessions_one_live on room_sessions (room_id) where ended_at is null;
create index room_sessions_tenant_time on room_sessions (tenant_id, started_at desc);

-- Who took part, so members can find the meetings they joined and the history shows the names.
create table room_session_people (
  session_id  uuid not null references room_sessions(id) on delete cascade,
  identity    text not null,
  user_id     uuid references users(id) on delete set null,
  name        text not null,
  joined_at   timestamptz not null default now(),
  primary key (session_id, identity)
);
create index room_session_people_user on room_session_people (user_id);

-- The public chat of a saved meeting. Private messages never reach this table.
create table room_chat_messages (
  id          text not null,
  session_id  uuid not null references room_sessions(id) on delete cascade,
  tenant_id   uuid not null references tenants(id) on delete cascade,
  room_id     uuid not null references rooms(id) on delete cascade,
  identity    text not null,
  user_id     uuid references users(id) on delete set null,
  name        text not null,
  body        text not null check (char_length(body) between 1 and 4000),
  kind        text not null default 'text' check (kind in ('text', 'image')),
  created_at  timestamptz not null default now(),
  deleted_at  timestamptz,
  primary key (session_id, id)
);
create index room_chat_messages_session_time on room_chat_messages (session_id, created_at);
create index room_chat_messages_id on room_chat_messages (id);

-- Transcriptions and minutes now point at the meeting they belong to.
alter table transcripts add column session_id uuid references room_sessions(id) on delete set null;
create index transcripts_session on transcripts (session_id);

alter table meeting_reports add column session_id uuid references room_sessions(id) on delete set null;
create index meeting_reports_session on meeting_reports (session_id);
