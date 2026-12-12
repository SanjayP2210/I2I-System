import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { rejectionReasonRefusal } from '@erp/shared';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { SaveError } from '@/components/form';
import { Alert, Button, Card, Field, Input, Loading, PageHeader, Select } from '@/components/ui';

interface Reason { id: string; rowVersion: number; code: string; name: string; isActive: boolean }
const PATH = '/quality/rejection-reasons';

/** /quality/rejection-reasons/new and /:id: code, name and status of a rejection reason (deactivated, never deleted). Full page. */
export default function RejectionReasonForm() {
  const { id = 'new' } = useParams();
  const isNew = id === 'new';
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const doc = useQuery({ queryKey: ['rejection-reason', id], queryFn: () => api<Reason>(`${PATH}/${id}`), enabled: !isNew });
  const [form, setForm] = useState({ code: '', name: '', isActive: true });
  useEffect(() => { if (doc.data) setForm({ code: doc.data.code, name: doc.data.name, isActive: doc.data.isActive }); }, [doc.data]);
  const editable = can(user, isNew ? 'qc.rejection_reason.create' : 'qc.rejection_reason.edit');
  const save = useMutation({
    mutationFn: () => api<Reason>(isNew ? PATH : `${PATH}/${id}`, { method: isNew ? 'POST' : 'PUT', json: { ...form, ...(isNew ? {} : { rowVersion: doc.data!.rowVersion }) } }),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ['rejection-reasons'] }); await qc.invalidateQueries({ queryKey: ['rejection-reasons-active'] }); navigate(PATH); },
  });
  if (!isNew && doc.isLoading) return <Loading />;
  if (doc.error) return <Alert>{errorText(doc.error)}</Alert>;
  const problem = rejectionReasonRefusal(form);
  return (
    <>
      <PageHeader title={isNew ? 'New rejection reason' : `Rejection reason ${doc.data!.code}`} />
      <form className="max-w-xl space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <Card className="grid gap-3 sm:grid-cols-3">
          <Field label="Code" htmlFor="code"><Input id="code" maxLength={20} disabled={!editable} value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} /></Field>
          <Field label="Reason" htmlFor="name" className="sm:col-span-2"><Input id="name" maxLength={200} disabled={!editable} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="Status" htmlFor="isActive">
            <Select id="isActive" disabled={!editable} value={form.isActive ? 'true' : 'false'} onChange={(e) => setForm({ ...form, isActive: e.target.value === 'true' })}>
              <option value="true">Active</option><option value="false">Inactive</option>
            </Select>
          </Field>
        </Card>
        {editable && problem && <p className="text-sm text-muted-foreground">{problem}.</p>}
        <SaveError error={save.error} />
        <div className="flex gap-2">
          {editable && <Button type="submit" disabled={save.isPending || !!problem}>{save.isPending ? 'Saving…' : 'Save'}</Button>}
          <Link to={PATH}><Button type="button" variant="ghost">Back to list</Button></Link>
        </div>
      </form>
    </>
  );
}
