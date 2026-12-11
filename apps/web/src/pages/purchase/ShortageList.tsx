import { useState } from 'react';
import { Link } from 'react-router-dom';
import { createColumnHelper } from '@tanstack/react-table';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { INDENT_DEPARTMENT_CODES, INDENT_DEPARTMENTS, SHORTAGE_STATUSES, ShortageStatus } from '@erp/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatINR, formatNumber } from '@/lib/format';
import { Page } from '@/lib/types';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { RefSelect } from '@/components/RefSelect';
import { SaveError } from '@/components/form';
import { Alert, Button, Card, Checkbox, Field, Input, PageHeader, Select } from '@/components/ui';
import { hidesCost } from '../stores/openingStockForm';
import { DocRef, raiseBody, raiseProblem, Ref, ShortageRow } from './purchaseForm';
import { ShortageStatusBadge } from './purchaseUi';

interface Shortage extends Page<ShortageRow> { summary: { shortLines: number; shortQty: number; shortValue?: number } }
type Picked = Map<string, { row: ShortageRow; qty: string }>;

const STATUS: FilterDef = { key: 'status', label: 'Status', options: (Object.keys(SHORTAGE_STATUSES) as ShortageStatus[]).map((s) => [s, SHORTAGE_STATUSES[s]] as const) };
const SOURCE: FilterDef = { key: 'source', label: 'Need', options: [['SHORTAGE', 'Orders'], ['MIN_STOCK', 'Minimum stock']] };
const col = createColumnHelper<ShortageRow>();

/**
 * /purchase/shortage: the Material Shortage List (08). For each order BOM line, shortage = required - usable stock -
 * on open purchase orders - on open indents; items below their minimum stock level too. Filter by order, item and date;
 * export (rates hidden for a role that hides the purchase rate). Tick short lines and Raise indent: they become draft
 * indents, one per order and production order and one for minimum stock.
 */
export default function ShortageList() {
  const { user } = useAuth();
  const hide = hidesCost(user);
  const qc = useQueryClient();
  const list = useServerList<ShortageRow>('shortage', '/purchase/shortage', ['orderId', 'itemId', 'from', 'to', 'status', 'source']);
  const data = list.query.data as Shortage | undefined;
  const canRaise = can(user, 'pur.indent.create');
  const [picked, setPicked] = useState<Picked>(new Map());
  const [department, setDepartment] = useState('PURCHASE');
  const [made, setMade] = useState<DocRef[]>([]);
  const toggle = (r: ShortageRow, on: boolean) => setPicked((p) => { const n = new Map(p); if (on) n.set(r.key, { row: r, qty: '' }); else n.delete(r.key); return n; });
  const setQty = (key: string, qty: string) => setPicked((p) => { const n = new Map(p); const v = n.get(key); if (v) n.set(key, { ...v, qty }); return n; });
  const typed = new Map([...picked].map(([k, v]) => [k, v.qty]));
  const pickedRows = [...picked.values()].map((v) => v.row);
  const problem = raiseProblem(typed, pickedRows);
  const raise = useMutation({
    mutationFn: () => api<{ indents: DocRef[] }>('/purchase/shortage/indents', { method: 'POST', json: raiseBody(typed, pickedRows, department) }),
    onSuccess: async (r) => {
      setMade(r.indents);
      setPicked(new Map());
      await qc.invalidateQueries({ queryKey: ['shortage'] });
      await qc.invalidateQueries({ queryKey: ['indent'] });
    },
  });

  const columns = [
    ...(canRaise ? [col.display({
      id: 'pick', header: 'Pick',
      cell: (c) => c.row.original.shortage > 0
        ? <Checkbox aria-label={`Pick ${c.row.original.itemCode}${c.row.original.orderNo ? ` for ${c.row.original.orderNo}` : ''}`} checked={picked.has(c.row.original.key)} onChange={(e) => toggle(c.row.original, e.target.checked)} />
        : null,
    })] : []),
    col.accessor('orderNo', {
      header: 'Order',
      cell: (c) => (c.row.original.orderId
        ? <span><Link className="font-mono text-xs text-primary underline" to={`/orders/${c.row.original.orderId}`}>{c.getValue()}</Link><span className="block text-xs text-muted-foreground">{c.row.original.partyName} · due {formatDate(c.row.original.deliveryDate)}</span></span>
        : <span className="text-xs">Minimum stock{c.row.original.minQty !== undefined && <span className="block text-muted-foreground">min {formatNumber(c.row.original.minQty)}{c.row.original.maxQty ? `, max ${formatNumber(c.row.original.maxQty)}` : ''}</span>}</span>),
    }),
    col.accessor('prodOrderNo', { header: 'Production order', cell: (c) => (c.getValue() ? <span className="font-mono text-xs">{c.getValue()}</span> : '—') }),
    col.accessor('itemCode', { header: 'Item', cell: (c) => <span><span className="font-mono text-xs">{c.getValue()}</span> · {c.row.original.itemName}</span> }),
    col.accessor('required', { header: 'Required', cell: (c) => `${formatNumber(c.getValue())} ${c.row.original.uom ?? ''}`, meta: { align: 'right' } }),
    col.accessor('stock', { header: 'Stock', cell: (c) => formatNumber(c.getValue()), meta: { align: 'right' } }),
    col.accessor('onOrder', { header: 'On order', cell: (c) => formatNumber(c.getValue()), meta: { align: 'right' } }),
    col.accessor('onIndent', { header: 'On indent', cell: (c) => formatNumber(c.getValue()), meta: { align: 'right' } }),
    col.accessor('shortage', { header: 'Shortage', cell: (c) => <strong>{formatNumber(c.getValue())}</strong>, meta: { align: 'right' } }),
    ...(canRaise ? [col.display({
      id: 'qty', header: 'To indent',
      cell: (c) => (picked.has(c.row.original.key)
        ? <Input aria-label={`Quantity to indent of ${c.row.original.itemCode}`} type="number" min={0} step="0.0001" className="w-24" placeholder={String(c.row.original.shortage)}
          value={picked.get(c.row.original.key)!.qty} onChange={(e) => setQty(c.row.original.key, e.target.value)} />
        : null),
    })] : []),
    col.accessor('status', { header: 'Status', cell: (c) => <ShortageStatusBadge status={c.getValue()} /> }),
    ...(hide ? [] : [col.accessor('value', { header: 'Value', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } })]),
  ];

  return (
    <>
      <PageHeader title="Material Shortage List" description="What the open orders need from their BOMs against usable stock, open purchase orders and open indents, and items below their minimum stock level" />
      <Card className="mb-3 grid gap-3 sm:grid-cols-4">
        <Field label="Order" htmlFor="orderId">
          <RefSelect<DocRef & { isActive?: boolean }> id="orderId" endpoint="/orders" searchable allowEmpty emptyLabel="All orders" value={list.filters.orderId}
            label={(o) => o.docNo} onChange={(v) => list.setFilter('orderId', v ?? '')} />
        </Field>
        <Field label="Item" htmlFor="itemId">
          <RefSelect<Ref> id="itemId" endpoint="/masters/items" searchable allowEmpty emptyLabel="All items" value={list.filters.itemId}
            label={(i) => `${i.code} · ${i.name}`} onChange={(v) => list.setFilter('itemId', v ?? '')} />
        </Field>
        <Field label="Orders dated from" htmlFor="from"><Input id="from" type="date" value={list.filters.from ?? ''} onChange={(e) => list.setFilter('from', e.target.value)} /></Field>
        <Field label="Orders dated to" htmlFor="to"><Input id="to" type="date" value={list.filters.to ?? ''} onChange={(e) => list.setFilter('to', e.target.value)} /></Field>
      </Card>
      <ListTools list={list} filters={[STATUS, SOURCE]} savedFilters={false} exportPermission="pur.shortage.export" searchPlaceholder="Search item, order or party" />
      {data && (
        <div role="group" aria-label="Totals"><Card className="mb-3 flex flex-wrap gap-6 text-sm">
          <span>Short lines <strong>{data.summary.shortLines}</strong></span>
          <span>Quantity short <strong>{formatNumber(data.summary.shortQty)}</strong></span>
          {!hide && data.summary.shortValue !== undefined && <span>Value short <strong>{formatINR(data.summary.shortValue)}</strong></span>}
        </Card></div>
      )}
      {canRaise && (
        <Card className="mb-3 flex flex-wrap items-end gap-3">
          <Field label="Department" htmlFor="department">
            <Select id="department" value={department} onChange={(e) => setDepartment(e.target.value)}>
              {INDENT_DEPARTMENT_CODES.map((d) => <option key={d} value={d}>{INDENT_DEPARTMENTS[d]}</option>)}
            </Select>
          </Field>
          <Button disabled={!!problem || raise.isPending} onClick={() => raise.mutate()}>{raise.isPending ? 'Raising…' : `Raise indent${picked.size ? ` (${picked.size} line${picked.size > 1 ? 's' : ''})` : ''}`}</Button>
          {problem && picked.size > 0 && <span className="text-sm text-muted-foreground">{problem}.</span>}
          {!picked.size && <span className="text-sm text-muted-foreground">Tick short lines; leave the quantity blank to indent the whole shortage.</span>}
        </Card>
      )}
      <SaveError error={raise.error} />
      {made.length > 0 && (
        <Alert tone="success">
          Draft indent{made.length > 1 ? 's' : ''} raised: {made.map((m, i) => <span key={m.id}>{i > 0 && ', '}<Link className="underline" to={`/purchase/indents/${m.id}`}>{m.docNo}</Link></span>)}. Submit them for approval.
        </Alert>
      )}
      <DataTable columns={columns} rows={data?.items ?? []} total={data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} empty="Nothing is short for these filters." />
    </>
  );
}
