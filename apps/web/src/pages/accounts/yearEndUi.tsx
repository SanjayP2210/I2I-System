import { Link } from 'react-router-dom';
import type { AccDocStatus, CloseCheck, YearCloseStatus, YearState } from '@erp/shared';
import { formatINR, formatNumber } from '@/lib/format';
import { Badge } from '@/components/ui';

export interface YearRun {
  id: string; status: YearCloseStatus; softClosedBy: string | null; softClosedAt: string | null; hardClosedBy: string | null; hardClosedAt: string | null; reason: string | null;
  reopenedBy: string | null; reopenedAt: string | null; reopenReason: string | null;
}
export interface YearRow { id: string; code: string; startDate: string; endDate: string; isCurrent: boolean; isOpen: boolean; closeState: YearState; rowVersion: number; runs: YearRun[] }
export interface YearChecks { fyCode: string; closeState: YearState; rowVersion: number; checks: CloseCheck[]; canClose: boolean; needsAcknowledge: boolean }
export type ProofSection = 'ledgers' | 'items' | 'stock' | 'layers';
export interface ProofTotals { section: ProofSection; rows: number; differences: number; match: boolean; closing?: number; opening?: number; difference?: number }
export interface YearCloseDetail {
  id: string; fyCode: string; nextFyCode: string; yearEnd: string; status: YearCloseStatus; closeState: YearState; rowVersion: number; remarks: string | null; checks: CloseCheck[] | null; amount: string;
  enteredBy: string | null; enteredByName: string | null; submittedAt: string | null; authByName: string | null; authAt: string | null; reason: string | null; reopenedByName: string | null; reopenedAt: string | null; reopenReason: string | null;
  branches: { id: string; branchCode: string; branchName: string; income: string; expense: string; result: string; stockValue?: string; voucherNo: string | null }[];
  /** The closing stock of each branch of the user: its value, what the books hold, its journal and what is still to do. */
  closingStock?: { branchId: string; branchCode: string; value?: number; booked?: number; problem: string | null; journal: { id: string; docNo: string | null; status: AccDocStatus } | null; reversalNo: string | null }[];
  proof: { pass: boolean; sections: ProofTotals[] } | null;
}
export interface ProofRow {
  key: string; branchCode: string; match: boolean; closing?: number; opening?: number; difference?: number; closingQty?: number; openingQty?: number; code?: string; name?: string; group?: string;
  kind?: string; partyCode?: string; partyName?: string; docNo?: string | null; docDate?: string; dueDate?: string | null; ageDays?: number;
  itemCode?: string; itemName?: string; godownCode?: string; locationCode?: string | null; stockType?: string; layer?: number;
}

export const PROOF_LABEL: Record<ProofSection, string> = { ledgers: 'Ledgers', items: 'Open bills and money on account', stock: 'Stock by godown and type', layers: 'FIFO layers' };
export const stateTone = (s: YearState) => (s === 'HARD' ? 'neutral' : s === 'SOFT' ? 'warning' : 'success') as 'neutral' | 'warning' | 'success';

/** How a check reads: its word as well as its colour (13). */
export function checkState(c: Pick<CloseCheck, 'pass' | 'level'>): { tone: 'success' | 'danger' | 'warning' | 'info'; label: string } {
  if (c.level === 'INFO') return { tone: 'info', label: 'Carries forward' };
  if (c.pass) return { tone: 'success', label: 'Passed' };
  return c.level === 'BLOCK' ? { tone: 'danger', label: 'Blocks the close' } : { tone: 'warning', label: 'Confirm' };
}

/** One pre-close check with what to look at, each linked to its page. */
export function CheckRow({ check }: { check: CloseCheck }) {
  const s = checkState(check);
  return (
    <li className="py-2 text-sm">
      <div className="flex flex-wrap items-center gap-2"><Badge tone={s.tone}>{s.label}</Badge><strong>{check.label}</strong><span className="text-muted-foreground">{check.message}</span></div>
      {!!check.details.length && (
        <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1 pl-2 text-xs">
          {check.details.map((d, i) => {
            const text = `${d.label}${d.count !== undefined ? `: ${formatNumber(d.count)}` : ''}${d.amount !== undefined ? `: ${formatINR(d.amount)}` : ''}`;
            return <li key={i}>{d.link ? <Link className="text-primary underline" to={d.link}>{text}</Link> : text}</li>;
          })}
        </ul>
      )}
    </li>
  );
}
