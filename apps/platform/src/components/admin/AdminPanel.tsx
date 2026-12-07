'use client';

import type { Branding } from '@/server/tenants/repo';
import { AgentsTab } from './AgentsTab';
import { AuditTab } from './AuditTab';
import { MailTab } from './MailTab';
import { SecurityTab } from './SecurityTab';
import { StorageTab } from './StorageTab';
import { StreamingTab } from './StreamingTab';
import { BrandingTab } from './BrandingTab';
import { DomainsTab } from './DomainsTab';
import { IntegrationsTab } from './IntegrationsTab';
import { KnowledgeTab } from './KnowledgeTab';
import { LiveTab } from './LiveTab';
import { RolesTab } from './RolesTab';
import { TranslationTab } from './TranslationTab';
import { TranscriptionTab } from './TranscriptionTab';
import type { AdminTab } from './tabs';
import { UsersTab } from './UsersTab';

/** One administration section; the shell's side navigation picks which. */
export function AdminPanel(props: {
  tab: AdminTab;
  role: string;
  permissions: readonly string[];
  selfId: string;
  branding: Branding;
}) {
  const { tab } = props;
  return (
    <>
      {tab === 'agents' && <AgentsTab />}
      {tab === 'translation' && <TranslationTab />}
      {tab === 'transcription' && <TranscriptionTab />}
      {tab === 'knowledge' && <KnowledgeTab />}
      {tab === 'integrations' && <IntegrationsTab />}
      {tab === 'users' && <UsersTab role={props.role} selfId={props.selfId} />}
      {tab === 'roles' && <RolesTab />}
      {tab === 'live' && <LiveTab />}
      {tab === 'branding' && <BrandingTab initial={props.branding} />}
      {tab === 'domains' && <DomainsTab />}
      {tab === 'email' && <MailTab />}
      {tab === 'storage' && <StorageTab />}
      {tab === 'streaming' && <StreamingTab />}
      {tab === 'security' && <SecurityTab />}
      {tab === 'audit' && <AuditTab />}
    </>
  );
}
