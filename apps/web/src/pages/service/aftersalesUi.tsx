import { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, errorText } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { RefSelect } from '@/components/RefSelect';
import { Alert, Button, Card, Field, Loading } from '@/components/ui';
import { WarrantyBadge } from './WarrantyRegister';
import { InvoiceGoods, InvoiceRef, SoldLine, SoldSerial } from './aftersalesForm';

/** Picks the issued invoice of an after-sales document (searched by number or customer). */
export function InvoicePick({ path, value, onChange, current, disabled }: { path: string; value: string | null; onChange: (id: string | null) => void; current?: InvoiceRef | null; disabled?: boolean }) {
  return (
    <Field label="Invoice" htmlFor="invoiceId" className="sm:col-span-2">
      <RefSelect<InvoiceRef> id="invoiceId" endpoint={`${path}/invoices`} searchable disabled={disabled} value={value} onChange={onChange} label={(i) => `${i.docNo} · ${i.party.name}`} current={current ?? null} />
    </Field>
  );
}

export const useInvoiceGoods = (path: string, invoiceId: string | null, on: string) => useQuery({
  queryKey: ['invoice-goods', path, invoiceId, on], queryFn: () => api<InvoiceGoods>(`${path}/invoices/${invoiceId}?on=${on}`), enabled: !!invoiceId && !!on,
});

/** The invoice's goods with their warranty on the date: add a serial number (one unit) or an item to the document. */
export function InvoiceGoodsCard({ goods, loading, error, used, onAdd }: {
  goods: InvoiceGoods | undefined; loading: boolean; error: unknown; used: (string | null)[]; onAdd: (l: SoldLine, s?: SoldSerial) => void;
}) {
  if (loading) return <Loading />;
  if (error) return <Alert>{errorText(error)}</Alert>;
  if (!goods) return null;
  return (
    <Card className="space-y-2">
      <div className="text-sm font-medium">Goods on invoice {goods.docNo} of {formatDate(goods.docDate)}, {goods.party.name}</div>
      {goods.lines.map((l) => (
        <div key={l.id} className="space-y-1 border-b pb-2 text-sm last:border-0">
          <div className="flex flex-wrap items-center gap-2">
            <span>{l.item.code} · {l.item.name}</span><span className="text-muted-foreground">Qty {Number(l.qty)}</span>
            <WarrantyBadge status={l.warranty} />
            <Button type="button" size="sm" variant="ghost" onClick={() => onAdd(l)}>Add {l.item.code}</Button>
          </div>
          <div className="flex flex-wrap gap-2">
            {l.serials.map((s) => (
              <Button key={s.id} type="button" size="sm" variant="secondary" disabled={used.includes(s.id)} onClick={() => onAdd(l, s)}>
                <span className="font-mono text-xs">{s.serialNo}</span> <WarrantyBadge status={s.warranty} />
              </Button>
            ))}
          </div>
        </div>
      ))}
    </Card>
  );
}

/** A plain table of a document's lines. */
export function LineTable({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <Card className="overflow-x-auto p-0">
      <table className="w-full text-sm">
        <thead><tr className="border-b text-left text-xs text-muted-foreground">{head.map((h) => <th key={h} className="p-2">{h}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i} className="border-b last:border-0">{r.map((c, j) => <td key={j} className="p-2">{c}</td>)}</tr>)}</tbody>
      </table>
    </Card>
  );
}
