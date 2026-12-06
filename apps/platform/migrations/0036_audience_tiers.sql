-- Audience levels: who may write in the main chat and who may publish audio/video/screen.
-- The defaults keep every existing room exactly as it was (everyone can do both).
alter table rooms
  add column chat_policy text not null default 'everyone'
    check (chat_policy in ('everyone', 'members', 'speakers', 'moderators', 'off')),
  add column publish_policy text not null default 'everyone'
    check (publish_policy in ('everyone', 'speakers', 'moderators', 'off'));

-- A public class: guests watch and read; signed-in members write; only speakers publish.
-- The wizard will set these values, but a room can always be changed one by one.
comment on column rooms.chat_policy is
  'Who may send chat messages: everyone, members, speakers, moderators or off.';
comment on column rooms.publish_policy is
  'Who may publish microphone/camera/screen: everyone, speakers, moderators or off.';
