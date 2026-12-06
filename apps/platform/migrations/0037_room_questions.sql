-- Audience questions: the audience can ask without being able to write in the main chat.
-- The production sees pending questions; answered questions can be shown to everyone.

alter table rooms
  add column qa_policy text not null default 'off'
    check (qa_policy in ('off', 'everyone', 'members'));

comment on column rooms.qa_policy is
  'Who may send questions: off, everyone (audience included) or members only.';

create table room_questions (
  id              uuid primary key default gen_random_uuid(),
  room_id         uuid not null references rooms (id) on delete cascade,
  tenant_id       uuid not null references tenants (id) on delete cascade,
  author_identity text not null check (char_length(author_identity) between 1 and 200),
  author_name     text not null check (char_length(author_name) between 1 and 80),
  author_tier     text not null
    check (author_tier in ('audience', 'member', 'speaker', 'moderator')),
  question        text not null check (char_length(question) between 3 and 500),
  status          text not null default 'pending'
    check (status in ('pending', 'answered', 'hidden')),
  answer          text check (answer is null or char_length(answer) between 1 and 1000),
  created_at      timestamptz not null default now(),
  answered_at     timestamptz
);

create index room_questions_room on room_questions (room_id, status, created_at desc);
create index room_questions_tenant on room_questions (tenant_id, created_at desc);
