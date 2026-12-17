import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { YEAR_CLOSE_STATUSES, YEAR_STATES } from '@erp/shared';
import { fyLabel } from '@/lib/workContext';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatDateTime } from '@/lib/format';
import { SaveError } from '@/components/form';
import { Alert, Badge, Button, Card, Checkbox, Field, Loading, PageHeader, Textarea } from '@/components/ui';
import { GridCard, Td } from './payablesUi';
import { CheckRow, stateTone, YearChecks, YearCloseDetail, YearRow } from './yearEndUi';

const PATH = '/accounts/year-end';

/**
 * /accounts/year-end (6a, docs/17): every financial year with its state, and the close wizard of the chosen one:
 * step 1 the pre-close checks, step 2 the soft close, step 3 the hard close by an Admin (on the close's own page).
 */
export default function YearEnd() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const chosen = params.get('fy');
  const years = useQuery({ queryKey: ['year-end'], queryFn: () => api<{ items: YearRow[] }>(PATH) });
  const year = years.data?.items.find((y) => y.code === chosen);
  const live = year?.runs.find((r) => r.status === 'SOFT' || r.status === 'HARD');
  const checks = useQuery({ queryKey: ['year-end', 'checks', chosen], queryFn: () => api<YearChecks>(`${PATH}/checks?fyCode=${chosen}`), enabled: !!year && year.closeState !== 'HARD' });
  const [remarks, setRemarks] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const soft = useMutation({
    mutationFn: () => api<YearCloseDetail>(`${PATH}/soft-close`, { method: 'POST', json: { fyCode: chosen, rowVersion: year!.rowVersion, remarks: remarks.trim() || undefined, acknowledgeWarnings: confirmed } }),
    onSuccess: async (r) => { await qc.invalidateQueries({ queryKey: ['year-end'] }); navigate(`${PATH}/${r.id}`); },
  });
  if (years.isLoading) return <Loading />;
  if (years.error) return <Alert>{errorText(years.error)}</Alert>;
  const c = checks.data;
  return (
    <>
      <PageHeader title="Year-end Closing" description="Close a financial year and carry its balances, open bills and stock into the next one. Nothing is typed again." />
      <div className="max-w-6xl space-y-4">
        <GridCard title="Financial years" head={['Year', 'Period', 'State', 'Last close', '']}>
          {years.data!.items.map((y) => {
            const last = y.runs[0];
            return (
              <tr key={y.id} className="border-t border-border">
                <Td>{fyLabel(y.code)}{y.isCurrent && <span className="ml-2"><Badge tone="info">Current</Badge></span>}</Td>
                <Td>{formatDate(y.startDate)} to {formatDate(y.endDate)}</Td>
                <Td><Badge tone={stateTone(y.closeState)}>{YEAR_STATES[y.closeState]}</Badge></Td>
                <Td>{last ? <Link className="text-primary underline" to={`${PATH}/${last.id}`}>{YEAR_CLOSE_STATUSES[last.status]} · {formatDateTime(last.reopenedAt ?? last.hardClosedAt ?? last.softClosedAt)}</Link> : '—'}</Td>
                <Td right><Button size="sm" variant="secondary" onClick={() => { setConfirmed(false); setParams({ fy: y.code }); }}>{y.closeState === 'HARD' ? 'View' : 'Check and close'}</Button></Td>
              </tr>
            );
          })}
        </GridCard>

        {year && live && (
          <Alert tone="info">
            {fyLabel(year.code)} is {YEAR_STATES[year.closeState].toLowerCase()}. <Link className="underline" to={`${PATH}/${live.id}`}>{live.status === 'SOFT' ? 'Open it to hard close, send back or re-open' : 'Open it to see the carry-forward proof or re-open it'}</Link>.
          </Alert>
        )}
        {year && checks.isLoading && year.closeState !== 'HARD' && <Loading label="Checking the year…" />}
        {checks.error && <Alert>{errorText(checks.error)}</Alert>}
        {year && c && (
          <Card className="space-y-3">
            <h2 className="text-sm font-semibold">Step 1. Pre-close checks of {fyLabel(year.code)}</h2>
            <ul className="divide-y divide-border">{c.checks.map((k) => <CheckRow key={k.code} check={k} />)}</ul>
            <Button size="sm" variant="secondary" disabled={checks.isFetching} onClick={() => checks.refetch()}>{checks.isFetching ? 'Checking…' : 'Check again'}</Button>
          </Card>
        )}
        {year && c && year.closeState === 'OPEN' && can(user, 'acc.year_close.create') && (
          <Card className="space-y-3">
            <h2 className="text-sm font-semibold">Step 2. Soft close</h2>
            <p className="text-sm text-muted-foreground">After the soft close the year takes only adjustment journals and stock journals, each approved by another user. It also proposes a closing-stock journal for each branch from the Stock Valuation, for Accounts to check and approve. An Admin then hard closes it: the year is locked and its profit or loss goes to reserves.</p>
            <Field label="Remarks" htmlFor="remarks"><Textarea id="remarks" rows={2} maxLength={500} value={remarks} onChange={(e) => setRemarks(e.target.value)} /></Field>
            {c.needsAcknowledge && <label className="flex items-center gap-2 text-sm"><Checkbox checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} /> I have read the warnings above and want to go on</label>}
            <SaveError error={soft.error} />
            <Button disabled={!c.canClose || (c.needsAcknowledge && !confirmed) || soft.isPending} onClick={() => soft.mutate()}>{soft.isPending ? 'Closing…' : `Soft close ${fyLabel(year.code)}`}</Button>
            {!c.canClose && <p className="text-sm text-muted-foreground">Clear the items marked Blocks the close first.</p>}
          </Card>
        )}
      </div>
    </>
  );
}
