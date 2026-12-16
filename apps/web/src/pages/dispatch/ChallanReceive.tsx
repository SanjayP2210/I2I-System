import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { Challan } from '@/lib/types';
import { SaveError } from '@/components/form';
import { RefSelect } from '@/components/RefSelect';
import { Alert, Button, Card, Field, Input } from '@/components/ui';
import { formatNumber } from '@/lib/format';
import { canReceiveChallan, challanReceiveBody, challanReceiveError, ReceiveLine, receiveLines } from './challanForm';

/** Goods back against an issued returnable or sample challan (5e): the quantities and serial numbers, into a draft challan return GRN. */
export function ChallanReceive({ ch }: { ch: Challan }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [godownId, setGodownId] = useState<string | null>(null);
  const [lines, setLines] = useState<ReceiveLine[]>(() => receiveLines(ch));
  const [problem, setProblem] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => api<{ grnId: string }>(`/dispatch/challans/${ch.id}/receive`, { method: 'POST', json: challanReceiveBody(godownId!, lines) }),
    onSuccess: (r) => navigate(`/stores/grn/${r.grnId}`),
  });
  const set = (i: number, p: Partial<ReceiveLine>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...p } : l)));
  return (
    <>
      {!!ch.returnGrns?.length && (
        <Card className="mt-4 max-w-6xl text-sm">Returned on {ch.returnGrns.map((g) => <Link key={g.id} className="mr-2 underline" to={`/stores/grn/${g.id}`}>{g.docNo}</Link>)}</Card>
      )}
      {canReceiveChallan(user, ch) && (
        <Card className="mt-4 max-w-6xl space-y-3">
          <div className="text-sm font-medium">Receive goods back</div>
          <Field label="Godown" htmlFor="returnGodown" className="max-w-sm">
            <RefSelect<{ id: string; code: string; name: string }> id="returnGodown" endpoint="/masters/godowns" filter={{ branchId: user?.context.branch?.id }} value={godownId} onChange={setGodownId} label={(g) => `${g.code} · ${g.name}`} />
          </Field>
          {lines.map((l, i) => (
            <div key={l.challanLineId} className="grid items-end gap-2 sm:grid-cols-12">
              <div className="text-sm sm:col-span-4">{l.label}<div className="text-xs text-muted-foreground">{formatNumber(l.out)} still out</div></div>
              <Field label="Back now" htmlFor={`back-${i}`} className="sm:col-span-2"><Input id={`back-${i}`} type="number" min={0} max={l.out} step="any" value={l.qty} onChange={(e) => set(i, { qty: e.target.value })} /></Field>
              {l.serialsOut.length > 0 && (
                <div className="flex flex-wrap gap-1 sm:col-span-6">
                  {l.serialsOut.map((s) => (
                    <Button key={s} type="button" size="sm" variant={l.serials.includes(s) ? 'primary' : 'secondary'} aria-pressed={l.serials.includes(s)}
                      onClick={() => { const serials = l.serials.includes(s) ? l.serials.filter((x) => x !== s) : [...l.serials, s]; set(i, { serials, qty: String(Math.max(serials.length, l.serials.length === Number(l.qty || 0) ? 0 : Number(l.qty || 0))) }); }}>
                      <span className="font-mono text-xs">{s}</span>
                    </Button>
                  ))}
                </div>
              )}
            </div>
          ))}
          {problem && <Alert>{problem}</Alert>}
          <SaveError error={save.error} />
          <Button size="sm" disabled={save.isPending} onClick={() => { const why = challanReceiveError(godownId, lines); setProblem(why); if (!why) save.mutate(); }}>Make return GRN (draft)</Button>
        </Card>
      )}
    </>
  );
}
