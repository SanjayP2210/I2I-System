import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { createColumnHelper } from '@tanstack/react-table';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { MasterApprovalStatus } from '@erp/shared';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatNumber } from '@/lib/format';
import { DataTable, useServerList } from '@/components/DataTable';
import { ACTIVE_FILTER, APPROVAL_FILTER, ListTools } from '@/components/ListTools';
import { ApprovalBadge, MasterApprovalPanel } from '@/components/MasterApproval';
import { RefSelect } from '@/components/RefSelect';
import { SaveError } from '@/components/form';
import { ActiveBadge, Alert, Button, Card, Checkbox, Field, Input, Loading, PageHeader, Textarea } from '@/components/ui';
import { hidesCost } from '../stores/openingStockForm';
import { Ref } from '../purchase/purchaseForm';
import { emptyVendorPriceForm, formFromVendorPrice, VendorPrice, vendorPriceBody, VendorPriceForm, vendorPriceProblem } from '../purchase/poForm';

const PATH = '/masters/vendor-prices';
const col = createColumnHelper<VendorPrice>();

/**
 * /masters/vendor-prices: the vendor price master (12 Stores "Item Vendor Price"): a vendor's rate for an item from a
 * minimum quantity, valid from and to. A new or changed price waits for another user's approval; approved prices are a
 * PO line's default rate. A role that hides the purchase rate sees no rate.
 */
export function VendorPriceList() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const hide = hidesCost(user);
  const list = useServerList<VendorPrice>('vendor-price', PATH, ['approvalStatus', 'isActive', 'vendorId', 'itemId', 'validOn']);
  const columns = [
    col.accessor((r) => r.item.code, { id: 'item', header: 'Item', cell: (c) => <span><span className="font-mono text-xs">{c.getValue()}</span> · {c.row.original.item.name}</span> }),
    col.accessor((r) => r.vendor.name, { id: 'vendor', header: 'Vendor' }),
    col.accessor('vendorPartCode', { header: 'Vendor part code', cell: (c) => c.getValue() ?? '—' }),
    col.accessor((r) => r.uom.code, { id: 'uom', header: 'Unit' }),
    ...(hide ? [] : [col.accessor('rate', { header: 'Rate', cell: (c) => `${c.row.original.currency?.code ?? 'INR'} ${formatNumber(c.getValue() ?? 0)}`, meta: { align: 'right' } })]),
    col.accessor('minQty', { header: 'From qty', cell: (c) => formatNumber(c.getValue()), meta: { align: 'right' } }),
    col.accessor('validFrom', { header: 'Valid from', cell: (c) => formatDate(c.getValue()) }),
    col.accessor('validTo', { header: 'Valid to', cell: (c) => (c.getValue() ? formatDate(c.getValue()) : 'Open') }),
    col.accessor('approvalStatus', { header: 'Approval', cell: (c) => <ApprovalBadge status={c.getValue() as MasterApprovalStatus} /> }),
    col.accessor('isActive', { header: 'Status', cell: (c) => <ActiveBadge active={c.getValue()} /> }),
  ];
  return (
    <>
      <PageHeader title="Vendor Price Master" description="Vendors' rates by item, minimum quantity and validity; approved prices fill the rate on purchase orders"
        actions={can(user, 'mst.vendor_price.create') && !hide && <Link to={`${PATH}/new`}><Button><Plus className="h-4 w-4" /> New price</Button></Link>} />
      <Card className="mb-3 grid gap-3 sm:grid-cols-3">
        <Field label="Vendor" htmlFor="vendorId">
          <RefSelect<Ref & { isActive?: boolean }> id="vendorId" endpoint="/masters/parties" searchable allowEmpty emptyLabel="All vendors" value={list.filters.vendorId}
            label={(p) => `${p.code} · ${p.name}`} onChange={(v) => list.setFilter('vendorId', v ?? '')} />
        </Field>
        <Field label="Item" htmlFor="itemId">
          <RefSelect<Ref> id="itemId" endpoint="/masters/items" searchable allowEmpty emptyLabel="All items" value={list.filters.itemId}
            label={(i) => `${i.code} · ${i.name}`} onChange={(v) => list.setFilter('itemId', v ?? '')} />
        </Field>
        <Field label="Valid on" htmlFor="validOn"><Input id="validOn" type="date" value={list.filters.validOn ?? ''} onChange={(e) => list.setFilter('validOn', e.target.value)} /></Field>
      </Card>
      <ListTools list={list} filters={[APPROVAL_FILTER, ACTIVE_FILTER]} savedFilters={false} exportPermission="mst.vendor_price.export" searchPlaceholder="Search item, vendor or vendor part code" />
      <DataTable columns={columns} rows={list.query.data?.items ?? []} total={list.query.data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} onRowClick={(r) => navigate(`${PATH}/${r.id}`)} empty="No vendor prices yet." />
    </>
  );
}

/** /masters/vendor-prices/new and /:id: the price, its approval (Approve and Reject for another user) and Submit for a draft. */
export function VendorPricePage() {
  const { id = 'new' } = useParams();
  const isNew = id === 'new';
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const hide = hidesCost(user);
  const rec = useQuery({ queryKey: ['vendor-price', id], queryFn: () => api<VendorPrice>(`${PATH}/${id}`), enabled: !isNew });
  const p = rec.data;
  const [form, setForm] = useState<VendorPriceForm>(emptyVendorPriceForm());
  useEffect(() => { if (p) setForm(formFromVendorPrice(p)); }, [p]);
  const editable = !hide && (isNew ? can(user, 'mst.vendor_price.create') : can(user, 'mst.vendor_price.edit'));
  const done = async (r: VendorPrice) => {
    await qc.invalidateQueries({ queryKey: ['vendor-price'], refetchType: 'all' });
    if (isNew) navigate(`${PATH}/${r.id}`, { replace: true });
  };
  const save = useMutation({ mutationFn: () => api<VendorPrice>(isNew ? PATH : `${PATH}/${id}`, { method: isNew ? 'POST' : 'PUT', json: vendorPriceBody(form, p?.rowVersion) }), onSuccess: done });
  const submit = useMutation({ mutationFn: () => api<VendorPrice>(`${PATH}/${id}/submit`, { method: 'POST', json: { rowVersion: p!.rowVersion } }), onSuccess: done });
  const problem = vendorPriceProblem(form);
  if (!isNew && rec.isLoading) return <Loading />;
  if (rec.error) return <Alert>{errorText(rec.error)}</Alert>;
  return (
    <>
      <PageHeader title={isNew ? 'New vendor price' : `${p!.item.code} from ${p!.vendor.name}`} description="Saved prices wait for another user's approval; only approved prices fill purchase orders" />
      {p && <MasterApprovalPanel record={p} path={PATH} queryKey="vendor-price" approvePerm="mst.vendor_price.approve" backTo={PATH} />}
      {p?.approvalStatus === 'DRAFT' && can(user, 'mst.vendor_price.edit') && (
        <Card className="mb-4 flex items-center gap-3"><span className="text-sm">Draft: not sent for approval yet.</span><Button size="sm" disabled={submit.isPending} onClick={() => submit.mutate()}>Submit for approval</Button><SaveError error={submit.error} /></Card>
      )}
      <form className="max-w-4xl space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <fieldset disabled={!editable} className="space-y-4">
          <Card className="grid gap-3 sm:grid-cols-3">
            <Field label="Vendor" htmlFor="vendorId" className="sm:col-span-2">
              <RefSelect<Ref & { isActive?: boolean }> id="vendorId" endpoint="/masters/parties" filter={{ usable: 'true' }} searchable value={form.vendorId} label={(v) => `${v.code} · ${v.name}`}
                current={p?.vendor ?? null} disabled={!editable} onChange={(v) => setForm({ ...form, vendorId: v ?? '' })} />
            </Field>
            <Field label="Vendor part code" htmlFor="vendorPartCode"><Input id="vendorPartCode" maxLength={60} value={form.vendorPartCode} onChange={(e) => setForm({ ...form, vendorPartCode: e.target.value })} /></Field>
            <Field label="Item" htmlFor="itemId" className="sm:col-span-2" hint={p ? `Unit: ${p.uom.code}` : 'The price is per the item\'s unit'}>
              <RefSelect<Ref> id="itemId" endpoint="/masters/items" filter={{ usable: 'true' }} searchable value={form.itemId} label={(i) => `${i.code} · ${i.name}`}
                current={p?.item ?? null} disabled={!editable} onChange={(v) => setForm({ ...form, itemId: v ?? '' })} />
            </Field>
            <Field label="Currency" htmlFor="currencyId">
              <RefSelect<Ref & { isActive?: boolean }> id="currencyId" endpoint="/masters/currencies" allowEmpty emptyLabel="INR" value={form.currencyId} label={(c) => c.code}
                current={p?.currency ? { ...p.currency, name: p.currency.code } : null} disabled={!editable} onChange={(v) => setForm({ ...form, currencyId: v ?? '' })} />
            </Field>
            {!hide && <Field label="Rate" htmlFor="rate"><Input id="rate" type="number" min={0} step="0.0001" value={form.rate} onChange={(e) => setForm({ ...form, rate: e.target.value })} /></Field>}
            <Field label="From quantity" htmlFor="minQty" hint="The price applies from this quantity"><Input id="minQty" type="number" min={0} step="0.0001" value={form.minQty} onChange={(e) => setForm({ ...form, minQty: e.target.value })} /></Field>
            <Field label="Valid from" htmlFor="validFrom"><Input id="validFrom" type="date" value={form.validFrom} onChange={(e) => setForm({ ...form, validFrom: e.target.value })} /></Field>
            <Field label="Valid to" htmlFor="validTo" hint="Blank: open"><Input id="validTo" type="date" value={form.validTo} onChange={(e) => setForm({ ...form, validTo: e.target.value })} /></Field>
            <Field label="Remarks" htmlFor="remarks" className="sm:col-span-3"><Textarea id="remarks" rows={2} maxLength={500} value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} /></Field>
            <label className="flex items-center gap-2 text-sm"><Checkbox checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} /> Active</label>
            <label className="flex items-center gap-2 text-sm"><Checkbox checked={form.draft} onChange={(e) => setForm({ ...form, draft: e.target.checked })} /> Keep as draft (not sent for approval)</label>
          </Card>
        </fieldset>
        {editable && problem && <p className="text-sm text-muted-foreground">{problem}.</p>}
        <SaveError error={save.error} />
        <div className="flex gap-2">
          {editable && <Button type="submit" disabled={save.isPending || !!problem}>{save.isPending ? 'Saving…' : form.draft ? 'Save draft' : 'Save and submit for approval'}</Button>}
          <Link to={PATH}><Button type="button" variant="ghost">Back to list</Button></Link>
        </div>
      </form>
    </>
  );
}
