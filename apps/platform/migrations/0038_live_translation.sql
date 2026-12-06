-- Live translation for a room: one engine per meeting, with the languages the organizer
-- enables. Each viewer picks the language they want to read/hear; the engine is the room's.
-- Everything defaults off, so existing rooms keep today's behaviour.
alter table rooms
  add column translation_mode text not null default 'off'
    check (translation_mode in ('off', 'captions', 'dubbing', 'both')),
  add column translation_engine text not null default 'fish'
    check (translation_engine in ('fish', 'google', 'azure')),
  add column translation_languages text[] not null default '{}'::text[];

comment on column rooms.translation_mode is
  'Live translation mode: off, captions (text), dubbing (audio) or both.';
comment on column rooms.translation_engine is
  'One translation engine per room: fish, google or azure.';
comment on column rooms.translation_languages is
  'Languages offered to viewers, e.g. {pt,en,es}. Ignored when translation_mode is off.';
