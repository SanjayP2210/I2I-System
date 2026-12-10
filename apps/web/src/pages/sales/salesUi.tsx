import { SALES_DOC_STATUSES, STATUS_LABEL, withRevision } from '@erp/shared';
import { createColumnHelper } from '@tanstack/react-table';
import { Badge } from '@/components/ui';
import { FilterDef } from '@/components/ListTools';
import { formatDate, formatINR } from '@/lib/format';
import { SalesDoc, SalesDocRow } from '@/lib/types';

const TONE = { DR: 'neutral', SB: 'warning', AU: 'success', RJ: 'danger', CL: 'info', CN: 'neutral' } as const;

/** Status as a coloured badge with its word (13: never colour alone). */
export const StatusBadge = ({ status }: { status: SalesDoc['status'] }) => <Badge tone={TONE[status]}>{STATUS_LABEL[status]}</Badge>;

export const STATUS_FILTER: FilterDef = { key: 'status', label: 'Status', options: SALES_DOC_STATUSES.map((s) => [s, STATUS_LABEL[s]] as const) };

const col = createColumnHelper<SalesDocRow>();
export const salesColumns = (accepted: boolean) => [
  col.accessor((r) => (r.revision !== undefined ? withRevision(r.docNo, r.revision) : r.docNo), { id: 'docNo', header: 'Number', cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span> }),
  col.accessor('docDate', { header: 'Date', cell: (c) => formatDate(c.getValue()) }),
  col.accessor((r) => r.party.name, { id: 'party', header: 'Party', cell: (c) => <span className="font-medium">{c.getValue()}</span> }),
  col.accessor('status', { header: 'Status', cell: (c) => <span className="inline-flex gap-1"><StatusBadge status={c.getValue()} />{accepted && c.row.original.acceptedAt && <Badge tone="success">Accepted</Badge>}</span> }),
  col.accessor('grandTotal', { header: 'Total', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } }),
];
