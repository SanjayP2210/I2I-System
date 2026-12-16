import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createColumnHelper } from '@tanstack/react-table';
import { Plus } from 'lucide-react';
import { BULK_STATUS_LABEL, BULK_STATUSES, CHANNELS, MESSAGE_PURPOSES } from '@erp/shared';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatDateTime } from '@/lib/format';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { RefSelect } from '@/components/RefSelect';
import { SaveError } from '@/components/form';
import { Alert, Button, Card, Field, Input, Loading, PageHeader, Select } from '@/components/ui';
import { Info } from '../production/productionUi';
import { DocStatusBadge } from '../stores/storesUi';
import { ActionBar } from '../quality/ActionBar';
import { FLOW_ACT_LABEL, flowActions, flowEditable } from '../service/aftersalesForm';
import { CommunicationTabs } from './MessageLog';
import { Audience, BulkForm, BulkMessage, bulkPayload, emptyBulk, Preview, progressText, Template } from './communicationForm';

const API = '/communication/bulk';
const PATH = '/admin/communication/bulk';
const PERM = 'sys.bulk_message';
const PARTY_TYPE = { CUSTOMER: 'Customers', VENDOR: 'Vendors', ALL: 'Customers and vendors' } as const;
type Ref = { id: string; code: string; name: string };
const today = () => new Date().toISOString().slice(0, 10);
const FILTERS: FilterDef[] = [{ key: 'status', label: 'Status', options: BULK_STATUSES.map((s) => [s, BULK_STATUS_LABEL[s]] as const) }, { key: 'channel', label: 'Channel', options: Object.entries(CHANNELS) }];
const col = createColumnHelper<BulkMessage>();

/** /admin/communication/bulk: the branch's bulk emails and SMS for the year (5g). */
export function BulkList() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const list = useServerList<BulkMessage>('bulk-messages', API, ['status', 'channel', 'from', 'to']);
  const columns = [
    col.accessor('docNo', { header: 'Number', cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span> }), col.accessor('docDate', { header: 'Date', cell: (c) => formatDate(c.getValue()) }), col.accessor('channel', { header: 'Channel', cell: (c) => CHANNELS[c.getValue()] }),
    col.accessor((r) => r.template.name, { id: 'template', header: 'Template' }), col.accessor('subject', { header: 'Subject', cell: (c) => c.getValue() ?? '—' }), col.accessor('recipientCount', { header: 'Recipients', meta: { align: 'right' } }),
    col.accessor('enteredByName', { header: 'Created by', cell: (c) => c.getValue() ?? '—' }), col.accessor('status', { header: 'Status', cell: (c) => <DocStatusBadge status={c.getValue()} labels={BULK_STATUS_LABEL} /> }),
  ];
  return (
    <>
      <PageHeader title="Bulk Messages" description="One template to many parties, sent after another user approves it" actions={can(user, `${PERM}.create`) && <Link to={`${PATH}/new`}><Button><Plus className="h-4 w-4" /> New bulk message</Button></Link>} />
      <CommunicationTabs />
      <ListTools list={list} filters={FILTERS} exportPermission={`${PERM}.export`} savedFilters={false} searchPlaceholder="Search number, template or subject" />
      <DataTable columns={columns} rows={list.query.data?.items ?? []} total={list.query.data?.total ?? 0} page={list.page} pageSize={list.pageSize} loading={list.query.isLoading} error={list.query.error}
        onPageChange={list.setPage} onRowClick={(r) => navigate(`${PATH}/${r.id}`)} empty="No bulk messages in this branch and year." />
    </>
  );
}

/** /admin/communication/bulk/new and /:id: template and audience, who it reaches and who it leaves out, then the approval that sends it. */
export function BulkPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const doc = useQuery({ queryKey: ['bulk-message', id], queryFn: () => api<BulkMessage>(`${API}/${id}`), enabled: !!id, refetchInterval: (q) => (q.state.data?.progress?.QUEUED ? 3000 : false) });
  const d = doc.data;
  const editable = !id ? can(user, `${PERM}.create`) : !!d && can(user, `${PERM}.edit`) && flowEditable(d);
  const [f, setF] = useState<BulkForm>(() => emptyBulk(today()));
  useEffect(() => { if (d) setF({ docDate: d.docDate.slice(0, 10), templateId: d.template.id, partyType: d.audience.partyType, stateId: d.audience.stateId ?? null, parties: (d.recipients ?? []).filter((r) => d.audience.partyIds?.includes(r.party.id)).map((r) => r.party), remarks: d.remarks ?? '' }); }, [d]);
  const set = (p: Partial<BulkForm>) => { setF((x) => ({ ...x, ...p })); preview.reset(); };
  const done = async (r: BulkMessage) => { qc.setQueryData(['bulk-message', r.id], r); await qc.invalidateQueries({ queryKey: ['bulk-messages'] }); };
  const preview = useMutation({ mutationFn: () => api<Preview>(`${API}/preview`, { method: 'POST', json: bulkPayload(f) }) });
  const save = useMutation({
    mutationFn: () => api<BulkMessage>(id ? `${API}/${id}` : API, { method: id ? 'PUT' : 'POST', json: { ...bulkPayload(f), ...(id ? { rowVersion: d!.rowVersion } : {}) } }),
    onSuccess: async (r) => { await done(r); if (!id) navigate(`${PATH}/${r.id}`, { replace: true }); },
  });
  if (id && doc.isLoading) return <Loading />;
  if (id && (doc.error || !d)) return <Alert>{errorText(doc.error)}</Alert>;
  const p = preview.data;
  return (
    <>
      <PageHeader title={d ? `Bulk message ${d.docNo}` : 'New bulk message'} description={d ? `${CHANNELS[d.channel]} · ${MESSAGE_PURPOSES[d.purpose]} · ${d.recipientCount} recipients` : 'One template to many parties'} actions={d && <DocStatusBadge status={d.status} labels={BULK_STATUS_LABEL} />} />
      {d && <ActionBar path={API} d={d} available={flowActions(user, PERM, d)} labels={{ ...FLOW_ACT_LABEL, approve: 'Approve and send', cancel: d.status === 'AU' ? 'Stop sending' : 'Cancel' }} onDone={done}
        note={d.status === 'SB' ? `Waiting for ${d.waitingFor ?? 'approval'}; the person who entered it cannot approve it.` : null} />}
      <div className="max-w-4xl space-y-4">
        {d && (
          <>
            <Card className="grid gap-3 text-sm sm:grid-cols-4">
              <Info label="Date">{formatDate(d.docDate)}</Info><Info label="Template">{d.template.name}</Info><Info label="Recipients">{d.recipientCount}{d.skippedCount ? `, ${d.skippedCount} left out` : ''}</Info>
              <Info label="Messages">{d.status === 'AU' || d.progress?.CANCELLED ? <Link className="underline" to={`/admin/communication?bulkId=${d.id}`}>{progressText(d.progress)}</Link> : '—'}</Info>
              <Info label="Entry by">{d.enteredByName ?? '—'}</Info><Info label="Auth by">{d.authByName ? `${d.authByName}, ${formatDateTime(d.authAt)}` : '—'}</Info>{d.reason && <Info label={d.status === 'CN' ? 'Cancelled because' : 'Rejected because'}>{d.reason}</Info>}
            </Card>
            <Card className="space-y-2 text-sm">{d.subject && <div className="font-medium">{d.subject}</div>}<p className="whitespace-pre-wrap">{d.body}</p></Card>
            <Card className="text-sm"><span className="font-medium">Goes to: </span>{(d.recipients ?? []).map((r) => `${r.party.name} (${r.address})`).join(', ')}{d.recipientCount > 200 ? `, and ${d.recipientCount - 200} more` : ''}</Card>
          </>
        )}
        {editable && (
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
            <Card className="grid gap-3 sm:grid-cols-4">
              <Field label="Date" htmlFor="docDate"><Input id="docDate" type="date" required value={f.docDate} onChange={(e) => set({ docDate: e.target.value })} /></Field>
              <Field label="Template" htmlFor="templateId" className="sm:col-span-2"><RefSelect<Template> id="templateId" endpoint="/communication/templates" filter={{ isActive: 'true' }} value={f.templateId} onChange={(v) => set({ templateId: v })} label={(t) => `${t.name} (${CHANNELS[t.channel]})`} /></Field>
              <Field label="Send to" htmlFor="partyType"><Select id="partyType" value={f.partyType} onChange={(e) => set({ partyType: e.target.value as Audience['partyType'] })}>{Object.entries(PARTY_TYPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
              <Field label="State" htmlFor="stateId"><RefSelect<{ id: string; name: string }> id="stateId" endpoint="/masters/states" allowEmpty emptyLabel="Every state" value={f.stateId} onChange={(v) => set({ stateId: v })} label={(s) => s.name} /></Field>
              <Field label="Only these parties" htmlFor="party" className="sm:col-span-2" hint="Leave empty for every party above"><RefSelect<Ref> id="party" endpoint="/masters/parties" filter={{ usable: 'true' }} searchable allowEmpty emptyLabel="Add a party" value={null} onChange={(v, row) => v && row && !f.parties.some((x) => x.id === v) && set({ parties: [...f.parties, row] })} label={(x) => `${x.code} · ${x.name}`} /></Field>
              <Field label="Remarks" htmlFor="remarks"><Input id="remarks" maxLength={1000} value={f.remarks} onChange={(e) => set({ remarks: e.target.value })} /></Field>
              {f.parties.length > 0 && <div className="flex flex-wrap gap-1 sm:col-span-4">{f.parties.map((x) => <Button key={x.id} type="button" size="sm" variant="ghost" onClick={() => set({ parties: f.parties.filter((y) => y.id !== x.id) })}>{x.name} ✕</Button>)}</div>}
            </Card>
            {p && (
              <Card className="space-y-2 text-sm">
                <div className="font-medium">{p.recipients} will get it{p.skipped ? `; ${p.skipped} left out` : ''}</div>
                {p.skippedSample.length > 0 && <p className="text-muted-foreground">{p.skippedSample.map((s) => `${s.name}: ${s.reason.toLowerCase()}`).join('; ')}</p>}
                {p.subject && <div>{p.subject}</div>}<p className="whitespace-pre-wrap">{p.body}</p>
              </Card>
            )}
            <SaveError error={save.error ?? preview.error} />
            <div className="flex gap-2">
              <Button type="button" variant="secondary" disabled={!f.templateId || preview.isPending} onClick={() => preview.mutate()}>Preview</Button>
              <Button type="submit" disabled={!f.templateId || save.isPending}>{id ? 'Save changes' : 'Save draft'}</Button>
              <Button type="button" variant="ghost" onClick={() => navigate(PATH)}>Back</Button>
            </div>
          </form>
        )}
      </div>
    </>
  );
}
