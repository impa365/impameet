-- Tool scopes beyond the participant role: reads may be open to members, writes have their own
-- audience, and every MCP tool carries an explicit risk level. Destructive operations stay with
-- moderators and always ask for confirmation.
alter table agent_tools
  add column write_access text not null default 'moderators'
    check (write_access in ('moderators', 'members')),
  add column mcp_tool_policies jsonb not null default '{}'::jsonb;

-- Existing tools keep behaving as before: a tool open to members was open for writes too.
update agent_tools set write_access = 'members' where access = 'members';

comment on column agent_tools.access is 'Who may use read-only operations (GET/consulta).';
comment on column agent_tools.write_access is 'Who may use operations with side effects.';
comment on column agent_tools.mcp_tool_policies is
  'Per MCP tool: read, write or destructive. Unlisted tools default to write.';
