import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { orderBomEditRefusal } from '@erp/shared';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatINR, formatNumber } from '@/lib/format';
import { OrderBomLine, OrderBomView } from '@/lib/types';
import { SaveError } from '@/components/form';
import { Alert, Badge, Button, Card, Loading, PageHeader, Textarea } from '@/components/ui';
import { OrderStatusBadge } from '../orders/ordersUi';
import { BomLineForm, BomLinesEditor, bomLinesBody } from './BomLines';
import { OrderBomBadge } from './productionUi';

const toForm = (l: OrderBomLine): BomLineForm => ({
  id: l.id, itemId: l.itemId, item: { ...l.item, unit: l.uom.code }, qty: String(Number(l.qty)), scrapPct: String(Number(l.scrapPct)), remarks: l.remarks ?? '',
  note: l.origin === 'MASTER' ? `From master BOM R${l.masterRevision ?? 0}${l.changed ? ', changed for this order' : ''}` : 'Added for this order',
});

/**
 * /production/order-boms/:orderId: an order's BOM, one block per product. Design changes lines for this order only
 * (the master BOM never changes); a custom machine starts empty; "Copy from master" brings in master BOMs approved
 * after the order. Read-only for roles without prd.order_bom.edit.
 */
export default function OrderBomPage() {
  const { id = '' } = useParams();
  const { user } = useAuth();
  const qc = useQueryClient();
  const doc = useQuery({ queryKey: ['order-boms', id], queryFn: () => api<OrderBomView>(`/production/order-boms/${id}`) });
  const v = doc.data;
  const [lines, setLines] = useState<Record<string, BomLineForm[]>>({});
  const [remarks, setRemarks] = useState('');
  useEffect(() => {
    if (!v) return;
    setLines(Object.fromEntries(v.products.map((p) => [p.id, (v.orderBom?.lines ?? []).filter((l) => l.productItemId === p.id).map(toForm)])));
    setRemarks(v.orderBom?.remarks ?? '');
  }, [v]);
  const done = async (r: OrderBomView) => { qc.setQueryData(['order-boms', id], r); await qc.invalidateQueries({ queryKey: ['order-boms'], refetchType: 'all', predicate: (q) => q.queryKey[1] !== id || q.queryKey.length > 2 }); };
  const save = useMutation({
    mutationFn: () => api<OrderBomView>(`/production/order-boms/${id}`, {
      method: 'PUT',
      json: { rowVersion: v!.orderBom!.rowVersion, remarks: remarks.trim() || undefined, lines: Object.entries(lines).flatMap(([productItemId, ls]) => bomLinesBody(ls).map((l) => ({ ...l, productItemId }))) },
    }),
    onSuccess: done,
  });
  const copy = useMutation({
    mutationFn: () => api<OrderBomView>(`/production/order-boms/${id}/copy-master`, { method: 'POST', json: v?.orderBom ? { rowVersion: v.orderBom.rowVersion } : {} }),
    onSuccess: done,
  });

  if (doc.isLoading) return <Loading />;
  if (doc.error || !v) return <Alert>{errorText(doc.error)}</Alert>;
  const editable = can(user, 'prd.order_bom.edit') && !orderBomEditRefusal(v.order.status);
  const showCost = v.orderBom?.costPrice !== undefined;

  return (
    <>
      <PageHeader title={`Order BOM ${v.order.docNo}`} description={`${v.order.party.name} · ${formatDate(v.order.docDate)}${v.order.deliveryDate ? ` · delivery ${formatDate(v.order.deliveryDate)}` : ''}`}
        actions={<span className="flex items-center gap-2"><OrderStatusBadge status={v.order.status} /><OrderBomBadge status={v.bomStatus} /></span>} />
      {editable && (
        <Card className="mb-4 flex flex-wrap items-center gap-2">
          <Button size="sm" variant="secondary" disabled={copy.isPending} onClick={() => copy.mutate()}>Copy from master BOMs</Button>
          <span className="text-xs text-muted-foreground">Adds the authorised master BOM of each product not yet in this order BOM. Lines already here are kept.</span>
          <SaveError error={copy.error} />
        </Card>
      )}
      {!v.orderBom ? <Alert tone="info">This order has no BOM yet. {editable ? 'Copy it from the master BOMs to start.' : 'Design makes it once the order is authorised.'}</Alert> : (
        <form className="max-w-6xl space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          {v.products.map((p) => (
            <Card key={p.id} className="space-y-3">
              <h2 className="text-sm font-semibold">{p.code}: {p.name} <span className="font-normal text-muted-foreground">· ordered {formatNumber(p.orderQty)}</span></h2>
              {editable
                ? <BomLinesEditor idPrefix={`p-${p.code}`} lines={lines[p.id] ?? []} onChange={(ls) => setLines((all) => ({ ...all, [p.id]: ls }))} />
                : <LinesTable lines={v.orderBom!.lines.filter((l) => l.productItemId === p.id)} showCost={showCost} />}
              {!(lines[p.id] ?? []).length && <p className="text-xs text-red-700">No BOM lines for this product: it cannot go to production yet.</p>}
            </Card>
          ))}
          {editable && <Card><Textarea aria-label="Remarks" rows={2} maxLength={1000} placeholder="Remarks for this order's BOM" value={remarks} onChange={(e) => setRemarks(e.target.value)} /></Card>}
          {editable && (
            <>
              <LinesTable lines={v.orderBom.lines} showCost={showCost} title="Saved lines: quantity to issue for the order" />
              <SaveError error={save.error} />
              <div className="flex gap-2">
                <Button type="submit" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save order BOM'}</Button>
                <Link to="/production/order-boms"><Button type="button" variant="ghost">Back to list</Button></Link>
              </div>
            </>
          )}
        </form>
      )}
    </>
  );
}

function LinesTable({ lines, showCost, title }: { lines: OrderBomLine[]; showCost: boolean; title?: string }) {
  return (
    <Card className="overflow-x-auto p-0">
      {title && <h2 className="px-3 pt-3 text-sm font-semibold">{title}</h2>}
      <table className="w-full text-sm">
        <thead className="bg-muted/60 text-left text-xs uppercase tracking-wide text-muted-foreground">
          <tr><th className="px-3 py-2">Product</th><th className="px-3 py-2">Item</th><th className="px-3 py-2 text-right">Per unit</th><th className="px-3 py-2 text-right">Scrap %</th><th className="px-3 py-2 text-right">To issue</th><th className="px-3 py-2">Source</th>{showCost && <th className="px-3 py-2 text-right">Cost per unit</th>}</tr>
        </thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.id} className="border-t border-border">
              <td className="px-3 py-2 font-mono text-xs">{l.productItem.code}</td>
              <td className="px-3 py-2"><div className="font-medium">{l.item.name}</div><div className="font-mono text-xs text-muted-foreground">{l.item.code}</div></td>
              <td className="px-3 py-2 text-right tabular-nums">{formatNumber(l.qty)} {l.uom.code}</td>
              <td className="px-3 py-2 text-right tabular-nums">{formatNumber(l.scrapPct)}</td>
              <td className="px-3 py-2 text-right tabular-nums">{formatNumber(l.requiredQty)}</td>
              <td className="px-3 py-2">{l.origin === 'MASTER' ? <Badge tone={l.changed ? 'warning' : 'neutral'}>{l.changed ? 'Master, changed' : `Master R${l.masterRevision ?? 0}`}</Badge> : <Badge tone="info">Added</Badge>}</td>
              {showCost && <td className="px-3 py-2 text-right tabular-nums">{formatINR(l.costPrice ?? null)}</td>}
            </tr>
          ))}
          {!lines.length && <tr><td colSpan={7} className="px-3 py-3 text-muted-foreground">No lines.</td></tr>}
        </tbody>
      </table>
    </Card>
  );
}

