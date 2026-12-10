import { Link, useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { SalesDocRow } from '@/lib/types';
import { DataTable, useServerList } from '@/components/DataTable';
import { FilterDef, ListTools } from '@/components/ListTools';
import { Button, PageHeader } from '@/components/ui';
import { salesColumns, STATUS_FILTER } from './salesUi';

const ACCEPTED: FilterDef = { key: 'accepted', label: 'Customer', options: [['true', 'Accepted'], ['false', 'Not accepted']] };

/** /sales/quotations and /sales/proformas: the branch and year chosen at sign-in; Sales users see their own parties. */
export default function SalesList({ kind }: { kind: 'quotation' | 'proforma' }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const path = kind === 'quotation' ? 'quotations' : 'proformas';
  const filters = kind === 'quotation' ? [STATUS_FILTER, ACCEPTED] : [STATUS_FILTER];
  const list = useServerList<SalesDocRow>(path, `/sales/${path}`, filters.map((f) => f.key));
  return (
    <>
      <PageHeader
        title={kind === 'quotation' ? 'Quotations' : 'Proforma Invoices'}
        description={kind === 'quotation' ? 'Prices offered to customers; authorised, then accepted by the customer' : 'Raised from accepted quotations, for advance payment'}
        actions={kind === 'quotation' && can(user, 'sal.quotation.create') && <Link to="/sales/quotations/new"><Button><Plus className="h-4 w-4" /> New quotation</Button></Link>}
      />
      <ListTools list={list} filters={filters} exportPermission={`sal.${kind}.export`} searchPlaceholder="Search number or party" />
      <DataTable columns={salesColumns(kind === 'quotation')} rows={list.query.data?.items ?? []} total={list.query.data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} onRowClick={(r) => navigate(`/sales/${path}/${r.id}`)}
        empty={kind === 'proforma' ? 'No proformas yet. Open an accepted quotation and choose Create proforma.' : 'No quotations in this branch and year yet.'} />
    </>
  );
}
