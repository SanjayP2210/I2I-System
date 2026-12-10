import { useState } from 'react';
import { createColumnHelper } from '@tanstack/react-table';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { APPROVAL_DOC_TYPES } from '@erp/shared';
import { api, qs } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatINR } from '@/lib/format';
import { ApprovalChain, ApprovalRule } from '@/lib/types';
import { DataTable, SearchBox, useServerList } from '@/components/DataTable';
import { ActiveBadge, Alert, Button, Card, Field, Input, PageHeader, Select } from '@/components/ui';

const band = (min: string, max: string | null) => (max === null ? `${formatINR(min)} and above` : `${formatINR(min)} to ${formatINR(max)}`);
const col = createColumnHelper<ApprovalRule>();
const columns = [
  col.accessor('docTypeLabel', { header: 'Document', cell: (c) => <span className="font-medium">{c.getValue()} <span className="font-mono text-xs text-muted-foreground">{c.row.original.docType}</span></span> }),
  col.accessor('step', { header: 'Step', cell: (c) => <span className="tabular-nums">{c.getValue()}</span> }),
  col.accessor('minAmount', { header: 'Amount band', cell: (c) => band(c.getValue(), c.row.original.maxAmount) }),
  col.accessor('role.name', { header: 'Approver role' }),
  col.accessor('isActive', { header: 'Status', cell: (c) => <ActiveBadge active={c.getValue()} /> }),
];

/** "Who approves?": the chain a document of this type and amount would follow. */
function ChainCheck() {
  const [docType, setDocType] = useState(APPROVAL_DOC_TYPES[0]?.key ?? '');
  const [amount, setAmount] = useState('');
  const value = Number(amount);
  const chain = useQuery({
    queryKey: ['approval-rules', 'chain', docType, amount],
    queryFn: () => api<ApprovalChain>('/workflow/approval-rules/chain' + qs({ docType, amount })),
    enabled: !!docType && amount !== '' && value >= 0,
  });
  return (
    <Card className="mb-4 space-y-3">
      <h2 className="text-sm font-semibold">Who approves?</h2>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Document" htmlFor="chainDoc">
          <Select id="chainDoc" value={docType} onChange={(e) => setDocType(e.target.value)}>
            {APPROVAL_DOC_TYPES.map((d) => <option key={d.key} value={d.key}>{d.module}: {d.label}</option>)}
          </Select>
        </Field>
        <Field label="Amount" htmlFor="chainAmount"><Input id="chainAmount" type="number" min={0} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
      </div>
      {chain.data && (chain.data.steps.length
        ? <ol className="list-decimal space-y-1 pl-5 text-sm">{chain.data.steps.map((s) => (
          <li key={s.ruleId}>Step {s.step}: <span className="font-medium">{s.roleName}</span>. Above that role&apos;s limit in Role Master, it moves to the next step.</li>
        ))}</ol>
        : <Alert tone="info">No rule covers this amount: any user whose role can approve it, within that role&apos;s limit, approves it in one step.</Alert>)}
      <p className="text-xs text-muted-foreground">The person who entered a document never approves it, and one person approves one step only.</p>
    </Card>
  );
}

/** /admin/approvals: approval steps of each document type by amount band (WorkflowModule). */
export default function ApprovalRules() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const list = useServerList<ApprovalRule>('approval-rules', '/workflow/approval-rules');
  return (
    <>
      <PageHeader
        title="Approval Rules"
        description="Who approves each document, step by step, for an amount band. Approval limits stay in Role Master: an amount above the approver's limit moves to the next step."
        actions={can(user, 'sys.approval_rule.create') && <Link to="/admin/approvals/new"><Button><Plus className="h-4 w-4" /> New rule</Button></Link>}
      />
      <ChainCheck />
      <div className="mb-3"><SearchBox value={list.q} onChange={list.setSearch} placeholder="Search document or role" /></div>
      <DataTable columns={columns} rows={list.query.data?.items ?? []} total={list.query.data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} onRowClick={(r) => navigate(`/admin/approvals/${r.id}`)}
        empty="No approval rules yet: documents are approved in one step, within each role's limit." />
    </>
  );
}
