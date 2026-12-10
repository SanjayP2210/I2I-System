import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDateTime } from '@/lib/format';
import { MasterApprovalFields, Page } from '@/lib/types';
import { Alert, Card, PageHeader } from '@/components/ui';

type Row = MasterApprovalFields & { id: string; code: string; name: string; updatedAt: string };
const SECTIONS = [
  { label: 'Parties', path: '/masters/parties', perm: 'mst.party.approve' },
  { label: 'Items', path: '/masters/items', perm: 'mst.item.approve' },
  { label: 'Ledgers', path: '/masters/ledgers', perm: 'mst.ledger.approve' },
] as const;

function Section({ label, path }: { label: string; path: string }) {
  const { user } = useAuth();
  const list = useQuery({ queryKey: [path.split('/')[2], 'pending'], queryFn: () => api<Page<Row>>(`${path}?approvalStatus=SUBMITTED&pageSize=100`) });
  const items = list.data?.items ?? [];
  return (
    <Card className="space-y-2">
      <h2 className="text-sm font-semibold">{label} <span className="text-muted-foreground">({list.data?.total ?? 0})</span></h2>
      {list.error ? <Alert>Could not load {label.toLowerCase()}.</Alert> : !items.length && <p className="text-sm text-muted-foreground">{list.isLoading ? 'Loading…' : 'Nothing waiting.'}</p>}
      <ul className="divide-y text-sm">
        {items.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <Link className="font-medium underline-offset-2 hover:underline" to={`${path}/${r.id}`}>{r.name} <span className="font-mono text-xs text-muted-foreground">{r.code}</span></Link>
            <span className="text-xs text-muted-foreground">
              {r.enteredBy === user?.userId ? 'Entered by you: another user approves it' : `Entered by ${r.enteredByName ?? 'unknown'}`} · {formatDateTime(r.updatedAt)}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** /masters/approvals: masters waiting for approval that this user may approve. */
export default function PendingApprovals() {
  const { user } = useAuth();
  const sections = SECTIONS.filter((s) => can(user, s.perm));
  return (
    <>
      <PageHeader title="Pending Approvals" description="New and changed masters waiting for approval. Open one to approve or reject it; the person who entered it cannot approve it." />
      {!user?.masterApprovalRequired && <div className="mb-4"><Alert tone="info">Master approval is off in Settings: new masters are approved as they are saved.</Alert></div>}
      <div className="max-w-4xl space-y-4">{sections.map((s) => <Section key={s.path} label={s.label} path={s.path} />)}</div>
    </>
  );
}
