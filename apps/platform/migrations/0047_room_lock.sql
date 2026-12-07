-- A locked room keeps the current meeting private: no new participant joins until a moderator
-- unlocks it. The organizer and admins keep their access.
alter table rooms add column locked boolean not null default false;
