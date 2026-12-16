import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createColumnHelper } from '@tanstack/react-table';
import { Plus } from 'lucide-react';
import { Channel, CHANNELS, MESSAGE_PURPOSES, MessagePurpose, TEMPLATE_VARIABLES } from '@erp/shared';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { DataTable, useServerList } from '@/components/DataTable';
import { ACTIVE_FILTER, FilterDef, ListTools } from '@/components/ListTools';
import { SaveError } from '@/components/form';
import { ActiveBadge, Alert, Button, Card, Checkbox, Field, Input, Loading, PageHeader, Select, Textarea } from '@/components/ui';
import { CommunicationTabs } from './MessageLog';
import { emptyTemplate, Template, TemplateForm, templateFormError, templatePayload, toTemplateForm } from './communicationForm';

const PATH = '/admin/communication/templates';
const FILTERS: FilterDef[] = [{ key: 'channel', label: 'Channel', options: Object.entries(CHANNELS) }, { key: 'purpose', label: 'Purpose', options: Object.entries(MESSAGE_PURPOSES) }, ACTIVE_FILTER];
const col = createColumnHelper<Template>();

/** /admin/communication/templates: the company's email and SMS templates (5g). */
export function TemplateList() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const list = useServerList<Template>('message-templates', '/communication/templates', ['channel', 'purpose', 'isActive']);
  const columns = [
    col.accessor('code', { header: 'Code', cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span> }), col.accessor('name', { header: 'Name' }), col.accessor('channel', { header: 'Channel', cell: (c) => CHANNELS[c.getValue()] }),
    col.accessor('purpose', { header: 'Purpose', cell: (c) => MESSAGE_PURPOSES[c.getValue()] }), col.accessor((r) => r.subject ?? r.body.slice(0, 60), { id: 'subject', header: 'Subject or text' }), col.accessor('isActive', { header: 'Status', cell: (c) => <ActiveBadge active={c.getValue()} /> }),
  ];
  return (
    <>
      <PageHeader title="Message Templates" description="Texts for emails and SMS, with fields filled for each party" actions={can(user, 'sys.message_template.create') && <Link to={`${PATH}/new`}><Button><Plus className="h-4 w-4" /> New template</Button></Link>} />
      <CommunicationTabs />
      <ListTools list={list} filters={FILTERS} savedFilters={false} searchPlaceholder="Search code, name or subject" />
      <DataTable columns={columns} rows={list.query.data?.items ?? []} total={list.query.data?.total ?? 0} page={list.page} pageSize={list.pageSize} loading={list.query.isLoading} error={list.query.error}
        onPageChange={list.setPage} onRowClick={(r) => navigate(`${PATH}/${r.id}`)} empty="No templates yet." />
    </>
  );
}

/** /admin/communication/templates/new and /:id. */
export function TemplatePage() {
  const { id } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const doc = useQuery({ queryKey: ['message-template', id], queryFn: () => api<Template>(`/communication/templates/${id}`), enabled: !!id });
  const [f, setF] = useState<TemplateForm>(emptyTemplate);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => { if (doc.data) setF(toTemplateForm(doc.data)); }, [doc.data]);
  const set = (p: Partial<TemplateForm>) => setF((x) => ({ ...x, ...p }));
  const save = useMutation({
    mutationFn: () => api<Template>(id ? `/communication/templates/${id}` : '/communication/templates', { method: id ? 'PUT' : 'POST', json: { ...templatePayload(f), ...(id ? { rowVersion: doc.data!.rowVersion } : {}) } }),
    onSuccess: async (r) => { qc.setQueryData(['message-template', r.id], r); await qc.invalidateQueries({ queryKey: ['message-templates'] }); navigate(PATH); },
  });
  if (id && doc.isLoading) return <Loading />;
  if (doc.error) return <Alert>{errorText(doc.error)}</Alert>;
  const editable = can(user, id ? 'sys.message_template.edit' : 'sys.message_template.create');
  return (
    <>
      <PageHeader title={id ? `Template ${doc.data?.name}` : 'New template'} description="Messages already made keep their text when a template changes" />
      <form className="max-w-3xl space-y-3" onSubmit={(e) => { e.preventDefault(); const why = templateFormError(f); setProblem(why); if (!why) save.mutate(); }}>
        <Card className="grid gap-3 sm:grid-cols-2">
          <Field label="Code" htmlFor="code"><Input id="code" maxLength={30} disabled={!editable} value={f.code} onChange={(e) => set({ code: e.target.value })} /></Field>
          <Field label="Name" htmlFor="name"><Input id="name" maxLength={100} disabled={!editable} value={f.name} onChange={(e) => set({ name: e.target.value })} /></Field>
          <Field label="Channel" htmlFor="channel"><Select id="channel" disabled={!editable || !!id} value={f.channel} onChange={(e) => set({ channel: e.target.value as Channel })}>{Object.entries(CHANNELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
          <Field label="Purpose" htmlFor="purpose" hint="Promotional ones never go to a party that asked for none"><Select id="purpose" disabled={!editable} value={f.purpose} onChange={(e) => set({ purpose: e.target.value as MessagePurpose })}>{Object.entries(MESSAGE_PURPOSES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
          {f.channel === 'EMAIL' && <Field label="Subject" htmlFor="subject" className="sm:col-span-2"><Input id="subject" maxLength={200} disabled={!editable} value={f.subject} onChange={(e) => set({ subject: e.target.value })} /></Field>}
          {f.channel === 'SMS' && <Field label="DLT template id" htmlFor="dltTemplateId" hint="The id registered with the operator"><Input id="dltTemplateId" maxLength={60} disabled={!editable} value={f.dltTemplateId} onChange={(e) => set({ dltTemplateId: e.target.value })} /></Field>}
          <Field label="Message" htmlFor="body" className="sm:col-span-2" hint={`Fields: ${Object.entries(TEMPLATE_VARIABLES).map(([k, v]) => `{{${k}}} ${v.toLowerCase()}`).join(', ')}`}><Textarea id="body" rows={8} maxLength={10000} disabled={!editable} value={f.body} onChange={(e) => set({ body: e.target.value })} /></Field>
          <label className="flex items-center gap-2 text-sm"><Checkbox checked={f.isActive} disabled={!editable} onChange={(e) => set({ isActive: e.target.checked })} /> Active</label>
        </Card>
        {problem && <Alert>{problem}</Alert>}
        <SaveError error={save.error} />
        <div className="flex gap-2">{editable && <Button type="submit" disabled={save.isPending}>Save template</Button>}<Button type="button" variant="ghost" onClick={() => navigate(PATH)}>Back</Button></div>
      </form>
    </>
  );
}
