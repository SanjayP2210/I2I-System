import { Link, NavLink, useNavigate, useSearchParams } from 'react-router-dom';
import { createColumnHelper } from '@tanstack/react-table';
import { Plus } from 'lucide-react';
import { EXPENSE_CLAIM_TYPES, EXPENSE_PAYMENT_STATES, EXPENSE_STATUS_LABEL, EXPENSE_STATUSES, ExpenseClaimType } from '@erp/shared';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate, formatINR } from '@/lib/format';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { Button, cn, PageHeader } from '@/components/ui';
import { DocStatusBadge } from '../stores/storesUi';
import { ExpenseClaim } from './expenseForm';

const col = createColumnHelper<ExpenseClaim>();
const FILTERS: FilterDef[] = [{ key: 'status', label: 'Status', options: EXPENSE_STATUSES.map((s) => [s, EXPENSE_STATUS_LABEL[s]] as const) }, { key: 'mine', label: 'Whose', options: [['true', 'Mine only']] }, { key: 'toApprove', label: 'Waiting', options: [['true', 'For me to approve']] }];

function Claims({ type, types }: { type: ExpenseClaimType; types: ExpenseClaimType[] }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { path, docType, plural, label } = EXPENSE_CLAIM_TYPES[type];
  const list = useServerList<ExpenseClaim>(`expenses-${path}`, `/expenses/${path}`, ['status', 'mine', 'toApprove', 'userId']);
  const columns = [
    col.accessor('docNo', { header: 'Number', cell: (c) => <span className="font-mono text-xs">{c.getValue()}</span> }), col.accessor('docDate', { header: 'Date', cell: (c) => formatDate(c.getValue()) }),
    col.accessor((r) => r.user.fullName, { id: 'user', header: 'Claimant' }), col.accessor('purpose', { header: 'Purpose' }), col.accessor('total', { header: 'Total', cell: (c) => formatINR(c.getValue()), meta: { align: 'right' } }),
    col.accessor((r) => (r.paymentState ? EXPENSE_PAYMENT_STATES[r.paymentState] : '—'), { id: 'paid', header: 'Payment' }), col.accessor('status', { header: 'Status', cell: (c) => <DocStatusBadge status={c.getValue()} labels={EXPENSE_STATUS_LABEL} /> }),
  ];
  return (
    <>
      <PageHeader title="Staff Expenses" description="Your claims, and those of the people who report to you; approved claims are paid by Accounts"
        actions={can(user, `${docType}.create`) && <Link to={`/expenses/${path}/new`}><Button><Plus className="h-4 w-4" /> New {label.toLowerCase()}</Button></Link>} />
      <nav aria-label="Kind of claim" className="mb-4 flex gap-2 border-b text-sm">
        {types.map((t) => <NavLink key={t} to={`/expenses?type=${t}`} className={() => cn('px-3 py-2', t === type ? 'border-b-2 border-primary font-medium' : 'text-muted-foreground')}>{EXPENSE_CLAIM_TYPES[t].plural}</NavLink>)}
      </nav>
      <ListTools list={list} filters={FILTERS} exportPermission={`${docType}.export`} savedFilters={false} searchPlaceholder={`Search ${plural.toLowerCase()} by number, claimant, purpose or line`} />
      <DataTable columns={columns} rows={list.query.data?.items ?? []} total={list.query.data?.total ?? 0} page={list.page} pageSize={list.pageSize} loading={list.query.isLoading} error={list.query.error}
        onPageChange={list.setPage} onRowClick={(r) => navigate(`/expenses/${path}/${r.id}`)} empty={`No ${plural.toLowerCase()} in this branch and year.`} />
    </>
  );
}

/** /expenses: the user's claims and those they approve, one tab per kind of claim they may open (5h). */
export default function ExpenseList() {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const types = (Object.keys(EXPENSE_CLAIM_TYPES) as ExpenseClaimType[]).filter((t) => can(user, `${EXPENSE_CLAIM_TYPES[t].docType}.view`));
  const type = types.find((t) => t === params.get('type')) ?? types[0];
  if (!type) return <PageHeader title="Staff Expenses" description="You have no right to open any claim" />;
  return <Claims key={type} type={type} types={types} />;
}
