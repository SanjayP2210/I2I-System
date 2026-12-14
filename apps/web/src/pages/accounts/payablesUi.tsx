import type { ReactNode } from 'react';
import { MATCH_LINE_STATUSES, MATCH_STATUSES, MatchLineStatus, MatchStatus } from '@erp/shared';
import { Badge, Card } from '@/components/ui';

const MATCH_TONE = { MATCHED: 'success', MISMATCH: 'danger', OVERRIDDEN: 'warning' } as const;
const LINE_TONE = { OK: 'success', QTY: 'danger', RATE: 'danger', QTY_RATE: 'danger' } as const;

/** A bill's three-way match as a badge with its word (13: never colour alone). */
export const MatchBadge = ({ status }: { status: MatchStatus }) => <Badge tone={MATCH_TONE[status] ?? 'neutral'}>{MATCH_STATUSES[status] ?? status}</Badge>;
export const MatchLineBadge = ({ status }: { status: MatchLineStatus }) => <Badge tone={LINE_TONE[status] ?? 'neutral'}>{MATCH_LINE_STATUSES[status] ?? status}</Badge>;

/** The totals strip above a list or report. */
export function TotalsBar({ children }: { children: ReactNode }) {
  return <div role="group" aria-label="Totals"><Card className="mb-3 flex flex-wrap gap-6 text-sm">{children}</Card></div>;
}

/** A plain table in a card, with a heading: the record pages' line and settlement grids. */
export function GridCard({ title, head, children }: { title?: string; head: ReactNode[]; children: ReactNode }) {
  return (
    <Card className="overflow-x-auto p-0">
      {title && <h2 className="px-3 pt-3 text-sm font-semibold">{title}</h2>}
      <table className="w-full text-sm">
        <thead className="bg-muted/60 text-left text-xs uppercase tracking-wide text-muted-foreground">
          <tr>{head.map((h, i) => <th key={i} className="px-3 py-2">{h}</th>)}</tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </Card>
  );
}

export const Td = ({ children, right, mono }: { children?: ReactNode; right?: boolean; mono?: boolean }) => (
  <td className={`px-3 py-2${right ? ' text-right' : ''}${mono ? ' font-mono text-xs' : ''}`}>{children}</td>
);
