import { ORDER_STATUSES, ORDER_TYPES, OrderType } from '@erp/shared';
import { createColumnHelper } from '@tanstack/react-table';
import { Badge } from '@/components/ui';
import { FilterDef } from '@/components/ListTools';
import { formatDate, formatINR } from '@/lib/format';
import { Order, OrderRow } from '@/lib/types';
import { OrderBomBadge } from '../production/productionUi';

const TONE = { B: 'warning', A: 'success', H: 'danger', PE: 'info', E: 'info', F: 'neutral', X: 'neutral', D: 'neutral', OB: 'neutral' } as const;

/** Status as a coloured badge with its word (13: never colour alone); a draft from a quotation says so. */
export const OrderStatusBadge = ({ status, draft }: { status: Order['status']; draft?: boolean }) =>
  draft ? <Badge tone="neutral">Draft</Badge> : <Badge tone={TONE[status]}>{ORDER_STATUSES[status]}</Badge>;

export const orderTypeName = (code: string) => ORDER_TYPES[code as OrderType]?.name ?? code;

export const ORDER_STATUS_FILTER: FilterDef = { key: 'status', label: 'Status', options: (Object.keys(ORDER_STATUSES) as Order['status'][]).map((s) => [s, ORDER_STATUSES[s]] as const) };
export const ORDER_TYPE_FILTER: FilterDef = { key: 'orderType', label: 'Order type', options: (Object.keys(ORDER_TYPES) as OrderType[]).map((k) => [k, ORDER_TYPES[k].name] as const) };

const col = createColumnHelper<OrderRow>();
export const orderColumns = [
  col.accessor('docNo', { header: 'Number', cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span> }),
  col.accessor('docDate', { header: 'Date', cell: (c) => formatDate(c.getValue()) }),
  col.accessor((r) => r.party.name, { id: 'party', header: 'Party', cell: (c) => <span className="font-medium">{c.getValue()}</span> }),
  col.accessor('poNo', { header: 'Customer PO', cell: (c) => c.getValue() ?? '—' }),
  col.accessor('orderType', { header: 'Type', cell: (c) => orderTypeName(c.getValue()) }),
  col.accessor('deliveryDate', { header: 'Delivery', cell: (c) => (c.getValue() ? formatDate(c.getValue()!) : '—') }),
  col.accessor('status', { header: 'Status', cell: (c) => <span className="inline-flex gap-1"><OrderStatusBadge status={c.getValue()} draft={c.row.original.draft} />{c.row.original.clearedAt && <Badge tone="success">Cleared</Badge>}</span> }),
  col.accessor('bomStatus', { header: 'BOM', cell: (c) => (['A', 'H', 'PE'].includes(c.row.original.status) ? <OrderBomBadge status={c.getValue()} /> : '—') }),
  col.accessor('grandTotal', { header: 'Total', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } }),
];
