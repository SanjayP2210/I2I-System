import { useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { createColumnHelper } from '@tanstack/react-table';
import { CHANNELS, MESSAGE_PURPOSES, MESSAGE_STATUSES, MessageStatus } from '@erp/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDateTime } from '@/lib/format';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { RefSelect } from '@/components/RefSelect';
import { SaveError } from '@/components/form';
import { Badge, Button, Card, cn, Field, PageHeader } from '@/components/ui';
import { canRetry, Message, Template } from './communicationForm';

const TABS = [['/admin/communication', 'Message log', 'sys.message.view'], ['/admin/communication/bulk', 'Bulk messages', 'sys.bulk_message.view'], ['/admin/communication/templates', 'Templates', 'sys.message_template.view']] as const;
/** The three Communication pages. */
export function CommunicationTabs() {
  const { user } = useAuth();
  return (
    <nav aria-label="Communication" className="mb-4 flex gap-2 border-b text-sm">
      {TABS.filter(([, , p]) => can(user, p)).map(([to, label]) => <NavLink key={to} to={to} end={to === '/admin/communication'} className={({ isActive }) => cn('px-3 py-2', isActive ? 'border-b-2 border-primary font-medium' : 'text-muted-foreground')}>{label}</NavLink>)}
    </nav>
  );
}

const TONE: Record<MessageStatus, 'success' | 'danger' | 'warning' | 'neutral'> = { SENT: 'success', FAILED: 'danger', QUEUED: 'warning', CANCELLED: 'neutral' };
const FILTERS: FilterDef[] = [{ key: 'status', label: 'Status', options: Object.entries(MESSAGE_STATUSES) }, { key: 'channel', label: 'Channel', options: Object.entries(CHANNELS) }];
const col = createColumnHelper<Message>();
type Ref = { id: string; code: string; name: string };

/** /admin/communication: every email and SMS of the branch with its status, one message to a party, and retry of a failed one (5g). */
export default function MessageLog() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const list = useServerList<Message>('messages', '/communication/messages', ['status', 'channel', 'bulkId', 'partyId', 'from', 'to']);
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [partyId, setPartyId] = useState<string | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ['messages'] });
  const send = useMutation({ mutationFn: () => api<Message>('/communication/messages', { method: 'POST', json: { templateId, partyId } }), onSuccess: async () => { setPartyId(null); await refresh(); } });
  const retry = useMutation({ mutationFn: (m: Message) => api<Message>(`/communication/messages/${m.id}/retry`, { method: 'POST', json: { rowVersion: m.rowVersion } }), onSuccess: refresh });
  const columns = [
    col.accessor('createdAt', { header: 'Queued at', cell: (c) => formatDateTime(c.getValue()) }),
    col.accessor('channel', { header: 'Channel', cell: (c) => `${CHANNELS[c.getValue()]}${c.row.original.purpose === 'PROMOTIONAL' ? `, ${MESSAGE_PURPOSES.PROMOTIONAL.toLowerCase()}` : ''}` }),
    col.accessor((r) => r.party?.name ?? '—', { id: 'party', header: 'Party' }),
    col.accessor('address', { header: 'To' }),
    col.accessor((r) => r.subject ?? r.body.slice(0, 60), { id: 'text', header: 'Message' }),
    col.display({ id: 'source', header: 'From', cell: (c) => { const { bulk, template } = c.row.original; return bulk ? <Link className="underline" to={`/admin/communication/bulk/${bulk.id}`}>{bulk.docNo}</Link> : template?.name ?? '—'; } }),
    col.accessor('status', { header: 'Status', cell: (c) => <span title={c.row.original.error ?? undefined}><Badge tone={TONE[c.getValue()]}>{MESSAGE_STATUSES[c.getValue()]}</Badge>{c.row.original.error && <span className="ml-2 text-xs text-muted-foreground">{c.row.original.error}</span>}</span> }),
    col.display({ id: 'retry', header: '', cell: (c) => canRetry(user, c.row.original) && <Button size="sm" variant="secondary" disabled={retry.isPending} onClick={() => retry.mutate(c.row.original)}>Send again</Button> }),
  ];
  return (
    <>
      <PageHeader title="Communication" description="Emails and SMS sent from this branch, with templates and bulk messages" />
      <CommunicationTabs />
      {can(user, 'sys.message.create') && (
        <Card className="mb-3 space-y-2">
          <form className="grid items-end gap-3 sm:grid-cols-5" onSubmit={(e) => { e.preventDefault(); send.mutate(); }}>
            <Field label="Template" htmlFor="templateId" className="sm:col-span-2"><RefSelect<Template> id="templateId" endpoint="/communication/templates" filter={{ isActive: 'true' }} value={templateId} onChange={setTemplateId} label={(t) => `${t.name} (${CHANNELS[t.channel]})`} /></Field>
            <Field label="To" htmlFor="partyId" className="sm:col-span-2"><RefSelect<Ref> id="partyId" endpoint="/masters/parties" filter={{ usable: 'true' }} searchable value={partyId} onChange={setPartyId} label={(p) => `${p.code} · ${p.name}`} /></Field>
            <Button type="submit" size="sm" disabled={!templateId || !partyId || send.isPending}>Send message</Button>
          </form>
          <SaveError error={send.error ?? retry.error} />
        </Card>
      )}
      <ListTools list={list} filters={FILTERS} exportPermission="sys.message.export" savedFilters={false} searchPlaceholder="Search party, address, subject, template or bulk number" />
      <DataTable columns={columns} rows={list.query.data?.items ?? []} total={list.query.data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} empty="No messages sent from this branch yet." />
    </>
  );
}
