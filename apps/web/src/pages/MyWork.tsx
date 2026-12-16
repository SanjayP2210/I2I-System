import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, errorText } from '@/lib/api';
import { formatDate, formatINR } from '@/lib/format';
import { MyWorkGroup } from '@/lib/types';
import { Alert, Badge, Card, Loading, PageHeader } from '@/components/ui';

/** /my-work: documents and masters waiting for me to approve, and sales follow-ups and hand-offs (5f), grouped by type, oldest first, with their age. */
export default function MyWork() {
  const work = useQuery({ queryKey: ['my-work'], queryFn: () => api<{ groups: MyWorkGroup[]; total: number }>('/my-work'), refetchInterval: 60_000 });
  if (work.isLoading) return <Loading />;
  if (work.error) return <Alert>{errorText(work.error)}</Alert>;
  const { groups, total } = work.data!;
  return (
    <>
      <PageHeader title="My work" description={total ? `${total} waiting for you, in every branch you work in` : 'Nothing is waiting for you'} />
      {!groups.length && <Alert tone="info">You are all caught up. Items appear here when someone submits a document or master that you may approve, or a follow-up of yours is due.</Alert>}
      <div className="max-w-5xl space-y-4">
        {groups.map((g) => (
          <Card key={g.type} className="space-y-2 p-0">
            <h2 className="px-4 pt-3 text-sm font-semibold">{g.label} <span className="text-muted-foreground">({g.items.length})</span></h2>
            <table className="w-full text-sm">
              <thead className="bg-muted/60 text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr><th className="px-4 py-2">Number</th><th className="px-4 py-2">Party</th><th className="px-4 py-2">Branch</th><th className="px-4 py-2 text-right">Amount</th><th className="px-4 py-2">Waiting since</th><th className="px-4 py-2 text-right">Age</th></tr>
              </thead>
              <tbody>
                {g.items.map((i) => (
                  <tr key={i.id} className="border-t border-border">
                    <td className="px-4 py-2"><Link className="font-mono text-xs underline-offset-2 hover:underline" to={i.link}>{i.number}</Link>{i.step ? <span className="ml-2 text-xs text-muted-foreground">step {i.step}</span> : null}</td>
                    <td className="px-4 py-2">{i.party ?? '—'}</td>
                    <td className="px-4 py-2">{i.branch ?? 'All'}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{Number(i.amount) ? formatINR(i.amount) : '—'}</td>
                    <td className="px-4 py-2">{formatDate(i.waitingSince)}</td>
                    <td className="px-4 py-2 text-right"><Badge tone={i.ageDays >= 3 ? 'danger' : i.ageDays >= 1 ? 'warning' : 'neutral'}>{i.ageDays === 0 ? 'Today' : `${i.ageDays} day${i.ageDays === 1 ? '' : 's'}`}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        ))}
      </div>
    </>
  );
}
