import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate } from '@/lib/format';
import { AccRef, LedgerMapping as Mapping, MAPPING_LEDGERS, PostPendingResult } from '@/lib/types';
import { SaveError } from '@/components/form';
import { RefSelect } from '@/components/RefSelect';
import { Alert, Button, Card, Field, Input, Loading, PageHeader } from '@/components/ui';
import { formFromMapping, mappingBody, MappingForm } from './accountsForm';

type LedgerRef = AccRef & { isActive?: boolean };
const PATH = '/accounts/ledger-mapping';

/**
 * /accounts/ledger-mapping: the ledgers postings use (sales, GST output, round-off, the receivable control), the bank
 * and cash ledgers receipts may go into, and the books lock date. Post pending invoices posts issued invoices whose
 * sales posting failed (for example before the mapping was complete).
 */
export default function LedgerMapping() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const editable = can(user, 'acc.ledger_mapping.edit');
  const doc = useQuery({ queryKey: ['ledger-mapping'], queryFn: () => api<Mapping>(PATH) });
  const m = doc.data;
  const [form, setForm] = useState<MappingForm | null>(null);
  useEffect(() => { if (m) setForm(formFromMapping(m)); }, [m]);
  const save = useMutation({
    mutationFn: () => api<Mapping>(PATH, { method: 'PUT', json: mappingBody(form!, m!.rowVersion) }),
    onSuccess: (r) => { qc.setQueryData(['ledger-mapping'], r); },
  });
  const pending = useMutation({ mutationFn: () => api<PostPendingResult>(`${PATH}/post-pending`, { method: 'POST' }) });

  if (doc.isLoading || (m && !form)) return <Loading />;
  if (doc.error || !m || !form) return <Alert>{errorText(doc.error)}</Alert>;
  const known = (id: string): LedgerRef | null => [...m.bankLedgers, ...m.cashLedgers].find((l) => l.id === id) ?? null;
  const ledgerList = (key: 'bankLedgerIds' | 'cashLedgerIds', label: string) => (
    <Card className="space-y-2">
      <h2 className="text-sm font-semibold">{label}</h2>
      {form[key].map((lid, i) => (
        <div key={i} className="flex items-end gap-2">
          <Field label={`${label}, ${i + 1}`} htmlFor={`${key}-${i}`} className="flex-1">
            <RefSelect<LedgerRef> id={`${key}-${i}`} endpoint="/masters/ledgers" filter={{ usable: 'true' }} searchable value={lid} disabled={!editable}
              label={(r) => `${r.code} · ${r.name}`} current={known(lid)}
              onChange={(v) => setForm({ ...form, [key]: form[key].map((x, j) => (j === i ? v ?? '' : x)) })} />
          </Field>
          {editable && <Button type="button" variant="ghost" size="sm" onClick={() => setForm({ ...form, [key]: form[key].filter((_, j) => j !== i) })}>Remove</Button>}
        </div>
      ))}
      {!form[key].length && <p className="text-sm text-muted-foreground">None set.</p>}
      {editable && <Button type="button" variant="secondary" size="sm" onClick={() => setForm({ ...form, [key]: [...form[key], ''] })}>Add ledger</Button>}
    </Card>
  );

  return (
    <>
      <PageHeader title="Ledger Mapping" description="The ledgers invoice and receipt postings use, the bank and cash ledgers receipts go into, and the books lock date" />
      <form className="max-w-5xl space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <Card className="grid gap-3 sm:grid-cols-2">
          {MAPPING_LEDGERS.map(([k, rel, label]) => (
            <Field key={k} label={`${label} ledger`} htmlFor={k}>
              <RefSelect<LedgerRef> id={k} endpoint="/masters/ledgers" filter={{ usable: 'true' }} searchable allowEmpty emptyLabel="Not set" value={form[k]} disabled={!editable}
                label={(r) => `${r.code} · ${r.name}`} current={m[rel] ?? null} onChange={(v) => setForm({ ...form, [k]: v ?? '' })} />
            </Field>
          ))}
          <Field label="Books locked up to" htmlFor="lockedUntil" hint="No receipt, journal or posting on or before this date; blank opens the books">
            <Input id="lockedUntil" type="date" value={form.lockedUntil} disabled={!editable} onChange={(e) => setForm({ ...form, lockedUntil: e.target.value })} />
          </Field>
        </Card>
        <div className="grid gap-4 sm:grid-cols-2">
          {ledgerList('bankLedgerIds', 'Bank ledgers')}
          {ledgerList('cashLedgerIds', 'Cash ledgers')}
        </div>
        <SaveError error={save.error} />
        {save.isSuccess && <Alert tone="success">Saved.{m.lockedUntil ? ` Books locked up to ${formatDate(m.lockedUntil)}.` : ''}</Alert>}
        {editable && <Button type="submit" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save mapping'}</Button>}
      </form>
      {editable && (
        <Card className="mt-6 max-w-5xl space-y-2 text-sm">
          <h2 className="font-semibold">Invoices not posted yet</h2>
          <p className="text-muted-foreground">Issued invoices whose sales posting failed (for example before this mapping was complete) are posted now, with their open bills.</p>
          <Button type="button" variant="secondary" size="sm" disabled={pending.isPending} onClick={() => pending.mutate()}>{pending.isPending ? 'Posting…' : 'Post pending invoices'}</Button>
          <SaveError error={pending.error} />
          {pending.data && (
            <div role="status">
              <p>Posted {pending.data.posted} invoice{pending.data.posted === 1 ? '' : 's'}.{pending.data.failed.length ? ` ${pending.data.failed.length} could not be posted:` : ''}</p>
              {!!pending.data.failed.length && <ul className="list-disc pl-5">{pending.data.failed.map((f, i) => <li key={i}>{f.docNo ?? '(no number)'}: {f.reason}</li>)}</ul>}
            </div>
          )}
        </Card>
      )}
    </>
  );
}
