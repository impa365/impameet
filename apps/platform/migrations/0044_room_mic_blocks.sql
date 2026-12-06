-- A mic can be locked by a moderator until another moderator releases it. Signed-in people are
-- blocked by user id (so it survives a reconnect); guests by their identity for this meeting.
create table room_mic_blocks (
  room_id    uuid not null references rooms (id) on delete cascade,
  user_id    uuid references users (id) on delete cascade,
  identity   text,
  blocked_by uuid references users (id) on delete set null,
  created_at timestamptz not null default now(),
  check ((user_id is not null) <> (identity is not null))
);

create unique index room_mic_blocks_user on room_mic_blocks (room_id, user_id)
  where user_id is not null;
create unique index room_mic_blocks_identity on room_mic_blocks (room_id, identity)
  where identity is not null;
