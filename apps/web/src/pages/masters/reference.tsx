import { DEFAULT_SERIES, SERIES_LABELS, STOCK_EFFECT_CODES, STOCK_EFFECTS, StockEffect, TAX_CATEGORIES, TAX_CATEGORY_CODES, TaxCategory } from '@erp/shared';
import { ReactNode, useEffect, useState } from 'react';
import { ColumnDef, createColumnHelper } from '@tanstack/react-table';
import { Link, NavLink, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { formatDate } from '@/lib/format';
import { DataTable, useServerList } from '@/components/DataTable';
import { ACTIVE_FILTER, ListTools } from '@/components/ListTools';
import { FormPage, useSave } from '@/components/form';
import { RefSelect } from '@/components/RefSelect';
import { ActiveBadge, Alert, Checkbox, Field, Input, Loading, PageHeader, Select } from '@/components/ui';

type Row = { id: string; rowVersion: number; isActive: boolean } & Record<string, any>;

/** A field of a reference-master form. */
type FieldDef =
  | { name: string; label: string; kind: 'text' | 'number' | 'date'; hint?: string; upper?: boolean; step?: string; optional?: boolean; fixedOnEdit?: boolean }
  | { name: string; label: string; kind: 'select'; options: readonly string[]; labels?: Readonly<Record<string, string>>; hint?: string }
  | { name: string; label: string; kind: 'ref'; endpoint: string; show: (r: any) => string; hint?: string; optional?: boolean; searchable?: boolean }
  | { name: string; label: string; kind: 'checkbox'; hint?: string };

/** One reference master's pages (list and form), at /masters/<route>. The API is /masters/<api>. */
export interface MasterDef {
  key: string; title: string; description: string; api: string; route: string; permission: string;
  columns: { key: string; header: string; cell?: (r: Row) => ReactNode }[];
  fields: FieldDef[];
  empty: Record<string, unknown>;
  /** Geography: the tab bar shown above its three lists. */
  tabs?: boolean;
  /** Why a record's fields cannot change (only Active can), e.g. a standard GST slab; null when they can. */
  locked?: (r: Row) => string | null;
  /** Address-bar filters passed to the API besides Status (e.g. ?godownId= from the godown page). */
  filterKeys?: string[];
  /** Read-only detail under the form, e.g. an HSN code's dated rates. */
  extra?: (r: Row) => ReactNode;
}

const GEO_TABS = [['states', 'States'], ['cities', 'Cities'], ['countries', 'Countries']] as const;
const num = (v: unknown) => (v === null || v === undefined || v === '' ? '' : String(Number(v)));
const SERIES_OPTIONS = ['', ...Object.keys(DEFAULT_SERIES)];
const SERIES_NAMES: Record<string, string> = { '': 'No number series', ...Object.fromEntries(Object.keys(DEFAULT_SERIES).map((k) => [k, `${k}: ${SERIES_LABELS[k] ?? k}`])) };

type LocRow = { id: string; code: string; name: string; parentId: string | null; isRejected: boolean; isActive: boolean; locationType: { name: string } };
/** A godown's locations as an indented tree (parents before their children). */
export function locationTree(rows: LocRow[]): (LocRow & { depth: number })[] {
  const out: (LocRow & { depth: number })[] = [];
  const ids = new Set(rows.map((r) => r.id));
  const walk = (parent: string | null, depth: number) => {
    for (const r of rows.filter((x) => (x.parentId && ids.has(x.parentId) ? x.parentId : null) === parent)) { out.push({ ...r, depth }); if (depth < 20) walk(r.id, depth + 1); }
  };
  walk(null, 0);
  return out;
}

export const MASTERS: Record<string, MasterDef> = {
  states: {
    key: 'states', title: 'Geography', description: 'Countries, states (with GST state codes) and cities', api: 'states', route: 'geography/states', permission: 'mst.geography', tabs: true,
    columns: [{ key: 'code', header: 'Code' }, { key: 'name', header: 'State' }, { key: 'gstStateCode', header: 'GST code' }, { key: 'country', header: 'Country', cell: (r) => r.country?.name }],
    fields: [
      { name: 'countryId', label: 'Country', kind: 'ref', endpoint: '/masters/countries', show: (c) => `${c.name} (${c.code})` },
      { name: 'code', label: 'Code', kind: 'text', upper: true, hint: '1 to 3 letters, e.g. MH' },
      { name: 'name', label: 'Name', kind: 'text' },
      { name: 'gstStateCode', label: 'GST state code', kind: 'text', optional: true, hint: 'Two digits: the first two of a GSTIN in this state' },
    ],
    empty: { countryId: null, code: '', name: '', gstStateCode: '' },
  },
  cities: {
    key: 'cities', title: 'Geography', description: 'Countries, states (with GST state codes) and cities', api: 'cities', route: 'geography/cities', permission: 'mst.geography', tabs: true,
    columns: [{ key: 'name', header: 'City' }, { key: 'state', header: 'State', cell: (r) => r.state?.name }, { key: 'stdCode', header: 'STD code' }],
    fields: [
      { name: 'stateId', label: 'State', kind: 'ref', endpoint: '/masters/states', show: (s) => `${s.name} (${s.gstStateCode ?? s.code})` },
      { name: 'name', label: 'Name', kind: 'text' },
      { name: 'stdCode', label: 'STD code', kind: 'text', optional: true, hint: 'e.g. 020' },
    ],
    empty: { stateId: null, name: '', stdCode: '' },
  },
  countries: {
    key: 'countries', title: 'Geography', description: 'Countries, states (with GST state codes) and cities', api: 'countries', route: 'geography/countries', permission: 'mst.geography', tabs: true,
    columns: [{ key: 'code', header: 'Code' }, { key: 'name', header: 'Country' }],
    fields: [{ name: 'code', label: 'Code', kind: 'text', upper: true, hint: 'ISO two letters, e.g. IN' }, { name: 'name', label: 'Name', kind: 'text' }],
    empty: { code: '', name: '' },
  },
  regions: {
    key: 'regions', title: 'Regions', description: 'Sales regions to pick on the Party Master; the Order and Invoice Reports group by them', api: 'regions', route: 'regions', permission: 'mst.region',
    columns: [{ key: 'name', header: 'Name' }],
    fields: [{ name: 'name', label: 'Name', kind: 'text', hint: 'Names that differ only in capitals or spaces count as the same' }],
    empty: { name: '' },
  },
  industries: {
    key: 'industries', title: 'Industries', description: 'Industries to pick on the Party Master; the Invoice Report groups by them', api: 'industries', route: 'industries', permission: 'mst.industry',
    columns: [{ key: 'name', header: 'Name' }],
    fields: [{ name: 'name', label: 'Name', kind: 'text', hint: 'Names that differ only in capitals or spaces count as the same' }],
    empty: { name: '' },
  },
  currencies: {
    key: 'currencies', title: 'Currency Master', description: 'Currencies and their rate to the rupee (INR is always 1)', api: 'currencies', route: 'currencies', permission: 'mst.currency',
    columns: [{ key: 'code', header: 'Code' }, { key: 'name', header: 'Name' }, { key: 'symbol', header: 'Symbol' }, { key: 'rateToInr', header: 'Rate to INR', cell: (r) => num(r.rateToInr) }],
    fields: [
      { name: 'code', label: 'Code', kind: 'text', upper: true, fixedOnEdit: true, hint: 'ISO three letters, e.g. USD' },
      { name: 'name', label: 'Name', kind: 'text' },
      { name: 'symbol', label: 'Symbol', kind: 'text' },
      { name: 'rateToInr', label: 'Rate to INR', kind: 'number', step: '0.0001', optional: true, hint: 'Rupees for one unit; blank until known' },
    ],
    empty: { code: '', name: '', symbol: '', rateToInr: '' },
  },
  'payment-terms': {
    key: 'payment-terms', title: 'Payment Terms', description: 'Advance on order, balance after a trigger plus days', api: 'payment-terms', route: 'payment-terms', permission: 'mst.payment_term',
    columns: [{ key: 'code', header: 'Code' }, { key: 'name', header: 'Name' }, { key: 'advancePct', header: 'Advance %', cell: (r) => num(r.advancePct) }, { key: 'balancePct', header: 'Balance %', cell: (r) => num(r.balancePct) }, { key: 'trigger', header: 'After' }, { key: 'days', header: 'Days' }],
    fields: [
      { name: 'code', label: 'Code', kind: 'text', upper: true }, { name: 'name', label: 'Name', kind: 'text' },
      { name: 'advancePct', label: 'Advance %', kind: 'number', step: '0.01' }, { name: 'balancePct', label: 'Balance %', kind: 'number', step: '0.01', hint: 'Advance and balance add up to 100' },
      { name: 'trigger', label: 'Balance due after', kind: 'select', options: ['ORDER', 'DISPATCH', 'DELIVERY', 'INVOICE'] }, { name: 'days', label: 'Days', kind: 'number', step: '1' },
    ],
    empty: { code: '', name: '', advancePct: '0', balancePct: '100', trigger: 'INVOICE', days: '0' },
  },
  uoms: {
    key: 'uoms', title: 'Units of Measure', description: 'Units, coded as GST UQC where one exists', api: 'uoms', route: 'uoms', permission: 'mst.uom',
    columns: [{ key: 'code', header: 'Code' }, { key: 'name', header: 'Name' }],
    fields: [{ name: 'code', label: 'Code', kind: 'text', upper: true, hint: 'e.g. KGS' }, { name: 'name', label: 'Name', kind: 'text' }],
    empty: { code: '', name: '' },
  },
  'tax-rates': {
    key: 'tax-rates', title: 'GST Rates', description: 'GST slabs: CGST and SGST are half each, IGST the total', api: 'tax-rates', route: 'tax-rates', permission: 'mst.tax',
    columns: [{ key: 'code', header: 'Code' }, { key: 'name', header: 'Name' }, { key: 'rate', header: 'Rate %', cell: (r) => num(r.rate) }, { key: 'cgstRate', header: 'CGST', cell: (r) => num(r.cgstRate) }, { key: 'sgstRate', header: 'SGST', cell: (r) => num(r.sgstRate) }, { key: 'igstRate', header: 'IGST', cell: (r) => num(r.igstRate) }, { key: 'effectiveTo', header: 'Until', cell: (r) => (r.effectiveTo ? formatDate(r.effectiveTo) : '') }],
    fields: [
      { name: 'code', label: 'Code', kind: 'text', upper: true, hint: 'e.g. GST18' }, { name: 'name', label: 'Name', kind: 'text' },
      { name: 'rate', label: 'Total rate %', kind: 'number', step: '0.01' },
      { name: 'effectiveFrom', label: 'In force from', kind: 'date', optional: true }, { name: 'effectiveTo', label: 'In force until', kind: 'date', optional: true },
    ],
    empty: { code: '', name: '', rate: '', effectiveFrom: '', effectiveTo: '' },
    locked: (r) => (r.isStandard ? 'A standard GST slab is maintained by the vendor: you can only make it active or inactive. For another special rate, add your own slab.' : null),
  },
  hsn: {
    key: 'hsn', title: 'HSN and SAC Codes', description: 'Goods (HSN) and services (SAC) codes with their GST rate', api: 'hsn', route: 'hsn', permission: 'mst.hsn',
    columns: [{ key: 'code', header: 'Code' }, { key: 'description', header: 'Description' }, { key: 'tax', header: 'GST', cell: (r) => r.tax?.code }, { key: 'isService', header: 'Kind', cell: (r) => (r.isService ? 'Service (SAC)' : 'Goods (HSN)') }, { key: 'taxCategory', header: 'Tax category', cell: (r) => TAX_CATEGORIES[r.taxCategory as TaxCategory] ?? '—' }],
    fields: [
      { name: 'code', label: 'Code', kind: 'text', hint: '4, 6 or 8 digits; SAC codes start with 99' }, { name: 'description', label: 'Description', kind: 'text' },
      { name: 'taxId', label: 'GST rate', kind: 'ref', endpoint: '/masters/tax-rates', show: (x) => `${x.name}` },
      { name: 'rateFrom', label: 'Rate applies from', kind: 'date', optional: true, hint: 'Needed when the GST rate changes: documents before this date keep the old rate' },
      { name: 'taxCategory', label: 'Tax category', kind: 'select', options: TAX_CATEGORY_CODES, labels: TAX_CATEGORIES, hint: 'Nil rated, exempt, non-GST and zero-rated goods carry 0% GST on invoices and are reported apart. An item may override it.' },
    ],
    empty: { code: '', description: '', taxId: null, isService: false, rateFrom: '', taxCategory: 'TAXABLE' },
    extra: (r) => (r.rates?.length ? (
      <div className="sm:col-span-2 text-sm">
        <div className="mb-1 font-medium">GST rate history</div>
        <ul className="space-y-0.5 text-muted-foreground">
          {r.rates.map((x: Row) => <li key={x.id}>From {formatDate(x.effectiveFrom)}: {x.tax?.name}</li>)}
        </ul>
      </div>
    ) : null),
  },
  godowns: {
    key: 'godowns', title: 'Godowns', description: 'Stores of each branch, with the locations (racks, bins, pallets) inside them', api: 'godowns', route: 'godowns', permission: 'mst.godown',
    columns: [{ key: 'code', header: 'Code' }, { key: 'name', header: 'Name' }, { key: 'branch', header: 'Branch', cell: (r) => r.branch?.name }],
    fields: [
      { name: 'branchId', label: 'Branch', kind: 'ref', endpoint: '/branches', show: (b) => `${b.name} (${b.code})` },
      { name: 'code', label: 'Code', kind: 'text', upper: true }, { name: 'name', label: 'Name', kind: 'text' }, { name: 'address', label: 'Address', kind: 'text', optional: true },
    ],
    empty: { branchId: null, code: '', name: '', address: '' },
    extra: (r) => (
      <div className="sm:col-span-2 text-sm">
        <div className="mb-1 flex items-center justify-between font-medium">
          <span>Locations in this godown</span>
          <Link className="text-xs underline" to={`/masters/locations?godownId=${r.id}`}>Manage locations</Link>
        </div>
        {r.locations?.length ? (
          <ul className="space-y-0.5" aria-label="Location tree">
            {locationTree(r.locations).map((l) => (
              <li key={l.id} style={{ paddingLeft: `${l.depth * 1.25}rem` }}>
                <Link className="underline" to={`/masters/locations/${l.id}`}>{l.code}</Link> · {l.name} <span className="text-muted-foreground">({l.locationType.name})</span>
                {l.isRejected && <span className="ml-1 rounded bg-destructive/10 px-1 text-xs text-destructive">Rejected stock</span>}
                {!l.isActive && <span className="ml-1 text-xs text-muted-foreground">inactive</span>}
              </li>
            ))}
          </ul>
        ) : <p className="text-muted-foreground">No locations yet: stock is kept in the godown as a whole.</p>}
      </div>
    ),
  },
  'voucher-types': {
    key: 'voucher-types', title: 'Voucher Types', description: 'Every stock document\'s number series and stock effect: stock direction is data, not code', api: 'voucher-types', route: 'voucher-types', permission: 'sys.voucher_type',
    columns: [{ key: 'code', header: 'Code' }, { key: 'name', header: 'Name' }, { key: 'seriesCode', header: 'Series', cell: (r) => r.seriesCode ?? '—' }, { key: 'stockEffect', header: 'Stock effect', cell: (r) => STOCK_EFFECTS[r.stockEffect as StockEffect] ?? r.stockEffect }],
    fields: [
      { name: 'code', label: 'Code', kind: 'text', upper: true, fixedOnEdit: true, hint: 'Documents find their voucher type by code, so it never changes' },
      { name: 'name', label: 'Name', kind: 'text' },
      { name: 'seriesCode', label: 'Number series', kind: 'select', options: SERIES_OPTIONS, labels: SERIES_NAMES, hint: 'Patterns are set on the Number Series page' },
      { name: 'stockEffect', label: 'Stock effect', kind: 'select', options: STOCK_EFFECT_CODES, labels: STOCK_EFFECTS, hint: 'What a posted document of this type does to stock' },
    ],
    empty: { code: '', name: '', seriesCode: '', stockEffect: '1' },
  },
  'location-types': {
    key: 'location-types', title: 'Location Types', description: 'Kinds of storage location inside a godown: bin, rack, pallet, open space', api: 'location-types', route: 'location-types', permission: 'sto.location',
    columns: [{ key: 'code', header: 'Code' }, { key: 'name', header: 'Name' }],
    fields: [{ name: 'code', label: 'Code', kind: 'text', upper: true }, { name: 'name', label: 'Name', kind: 'text' }],
    empty: { code: '', name: '' },
  },
  locations: {
    key: 'locations', title: 'Godown Locations', description: 'Racks, bins, pallets and open spaces inside each godown, as a tree; stock in a rejected-stock location is never usable', api: 'locations', route: 'locations', permission: 'sto.location',
    columns: [
      { key: 'godown', header: 'Godown', cell: (r) => r.godown?.code }, { key: 'code', header: 'Code' }, { key: 'name', header: 'Name' },
      { key: 'locationType', header: 'Type', cell: (r) => r.locationType?.name }, { key: 'parent', header: 'Inside', cell: (r) => r.parent?.code ?? '—' },
      { key: 'isRejected', header: 'Rejected stock', cell: (r) => (r.isRejected ? 'Yes' : 'No') },
    ],
    fields: [
      { name: 'godownId', label: 'Godown', kind: 'ref', endpoint: '/masters/godowns', show: (g) => `${g.code} · ${g.name}` },
      { name: 'parentId', label: 'Inside location', kind: 'ref', endpoint: '/masters/locations', show: (l) => `${l.godown?.code ?? ''} ${l.code} · ${l.name}`, optional: true, searchable: true, hint: 'Blank: directly in the godown. The parent must be in the same godown.' },
      { name: 'locationTypeId', label: 'Location type', kind: 'ref', endpoint: '/masters/location-types', show: (x) => x.name },
      { name: 'code', label: 'Code', kind: 'text', upper: true, hint: 'Unique in the godown, e.g. R1-B2' },
      { name: 'name', label: 'Name', kind: 'text' },
      { name: 'isRejected', label: 'Rejected-stock location (stock here is never usable)', kind: 'checkbox' },
    ],
    empty: { godownId: null, parentId: null, locationTypeId: null, code: '', name: '', isRejected: false },
    filterKeys: ['godownId'],
  },
  machines: {
    key: 'machines', title: 'Machines', description: 'Product models: the machine on orders, serials and warranty', api: 'machines', route: 'machines', permission: 'mst.machine',
    columns: [{ key: 'model', header: 'Model' }, { key: 'name', header: 'Name' }, { key: 'category', header: 'Category' }, { key: 'warrantyMonths', header: 'Warranty (months)' }],
    fields: [
      { name: 'model', label: 'Model', kind: 'text' }, { name: 'name', label: 'Name', kind: 'text' }, { name: 'category', label: 'Category', kind: 'text', optional: true },
      { name: 'warrantyMonths', label: 'Warranty (months)', kind: 'number', step: '1', optional: true },
    ],
    empty: { model: '', name: '', category: '', warrantyMonths: '' },
  },
};

function GeoTabs() {
  return (
    <div className="mb-3 flex gap-1 border-b border-border text-sm">
      {GEO_TABS.map(([k, label]) => (
        <NavLink key={k} to={`/masters/geography/${k}`} className={({ isActive }) => `-mb-px border-b-2 px-3 py-1.5 ${isActive ? 'border-primary font-medium' : 'border-transparent text-muted-foreground'}`}>{label}</NavLink>
      ))}
    </div>
  );
}

export function ReferenceList({ def }: { def: MasterDef }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const list = useServerList<Row>(def.api, `/masters/${def.api}`, [ACTIVE_FILTER.key, ...(def.filterKeys ?? [])]);
  const col = createColumnHelper<Row>();
  const columns: ColumnDef<Row, any>[] = [
    ...def.columns.map((c) => col.accessor((r) => r[c.key], { id: c.key, header: c.header, cell: (x) => (c.cell ? c.cell(x.row.original) : x.getValue()) })),
    col.accessor('isActive', { header: 'Status', cell: (c) => <ActiveBadge active={c.getValue()} /> }),
  ];
  return (
    <>
      <PageHeader title={def.title} description={def.description}
        actions={can(user, `${def.permission}.create`) && <Link to={`/masters/${def.route}/new`} className="inline-flex items-center gap-1 rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground"><Plus className="h-4 w-4" /> New</Link>} />
      {def.tabs && <GeoTabs />}
      <ListTools list={list} filters={[ACTIVE_FILTER]} exportPermission={`${def.permission}.export`} />
      <DataTable columns={columns} rows={list.query.data?.items ?? []} total={list.query.data?.total ?? 0} page={list.page} pageSize={list.pageSize}
        loading={list.query.isLoading} error={list.query.error} onPageChange={list.setPage} onRowClick={(r) => navigate(`/masters/${def.route}/${r.id}`)} />
    </>
  );
}

/** Body for the API: numbers as numbers, blanks as null for optional fields, the record's rowVersion on update. */
export function toBody(def: MasterDef, v: Record<string, unknown>, row?: Row) {
  const out: Record<string, unknown> = {};
  for (const f of def.fields) {
    let x = v[f.name];
    if (typeof x === 'string') x = x.trim();
    if (f.kind === 'number') x = x === '' || x === null || x === undefined ? null : Number(x);
    if ((f.kind === 'text' || f.kind === 'date') && x === '') x = null;
    if (f.kind === 'checkbox') x = !!x;
    if (x === null && !('optional' in f && f.optional)) continue;
    out[f.name] = x;
  }
  if ('isService' in def.empty) out.isService = !!v.isService;
  out.isActive = v.isActive !== false;
  if (row) out.rowVersion = row.rowVersion;
  return out;
}

export function ReferenceForm({ def }: { def: MasterDef }) {
  const { id = 'new' } = useParams();
  const isNew = id === 'new';
  const { user } = useAuth();
  const canSave = can(user, `${def.permission}.${isNew ? 'create' : 'edit'}`);
  const record = useQuery({ queryKey: [def.api, id], queryFn: () => api<Row>(`/masters/${def.api}/${id}`), enabled: !isNew });
  const save = useSave<object>({ key: def.api, path: `/masters/${def.api}`, id: isNew ? undefined : id, backTo: `/masters/${def.route}` });
  const [v, setV] = useState<Record<string, unknown>>({ ...def.empty, isActive: true });
  useEffect(() => {
    const r = record.data;
    if (!r) return;
    const next: Record<string, unknown> = { isActive: r.isActive, isService: r.isService };
    for (const f of def.fields) next[f.name] = f.kind === 'date' ? (r[f.name] ? String(r[f.name]).slice(0, 10) : '') : f.kind === 'number' ? num(r[f.name]) : f.kind === 'checkbox' ? !!r[f.name] : (r[f.name] ?? (f.kind === 'ref' ? null : ''));
    setV(next);
  }, [record.data, def]);

  if (!isNew && record.isLoading) return <Loading />;
  if (record.error) return <Alert>Not found.</Alert>;
  const set = (k: string, x: unknown) => setV((p) => ({ ...p, [k]: x }));
  const lockNote = !isNew && record.data ? def.locked?.(record.data) ?? null : null;

  return (
    <>
      <PageHeader title={isNew ? `New: ${def.title}` : String(record.data?.name ?? record.data?.code ?? record.data?.model)} description={def.description} />
      <FormPage onSubmit={() => save.mutate(toBody(def, v, record.data))} saving={save.isPending} canSave={canSave} backTo={`/masters/${def.route}`} error={save.error}>
        <fieldset disabled={!canSave} className="grid gap-4 sm:grid-cols-2">
          {lockNote && <p className="text-sm text-muted-foreground sm:col-span-2">{lockNote}</p>}
          <fieldset disabled={!!lockNote} className="contents">
          {def.fields.map((f) => f.kind === 'checkbox' ? (
            <label key={f.name} className="flex items-center gap-2 text-sm sm:col-span-2"><Checkbox id={f.name} checked={!!v[f.name]} onChange={(e) => set(f.name, e.target.checked)} /> {f.label}</label>
          ) : (
            <Field key={f.name} label={f.label} htmlFor={f.name} hint={f.hint}>
              {f.kind === 'ref' ? (
                <RefSelect id={f.name} endpoint={f.endpoint} value={v[f.name] as string | null} onChange={(x) => set(f.name, x)} label={f.show}
                  allowEmpty={f.optional} searchable={f.searchable} current={record.data?.[f.name.replace(/Id$/, '')] ?? null} />
              ) : f.kind === 'select' ? (
                <Select id={f.name} value={String(v[f.name] ?? '')} onChange={(e) => set(f.name, e.target.value)}>
                  {f.options.map((o) => <option key={o} value={o}>{f.labels?.[o] ?? o}</option>)}
                </Select>
              ) : (
                <Input id={f.name} type={f.kind === 'number' ? 'number' : f.kind === 'date' ? 'date' : 'text'} step={f.kind === 'number' ? f.step : undefined}
                  className={f.kind === 'text' && f.upper ? 'uppercase' : undefined} disabled={f.kind === 'text' && f.fixedOnEdit && !isNew}
                  value={String(v[f.name] ?? '')} onChange={(e) => set(f.name, f.kind === 'text' && f.upper ? e.target.value.toUpperCase() : e.target.value)} />
              )}
            </Field>
          ))}
          </fieldset>
          {'isService' in def.empty && (
            <label className="flex items-center gap-2 text-sm sm:col-span-2"><Checkbox checked={!!v.isService} onChange={(e) => set('isService', e.target.checked)} /> Service (SAC code)</label>
          )}
          <label className="flex items-center gap-2 text-sm sm:col-span-2"><Checkbox checked={v.isActive !== false} onChange={(e) => set('isActive', e.target.checked)} /> Active (masters are deactivated, never deleted)</label>
          {!isNew && record.data && def.extra?.(record.data)}
        </fieldset>
      </FormPage>
    </>
  );
}
