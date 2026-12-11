import { useState } from 'react';
import { createColumnHelper } from '@tanstack/react-table';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { stockLevelRefusal } from '@erp/shared';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatNumber } from '@/lib/format';
import { DataTable, useServerList } from '@/components/DataTable';
import { ListTools } from '@/components/ListTools';
import { RefSelect } from '@/components/RefSelect';
import { SaveError } from '@/components/form';
import { ActiveBadge, Button, Card, Checkbox, Field, Input, PageHeader } from '@/components/ui';
import { Ref } from './purchaseForm';

interface Level {
  id: string; rowVersion: number; itemId: string; godownId: string; minQty: string; maxQty: string; batchQty: string; isActive: boolean; stockQty: number;
  item: Ref & { uom: { code: string } | null }; godown: Ref;
}
interface LevelForm { id: string | null; rowVersion?: number; itemId: string; godownId: string; minQty: string; maxQty: string; batchQty: string; isActive: boolean; current?: Level }
const blank = (): LevelForm => ({ id: null, itemId: '', godownId: '', minQty: '', maxQty: '', batchQty: '', isActive: true });
const col = createColumnHelper<Level>();

/**
 * /purchase/stock-levels: minimum, maximum and batch quantity of an item in a godown of the branch. An item whose usable
 * stock (plus what is on order or indent for stock) falls below its minimum joins the Material Shortage List, asking
 * for enough to reach the maximum in whole batches. Added and changed in the panel above the list (no pop-up).
 */
export default function StockLevels() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const list = useServerList<Level>('stock-level', '/purchase/stock-levels', ['godownId']);
  const [form, setForm] = useState<LevelForm>(blank());
  const canSave = form.id ? can(user, 'pur.stock_level.edit') : can(user, 'pur.stock_level.create');
  const n = (v: string) => (v.trim() === '' ? 0 : Number(v));
  const problem = !form.itemId || !form.godownId ? 'Choose the item and the godown'
    : form.minQty.trim() === '' ? 'Enter the minimum'
      : stockLevelRefusal({ minQty: n(form.minQty), maxQty: n(form.maxQty), batchQty: n(form.batchQty) });
  const save = useMutation({
    mutationFn: () => api<Level>(form.id ? `/purchase/stock-levels/${form.id}` : '/purchase/stock-levels', {
      method: form.id ? 'PUT' : 'POST',
      json: { itemId: form.itemId, godownId: form.godownId, minQty: n(form.minQty), maxQty: n(form.maxQty), batchQty: n(form.batchQty), isActive: form.isActive, ...(form.id ? { rowVersion: form.rowVersion } : {}) },
    }),
    onSuccess: async () => { setForm(blank()); await qc.invalidateQueries({ queryKey: ['stock-level'] }); await qc.invalidateQueries({ queryKey: ['shortage'] }); },
  });
  const edit = (l: Level) => setForm({ id: l.id, rowVersion: l.rowVersion, itemId: l.itemId, godownId: l.godownId, minQty: String(Number(l.minQty)), maxQty: Number(l.maxQty) ? String(Number(l.maxQty)) : '', batchQty: Number(l.batchQty) ? String(Number(l.batchQty)) : '', isActive: l.isActive, current: l });
  const branchId = user?.context.branch?.id;

  const columns = [
    col.accessor((r) => r.item.code, { id: 'item', header: 'Item', cell: (c) => <span><span className="font-mono text-xs">{c.getValue()}</span> · {c.row.original.item.name}</span> }),
    col.accessor((r) => r.godown.code, { id: 'godown', header: 'Godown' }),
    col.accessor('minQty', { header: 'Minimum', cell: (c) => formatNumber(c.getValue()), meta: { align: 'right' } }),
    col.accessor('maxQty', { header: 'Maximum', cell: (c) => (Number(c.getValue()) ? formatNumber(c.getValue()) : '—'), meta: { align: 'right' } }),
    col.accessor('batchQty', { header: 'Batch', cell: (c) => (Number(c.getValue()) ? formatNumber(c.getValue()) : '—'), meta: { align: 'right' } }),
    col.accessor('stockQty', { header: 'Usable stock here', cell: (c) => `${formatNumber(c.getValue())} ${c.row.original.item.uom?.code ?? ''}`, meta: { align: 'right' } }),
    col.accessor('isActive', { header: 'Status', cell: (c) => <ActiveBadge active={c.getValue()} /> }),
  ];

  return (
    <>
      <PageHeader title="Minimum Stock Levels" description="Minimum, maximum and batch quantity per item and godown; items below the minimum join the shortage list" />
      {(can(user, 'pur.stock_level.create') || (form.id && can(user, 'pur.stock_level.edit'))) && (
        <form className="mb-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <Card className="grid items-end gap-3 sm:grid-cols-[2fr_1fr_7rem_7rem_7rem_auto]">
            <Field label="Item" htmlFor="itemId">
              <RefSelect<Ref> id="itemId" endpoint="/masters/items" filter={{ usable: 'true' }} searchable value={form.itemId} disabled={!!form.id}
                label={(i) => `${i.code} · ${i.name}`} current={form.current?.item} onChange={(v) => setForm({ ...form, itemId: v ?? '' })} />
            </Field>
            <Field label="Godown" htmlFor="godownId">
              <RefSelect<Ref> id="godownId" endpoint="/masters/godowns" filter={branchId ? { branchId } : undefined} value={form.godownId} disabled={!!form.id}
                label={(g) => `${g.code} · ${g.name}`} current={form.current?.godown} onChange={(v) => setForm({ ...form, godownId: v ?? '' })} />
            </Field>
            <Field label="Minimum" htmlFor="minQty"><Input id="minQty" type="number" min={0} step="0.0001" value={form.minQty} onChange={(e) => setForm({ ...form, minQty: e.target.value })} /></Field>
            <Field label="Maximum" htmlFor="maxQty" hint="Blank: none"><Input id="maxQty" type="number" min={0} step="0.0001" value={form.maxQty} onChange={(e) => setForm({ ...form, maxQty: e.target.value })} /></Field>
            <Field label="Batch" htmlFor="batchQty" hint="Order in multiples"><Input id="batchQty" type="number" min={0} step="0.0001" value={form.batchQty} onChange={(e) => setForm({ ...form, batchQty: e.target.value })} /></Field>
            <div className="flex flex-col gap-2">
              <label className="flex items-center gap-1 text-xs"><Checkbox checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} /> Active</label>
              <div className="flex gap-2">
                <Button type="submit" size="sm" disabled={!canSave || !!problem || save.isPending}>{form.id ? 'Save level' : 'Add level'}</Button>
                {form.id && <Button type="button" size="sm" variant="ghost" onClick={() => setForm(blank())}>New</Button>}
              </div>
            </div>
          </Card>
          {problem && (form.itemId || form.minQty) && <p className="mt-1 text-sm text-muted-foreground">{problem}.</p>}
          <SaveError error={save.error} />
        </form>
      )}
      <ListTools list={list} savedFilters={false} searchPlaceholder="Search item code or name" />
      <DataTable columns={columns} rows={list.query.data?.items ?? []} total={list.query.data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} onRowClick={can(user, 'pur.stock_level.edit') ? edit : undefined}
        empty="No stock levels in this branch yet." />
    </>
  );
}
