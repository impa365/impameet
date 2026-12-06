-- The AI may mute everyone at once (still never protected people or itself).
alter table agents drop constraint agents_moderation_tools_check;
alter table agents add constraint agents_moderation_tools_check
  check (
    moderation_tools <@
      array['remove', 'mute', 'mute_all', 'lobby', 'camera', 'record']::text[]
  );
