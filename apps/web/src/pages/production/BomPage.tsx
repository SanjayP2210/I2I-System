import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BomAction, bomActionRefusal } from '@erp/shared';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDateTime, formatINR, formatNumber } from '@/lib/format';
import { Bom } from '@/lib/types';
import { RefSelect } from '@/components/RefSelect';
import { SaveError } from '@/components/form';
import { Alert, Button, Card, Field, Input, Loading, PageHeader, Textarea } from '@/components/ui';
import { BomLineForm, BomLinesEditor, bomLinesBody, emptyBomLine } from './BomLines';
import { BomStatusBadge, Info } from './productionUi';

interface Form { itemId: string | null; product?: { id: string; code: string; name: string }; name: string; remarks: string; lines: BomLineForm[] }
const emptyForm = (): Form => ({ itemId: null, name: '', remarks: '', lines: [emptyBomLine()] });
const fromBom = (b: Bom): Form => ({
  itemId: b.itemId, product: b.item, name: b.name, remarks: b.remarks ?? '',
  lines: b.lines.map((l) => ({ itemId: l.itemId, item: { ...l.item, unit: l.uom.code }, qty: String(Number(l.qty)), scrapPct: String(Number(l.scrapPct)), remarks: l.remarks ?? '' })),
});

type Act = Exclude<BomAction, 'edit'>;
const LABEL: Record<Act, string> = { submit: 'Submit for approval', approve: 'Approve', reject: 'Reject', revise: 'Revise (new revision)' };
const PERM: Record<Act, string> = { submit: 'prd.bom.edit', approve: 'prd.bom.approve', reject: 'prd.bom.approve', revise: 'prd.bom.create' };

/**
 * /production/boms/new and /production/boms/:id: the form while the BOM is a draft or rejected (Design), otherwise
 * the record view with Submit, Approve, Reject and Revise, its revisions and the orders that copied it.
 */
export default function BomPage() {
  const { id = 'new' } = useParams();
  const isNew = id === 'new';
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const doc = useQuery({ queryKey: ['boms', id], queryFn: () => api<Bom>(`/production/boms/${id}`), enabled: !isNew });
  const b = doc.data;
  const editable = isNew ? can(user, 'prd.bom.create') : !!b && can(user, 'prd.bom.edit') && !bomActionRefusal(b.status, 'edit');
  const [form, setForm] = useState<Form>(emptyForm);
  useEffect(() => { if (b) setForm(fromBom(b)); }, [b]);
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState('');

  const done = async (r: Bom) => {
    qc.setQueryData(['boms', r.id], r);
    await qc.invalidateQueries({ queryKey: ['boms'], refetchType: 'all', predicate: (q) => q.queryKey[1] !== r.id || q.queryKey.length > 2 });
    if (isNew) navigate(`/production/boms/${r.id}`, { replace: true });
  };
  const save = useMutation({
    mutationFn: () => api<Bom>(isNew ? '/production/boms' : `/production/boms/${id}`, {
      method: isNew ? 'POST' : 'PUT',
      json: { itemId: form.itemId, name: form.name.trim() || undefined, remarks: form.remarks.trim() || undefined, lines: bomLinesBody(form.lines), ...(b ? { rowVersion: b.rowVersion } : {}) },
    }),
    onSuccess: done,
  });
  const act = useMutation({
    mutationFn: (a: Act) => api<Bom>(`/production/boms/${id}/${a}`, { method: 'POST', json: { rowVersion: b!.rowVersion, ...(reason.trim() ? { reason: reason.trim() } : {}) } }),
    onSuccess: (r) => { setAsking(false); setReason(''); return done(r); },
  });

  if (!isNew && doc.isLoading) return <Loading />;
  if (doc.error) return <Alert>{errorText(doc.error)}</Alert>;
  const actions = b ? (Object.keys(LABEL) as Act[]).filter((a) => !bomActionRefusal(b.status, a) && can(user, PERM[a])) : [];

  return (
    <>
      <PageHeader title={isNew ? 'New BOM' : `BOM ${b!.item.code} R${b!.revision}`} description={b ? `${b.name} · per 1 ${b.item.uom.code}` : 'The product model (from Item Master) and the parts that build one unit of it'}
        actions={b && <BomStatusBadge status={b.status} />} />
      {b && !!actions.length && (
        <Card className="mb-4 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {actions.map((a) => <Button key={a} size="sm" variant={a === 'reject' ? 'secondary' : 'primary'} disabled={act.isPending} onClick={() => (a === 'reject' ? setAsking(true) : act.mutate(a))}>{LABEL[a]}</Button>)}
            {b.status === 'SB' && <span className="text-xs text-muted-foreground">Waiting for approval{b.approvalStep ? ` (step ${b.approvalStep})` : ''}; the person who submitted it cannot approve it.</span>}
            {b.status === 'AU' && <span className="text-xs text-muted-foreground">Authorised BOMs are copied into new orders. A change needs a new revision.</span>}
          </div>
          {asking && (
            <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); act.mutate('reject'); }}>
              <Field label="Reason to reject" htmlFor="reason" className="min-w-72 flex-1"><Input id="reason" autoFocus maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
              <Button type="submit" size="sm" disabled={act.isPending || !reason.trim()}>Reject</Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setAsking(false)}>Back</Button>
            </form>
          )}
          <SaveError error={act.error} />
        </Card>
      )}
      {editable ? (
        <form className="max-w-5xl space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <Card className="grid gap-3 sm:grid-cols-2">
            <Field label="Product model (item)" htmlFor="itemId">
              <RefSelect id="itemId" endpoint="/masters/items" filter={{ usable: 'true' }} searchable value={form.itemId} disabled={!isNew} allowEmpty emptyLabel="Choose…"
                current={form.product ?? null} label={(x: { code: string; name: string }) => `${x.code}: ${x.name}`} onChange={(v) => setForm((f) => ({ ...f, itemId: v }))} />
            </Field>
            <Field label="BOM name (blank: the product's name)" htmlFor="name"><Input id="name" maxLength={200} value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} /></Field>
            <Field label="Remarks" htmlFor="remarks" className="sm:col-span-2"><Textarea id="remarks" rows={2} maxLength={1000} value={form.remarks} onChange={(e) => setForm((f) => ({ ...f, remarks: e.target.value }))} /></Field>
          </Card>
          <Card><BomLinesEditor lines={form.lines} onChange={(lines) => setForm((f) => ({ ...f, lines }))} /></Card>
          {b?.reason && <Alert tone="info">Rejected: {b.reason}</Alert>}
          <SaveError error={save.error} />
          <div className="flex gap-2">
            <Button type="submit" disabled={save.isPending || !form.itemId}>{save.isPending ? 'Saving…' : isNew ? 'Save draft' : 'Save'}</Button>
            <Link to="/production/boms"><Button type="button" variant="ghost">Back to list</Button></Link>
          </div>
        </form>
      ) : b && <BomRecord bom={b} />}
    </>
  );
}

function BomRecord({ bom: b }: { bom: Bom }) {
  const showCost = b.costPrice !== undefined;
  return (
    <div className="max-w-5xl space-y-4">
      <Card className="grid gap-3 text-sm sm:grid-cols-4">
        <Info label="Product">{b.item.code}: {b.item.name}</Info>
        <Info label="Revision">R{b.revision}</Info>
        <Info label="Submitted by">{b.enteredByName ?? '—'}</Info>
        <Info label="Authorised by">{b.authByName ? `${b.authByName}, ${formatDateTime(b.authAt)}` : '—'}</Info>
        {showCost && <Info label="Cost per unit (purchase rates)">{formatINR(b.costPrice)}</Info>}
        {b.remarks && <Info label="Remarks">{b.remarks}</Info>}
      </Card>
      <Card className="overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead className="bg-muted/60 text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr><th className="px-3 py-2">#</th><th className="px-3 py-2">Item</th><th className="px-3 py-2 text-right">Qty per unit</th><th className="px-3 py-2 text-right">Scrap %</th><th className="px-3 py-2">Remarks</th>{showCost && <th className="px-3 py-2 text-right">Cost</th>}</tr>
          </thead>
          <tbody>
            {b.lines.map((l) => (
              <tr key={l.id} className="border-t border-border">
                <td className="px-3 py-2">{l.seq}</td>
                <td className="px-3 py-2"><div className="font-medium">{l.item.name}</div><div className="font-mono text-xs text-muted-foreground">{l.item.code}</div></td>
                <td className="px-3 py-2 text-right tabular-nums">{formatNumber(l.qty)} {l.uom.code}</td>
                <td className="px-3 py-2 text-right tabular-nums">{formatNumber(l.scrapPct)}</td>
                <td className="px-3 py-2">{l.remarks ?? '—'}</td>
                {showCost && <td className="px-3 py-2 text-right tabular-nums">{formatINR(l.costPrice ?? null)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      {!!b.revisions.length && (
        <Card className="space-y-1 text-sm">
          <h2 className="text-sm font-semibold">Revision history</h2>
          {b.revisions.map((r) => <div key={r.revision}>R{r.revision}: {r.lines.length} lines · revised {formatDateTime(r.at)}</div>)}
        </Card>
      )}
      {!!b.linkedOrders.length && (
        <Card className="space-y-1 text-sm">
          <h2 className="text-sm font-semibold">Orders that copied it</h2>
          <div className="flex flex-wrap gap-3">{b.linkedOrders.map((o) => <Link key={o.id} className="underline" to={`/production/order-boms/${o.id}`}>{o.docNo} (R{o.revision ?? 0})</Link>)}</div>
        </Card>
      )}
    </div>
  );
}
