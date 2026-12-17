import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { JOB_CODES, JOB_RUN_STATUSES, JOB_TRIGGERS, jobParamProblems, JobCode, JobParam, JobRunStatus, JobTrigger, JOBS } from '@erp/shared';
import { api, errorText, qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDateTime } from '@/lib/format';
import type { Page } from '@/lib/types';
import { SaveError } from '@/components/form';
import { Alert, Badge, Button, Card, Checkbox, Field, Input, Loading, PageHeader, Select } from '@/components/ui';
import { GridCard, Td } from '../accounts/payablesUi';

interface Run { id: string; job: JobCode; jobLabel?: string; trigger: JobTrigger; status: JobRunStatus; found: number; messages: number; skippedRecent: number; skippedNoAddress: number; error: string | null; createdAt: string; finishedAt: string | null; requestedByName?: string | null }
interface Job { code: JobCode; label: string; description: string; params: JobParam[]; enabled: boolean; runAtHour: number; values: Record<string, number>; rowVersion: number; lastRun: Run | null }

const PATH = '/scheduled-jobs';
const TONE = { QUEUED: 'info', RUNNING: 'info', DONE: 'success', FAILED: 'danger', SKIPPED: 'neutral' } as const;
const hourLabel = (h: number) => `${String(h).padStart(2, '0')}:00`;
const outcome = (r: Run) => r.error ?? `${r.found} found, ${r.messages} mail(s)${r.skippedRecent ? `, ${r.skippedRecent} told recently` : ''}${r.skippedNoAddress ? `, ${r.skippedNoAddress} without an email address` : ''}`;

/** /admin/scheduled-jobs (6d): each job's switch, hour and limits, when it last ran, Run now, and the run log. */
export default function ScheduledJobs() {
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const job = params.get('job') ?? '';
  const page = Number(params.get('page') ?? 1) || 1;
  const jobs = useQuery({ queryKey: ['scheduled-jobs'], queryFn: () => api<{ items: Job[] }>(PATH) });
  const runs = useQuery({ queryKey: ['scheduled-jobs', 'runs', job, page], queryFn: () => api<Page<Run>>(`${PATH}/runs${qs({ job, page, pageSize: 25 })}`) });
  const refresh = () => qc.invalidateQueries({ queryKey: ['scheduled-jobs'] });
  if (jobs.isLoading) return <Loading />;
  if (jobs.error) return <Alert>{errorText(jobs.error)}</Alert>;
  const pages = Math.max(1, Math.ceil((runs.data?.total ?? 0) / 25));
  return (
    <>
      <PageHeader title="Scheduled Jobs" description="Reminders and alerts the system mails by itself, once a day at the hour you set. They need an email provider in Settings." actions={<Link to="/admin/settings/connections"><Button variant="secondary">Email connection</Button></Link>} />
      <div className="max-w-6xl space-y-4">
        {jobs.data!.items.map((j) => <JobCard key={`${j.code}-${j.rowVersion}`} job={j} onDone={refresh} />)}
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Run log of" htmlFor="job"><Select id="job" value={job} onChange={(e) => setParams(e.target.value ? { job: e.target.value } : {}, { replace: true })}><option value="">Every job</option>{JOB_CODES.map((c) => <option key={c} value={c}>{JOBS[c].label}</option>)}</Select></Field>
          <Button variant="secondary" disabled={runs.isFetching} onClick={() => { void refresh(); }}>Refresh</Button>
        </div>
        {runs.error && <Alert>{errorText(runs.error)}</Alert>}
        <GridCard title="Run log" head={['Started', 'Job', 'How', 'Status', 'Result']}>
          {(runs.data?.items ?? []).map((r) => (
            <tr key={r.id} className="border-t border-border">
              <Td>{formatDateTime(r.createdAt)}</Td><Td>{r.jobLabel}</Td><Td>{JOB_TRIGGERS[r.trigger]}{r.requestedByName ? `, ${r.requestedByName}` : ''}</Td>
              <Td><Badge tone={TONE[r.status]}>{JOB_RUN_STATUSES[r.status]}</Badge></Td><Td>{['DONE', 'FAILED', 'SKIPPED'].includes(r.status) ? outcome(r) : ''}</Td>
            </tr>
          ))}
          {runs.data && !runs.data.items.length && <tr><td colSpan={5} className="px-3 py-6 text-center text-muted-foreground">No job has run yet.</td></tr>}
        </GridCard>
        {pages > 1 && <div className="flex items-center gap-2 text-sm"><Button size="sm" variant="ghost" disabled={page <= 1} onClick={() => setParams({ ...(job ? { job } : {}), page: String(page - 1) }, { replace: true })}>Previous</Button>Page {page} of {pages}<Button size="sm" variant="ghost" disabled={page >= pages} onClick={() => setParams({ ...(job ? { job } : {}), page: String(page + 1) }, { replace: true })}>Next</Button></div>}
      </div>
    </>
  );
}

function JobCard({ job, onDone }: { job: Job; onDone: () => unknown }) {
  const { user } = useAuth();
  const editable = can(user, 'sys.scheduled_job.edit');
  const [enabled, setEnabled] = useState(job.enabled);
  const [hour, setHour] = useState(job.runAtHour);
  const [values, setValues] = useState<Record<string, string>>({});
  useEffect(() => { setEnabled(job.enabled); setHour(job.runAtHour); setValues(Object.fromEntries(job.params.map((p) => [p.key, String(job.values[p.key])]))); }, [job]);
  const typed = Object.fromEntries(job.params.map((p) => [p.key, values[p.key]?.trim() ? Number(values[p.key]) : NaN]));
  const problems = jobParamProblems(job.code, typed);
  const save = useMutation({ mutationFn: () => api<Job>(`${PATH}/${job.code}`, { method: 'PUT', json: { enabled, runAtHour: hour, values: typed, rowVersion: job.rowVersion } }), onSuccess: onDone });
  const run = useMutation({ mutationFn: () => api<Run>(`${PATH}/${job.code}/run`, { method: 'POST' }), onSuccess: onDone });
  const last = job.lastRun;
  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold">{job.label}</h2><Badge tone={job.enabled ? 'success' : 'neutral'}>{job.enabled ? `On, from ${hourLabel(job.runAtHour)}` : 'Off'}</Badge>
        {can(user, 'sys.scheduled_job.create') && <Button size="sm" variant="secondary" className="ml-auto" disabled={run.isPending} onClick={() => run.mutate()}>{run.isPending ? 'Starting…' : 'Run now'}</Button>}
      </div>
      <p className="text-sm text-muted-foreground">{job.description}</p>
      <p className="text-sm">Last run: {last ? <><span>{formatDateTime(last.createdAt)}</span> <Badge tone={TONE[last.status]}>{JOB_RUN_STATUSES[last.status]}</Badge> {['DONE', 'FAILED', 'SKIPPED'].includes(last.status) && outcome(last)}</> : 'never'}</p>
      {run.isSuccess && <Alert tone="success">Started. Refresh the run log to see the result.</Alert>}
      {run.error && <Alert>{errorText(run.error)}</Alert>}
      {editable && (
        <form className="flex flex-wrap items-end gap-3 border-t border-border pt-3" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <label className="flex h-9 items-center gap-2 text-sm"><Checkbox checked={enabled} onChange={(e) => setEnabled(e.target.checked)} /> Switched on</label>
          <Field label="From (India time)" htmlFor={`${job.code}-hour`}><Select id={`${job.code}-hour`} value={hour} onChange={(e) => setHour(Number(e.target.value))}>{Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{hourLabel(h)}</option>)}</Select></Field>
          {job.params.map((p) => (
            <Field key={p.key} label={p.label} htmlFor={`${job.code}-${p.key}`} error={problems.find((x) => x.field === `params.${p.key}`)?.message}>
              <Input id={`${job.code}-${p.key}`} type="number" min={p.min} max={p.max} value={values[p.key] ?? ''} onChange={(e) => setValues({ ...values, [p.key]: e.target.value })} />
            </Field>
          ))}
          <Button type="submit" size="sm" disabled={save.isPending || !!problems.length}>{save.isPending ? 'Saving…' : 'Save'}</Button>
          <SaveError error={save.error} />
        </form>
      )}
    </Card>
  );
}
