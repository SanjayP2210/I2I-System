import { OPENING_STOCK_STATUS_LABEL, OpeningStockStatus, STOCK_TYPES, StockType } from '@erp/shared';
import { Badge } from '@/components/ui';

const TONE = { DR: 'neutral', SB: 'warning', AU: 'success', RJ: 'danger', CN: 'neutral' } as const;
/** Opening stock status as a badge with its word (13: never colour alone). */
export const OpeningStockBadge = ({ status }: { status: OpeningStockStatus }) => <Badge tone={TONE[status]}>{OPENING_STOCK_STATUS_LABEL[status]}</Badge>;
/** Stock type as a badge: fresh plain, QC hold amber, rejected red. */
export const StockTypeBadge = ({ type }: { type: StockType }) =>
  <Badge tone={type === 'FRESH' ? 'neutral' : type === 'QC_HOLD' ? 'warning' : 'danger'}>{STOCK_TYPES[type] ?? type}</Badge>;

export interface Ref { id: string; code: string; name: string }
export interface OpeningStockLine {
  id: string; seq: number; itemId: string; godownId: string; locationId: string | null; stockType: StockType; qty: string; rate?: string; value?: string;
  item: Ref & { uom: { code: string } | null }; godown: Ref; location: (Ref & { isRejected: boolean }) | null;
}
export interface OpeningStock {
  id: string; rowVersion: number; docNo: string | null; docDate: string; status: OpeningStockStatus; remarks: string | null; reason: string | null;
  totalQty: string; totalValue?: string; approvalStep: number | null; enteredBy: string | null; enteredByName: string | null; authByName: string | null; authAt: string | null;
  branch: Ref; voucherType: Ref; lines: OpeningStockLine[];
}
export type OpeningStockRow = Omit<OpeningStock, 'lines' | 'branch' | 'voucherType' | 'enteredByName' | 'authByName'> & { _count: { lines: number } };

const DOC_TONE: Record<string, 'neutral' | 'warning' | 'success' | 'danger'> = { DR: 'neutral', SB: 'warning', AU: 'success', RJ: 'danger', CN: 'neutral', CL: 'neutral' };
/** Gate pass or GRN status as a badge with its word (13: never colour alone). */
export const DocStatusBadge = ({ status, labels }: { status: string; labels: Record<string, string> }) => <Badge tone={DOC_TONE[status] ?? 'neutral'}>{labels[status] ?? status}</Badge>;
