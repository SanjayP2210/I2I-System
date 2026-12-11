import { useState } from 'react';
import { Link } from 'react-router-dom';
import { createColumnHelper } from '@tanstack/react-table';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDate, formatINR, formatNumber } from '@/lib/format';
import { DataTable, useServerList } from '@/components/DataTable';
import { ListTools } from '@/components/ListTools';
import { RefSelect } from '@/components/RefSelect';
import { SaveError } from '@/components/form';
import { Alert, Button, Card, Checkbox, Field, Input, PageHeader } from '@/components/ui';
import { hidesCost } from '../stores/openingStockForm';
import { Ref } from './purchaseForm';
import { fromIndentsBody, fromIndentsProblem, PendingLine } from './poForm';
import { SourceBadge } from './purchaseUi';

type Picked = Map<string, { line: PendingLine; qty: string; vendorId: string }>;
const col = createColumnHelper<PendingLine>();

/**
 * /purchase/orders/from-indents: Pending indents (06 "Indent to PO"). Approved indent lines not yet fully on a PO, with
 * the vendor the price master suggests. Tick lines, change the quantity (blank: what is left; less makes a partial
 * order) or the vendor, and Make draft POs: one draft per vendor. One indent can so become several POs, and one PO cover
 * several indents.
 */
export default function PendingIndents() {
  const { user } = useAuth();
  const hide = hidesCost(user);
  const qc = useQueryClient();
  const list = useServerList<PendingLine>('po-pending-indents', '/purchase/orders/pending-indents', ['itemId', 'orderId']);
  const rows = list.query.data?.items ?? [];
  const [picked, setPicked] = useState<Picked>(new Map());
  const [docDate, setDocDate] = useState(new Date().toISOString().slice(0, 10));
  const [made, setMade] = useState<{ id: string; docNo: string }[]>([]);
  const set = (l: PendingLine, patch: Partial<{ qty: string; vendorId: string }> | null) => setPicked((p) => {
    const n = new Map(p);
    if (patch === null) n.delete(l.indentLineId);
    else n.set(l.indentLineId, { ...(n.get(l.indentLineId) ?? { line: l, qty: '', vendorId: '' }), ...patch });
    return n;
  });
  const problem = fromIndentsProblem([...picked.values()]);
  const make = useMutation({
    mutationFn: () => api<{ orders: { id: string; docNo: string }[] }>('/purchase/orders/from-indents', { method: 'POST', json: fromIndentsBody([...picked.values()], docDate) }),
    onSuccess: async (r) => {
      setMade(r.orders);
      setPicked(new Map());
      await qc.invalidateQueries({ queryKey: ['po-pending-indents'] });
      await qc.invalidateQueries({ queryKey: ['po'] });
    },
  });

  const columns = [
    col.display({
      id: 'pick', header: 'Pick',
      cell: (c) => <Checkbox aria-label={`Pick ${c.row.original.itemCode} of ${c.row.original.indentNo}`} checked={picked.has(c.row.original.indentLineId)} onChange={(e) => set(c.row.original, e.target.checked ? {} : null)} />,
    }),
    col.accessor('indentNo', { header: 'Indent', cell: (c) => <Link className="font-mono text-xs underline" to={`/purchase/indents/${c.row.original.indentId}`}>{c.getValue()}</Link> }),
    col.accessor('indentDate', { header: 'Date', cell: (c) => formatDate(c.getValue()) }),
    col.accessor('orderNo', { header: 'For', cell: (c) => (c.getValue() ? <span className="font-mono text-xs">{c.getValue()}</span> : <SourceBadge source={c.row.original.source as 'MIN_STOCK'} />) }),
    col.accessor('itemCode', { header: 'Item', cell: (c) => <span><span className="font-mono text-xs">{c.getValue()}</span> · {c.row.original.itemName}</span> }),
    col.accessor('requiredDate', { header: 'Required by', cell: (c) => (c.getValue() ? formatDate(c.getValue()) : '—') }),
    col.accessor('qty', { header: 'Indented', cell: (c) => formatNumber(c.getValue()), meta: { align: 'right' } }),
    col.accessor('poQty', { header: 'On POs', cell: (c) => formatNumber(c.getValue()), meta: { align: 'right' } }),
    col.accessor('pending', { header: 'Left', cell: (c) => <strong>{formatNumber(c.getValue())} {c.row.original.uom}</strong>, meta: { align: 'right' } }),
    col.accessor('suggestedVendorName', {
      header: 'Suggested vendor',
      cell: (c) => (c.getValue() ? <span>{c.getValue()}{!hide && c.row.original.suggestedRate != null && <span className="block text-xs text-muted-foreground">@ {formatINR(c.row.original.suggestedRate)}</span>}</span> : <span className="text-xs text-muted-foreground">No approved price</span>),
    }),
    col.display({
      id: 'qtyIn', header: 'Quantity',
      cell: (c) => (picked.has(c.row.original.indentLineId)
        ? <Input aria-label={`Quantity of ${c.row.original.itemCode} to order`} type="number" min={0} step="0.0001" className="w-24" placeholder={String(c.row.original.pending)}
          value={picked.get(c.row.original.indentLineId)!.qty} onChange={(e) => set(c.row.original, { qty: e.target.value })} />
        : null),
    }),
    col.display({
      id: 'vendor', header: 'Vendor',
      cell: (c) => (picked.has(c.row.original.indentLineId)
        ? <div className="w-56"><RefSelect<Ref & { isActive?: boolean }> id={`vendor-${c.row.original.indentLineId}`} endpoint="/masters/parties" filter={{ usable: 'true' }} searchable allowEmpty
          emptyLabel={c.row.original.suggestedVendorName ? `Suggested: ${c.row.original.suggestedVendorName}` : 'Choose the vendor'} value={picked.get(c.row.original.indentLineId)!.vendorId}
          label={(p) => `${p.code} · ${p.name}`} onChange={(v) => set(c.row.original, { vendorId: v ?? '' })} /></div>
        : null),
    }),
  ];

  return (
    <>
      <PageHeader title="Pending indents" description="Approved indent lines not yet on a purchase order. Tick them and make draft POs: one per vendor, from the vendor price master or the vendor you choose" />
      <ListTools list={list} savedFilters={false} searchPlaceholder="Search item or indent number" />
      <Card className="mb-3 flex flex-wrap items-end gap-3">
        <Field label="PO date" htmlFor="poDate"><Input id="poDate" type="date" value={docDate} onChange={(e) => setDocDate(e.target.value)} /></Field>
        <Button disabled={!!problem || make.isPending} onClick={() => make.mutate()}>{make.isPending ? 'Making…' : `Make draft POs${picked.size ? ` (${picked.size} line${picked.size > 1 ? 's' : ''})` : ''}`}</Button>
        {picked.size > 0 && problem && <span className="text-sm text-muted-foreground">{problem}.</span>}
        {!picked.size && <span className="text-sm text-muted-foreground">Leave the quantity blank to order all that is left, or type less for a partial order.</span>}
      </Card>
      <SaveError error={make.error} />
      {made.length > 0 && (
        <Alert tone="success">
          Draft purchase order{made.length > 1 ? 's' : ''} made: {made.map((m, i) => <span key={m.id}>{i > 0 && ', '}<Link className="underline" to={`/purchase/orders/${m.id}`}>{m.docNo}</Link></span>)}. Check them and submit for approval.
        </Alert>
      )}
      <DataTable columns={columns} rows={rows} total={list.query.data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} empty="No approved indent lines are waiting for a purchase order." />
    </>
  );
}
