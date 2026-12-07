-- Transcription is its own feature: a room can transcribe with the organization's speech account
-- without dispatching a voice assistant. The room's own agent still wins when it has one.
alter table tenants
  add column transcription_integration_id uuid references integrations(id) on delete set null,
  add column transcription_model text
    check (transcription_model is null or char_length(transcription_model) between 1 and 100);
