import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { Role } from '@/lib/types';
import { FormPage, useSave } from '@/components/form';
import { Alert, Checkbox, Field, Input, Loading, PageHeader, cn } from '@/components/ui';
import { GridRow, invalidLimits, isLockedCell, limitsForSave, permKey, toggleCell, toggleRow } from './roleGrid';

interface Catalog {
  modules: { key: string; label: string; resources: { key: string; label: string; actions: string[] }[] }[];
  /** Every action, in column order; each screen offers only its own. */
  actions: string[];
  hideableFields: string[];
  /** Rights the Admin role always keeps. */
  adminLockedPermissions: string[];
}

const ACTION_LABEL: Record<string, string> = {
  view: 'View', create: 'Create', edit: 'Edit', delete: 'Delete', approve: 'Approve', cancel: 'Cancel', override: 'Override', export: 'Export', print: 'Print',
};
const fieldLabel = (f: string) => f.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
const NO_LOCKS: ReadonlySet<string> = new Set();

export default function RoleForm() {
  const { id = 'new' } = useParams();
  const isNew = id === 'new';
  const { user } = useAuth();
  const catalog = useQuery({ queryKey: ['roles', 'catalog'], queryFn: () => api<Catalog>('/roles/catalog'), staleTime: Infinity });
  const roles = useQuery({ queryKey: ['roles', id], queryFn: () => api<Role>(`/roles/${id}`), enabled: !isNew });
  const role = roles.data;
  const save = useSave<object>({ key: 'roles', path: '/roles', id: isNew ? undefined : id, backTo: '/admin/roles' });

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [ownParties, setOwnParties] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [limits, setLimits] = useState<Record<string, string>>({});
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [nameError, setNameError] = useState<string>();

  const isAdminRole = role?.key === 'admin';
  const adminLocks = catalog.data?.adminLockedPermissions;
  const locked = useMemo<ReadonlySet<string>>(() => (isAdminRole && adminLocks ? new Set(adminLocks) : NO_LOCKS), [isAdminRole, adminLocks]);

  // Load the saved role once it arrives.
  useEffect(() => {
    if (!role) return;
    setName(role.name);
    setDescription(role.description ?? '');
    setOwnParties(!!role.ownPartiesOnly);
    setSelected(new Set(role.permissions.map((p) => p.permission)));
    setLimits(Object.fromEntries(role.permissions.filter((p) => p.approvalLimit != null).map((p) => [p.permission, String(Number(p.approvalLimit))])));
    setHidden(new Set(role.hiddenFields.map((h) => h.field)));
  }, [role]);

  if (catalog.isLoading || (!isNew && roles.isLoading)) return <Loading />;
  if (catalog.error || roles.error) return <Alert>{errorText(catalog.error ?? roles.error)}</Alert>;
  if (!isNew && !role) return <Alert>Role not found.</Alert>;

  const cat = catalog.data!;
  // Every role is editable, seeded ones and Admin included (Admin keeps its locked rights).
  const canSave = can(user, isNew ? 'sys.role.create' : 'sys.role.edit');
  const badLimits = invalidLimits(selected, limits);

  const submit = () => {
    if (!name.trim()) { setNameError('Name is required'); return; }
    setNameError(undefined);
    if (badLimits.length) return;
    save.mutate({
      name: name.trim(),
      description: description.trim() || undefined,
      permissions: [...selected],
      hiddenFields: [...hidden],
      ownPartiesOnly: ownParties,
      approvalLimits: limitsForSave(selected, limits),
      ...(role ? { rowVersion: role.rowVersion } : {}),
    });
  };

  return (
    <>
      <PageHeader title={isNew ? 'New role' : role!.name} description="Tick what this role may do on each screen" />
      <FormPage onSubmit={submit} saving={save.isPending} canSave={canSave} backTo="/admin/roles" error={save.error}>
        {role?.isSystem && (
          <Alert tone="info">
            {isAdminRole
              ? 'Admin is a seeded role: it cannot be deleted, and it always keeps Users: Edit and Role Master: Edit (with their View), so the company can always manage access.'
              : 'This is a seeded role: you can change its rights and name, but not delete it.'}
          </Alert>
        )}
        <fieldset disabled={!canSave} className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Role name" htmlFor="name" error={nameError}><Input id="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} /></Field>
            <Field label="Description" htmlFor="description"><Input id="description" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={200} /></Field>
            <label className="flex items-start gap-2 text-sm sm:col-span-2">
              <Checkbox className="mt-0.5" checked={ownParties} onChange={(e) => setOwnParties(e.target.checked)} />
              <span>Own parties only<span className="block text-xs text-muted-foreground">Users whose every role has this see only parties (and their quotations and proformas) where they, or someone reporting to them, is the marketing user.</span></span>
            </label>
          </div>

          <section>
            <h2 className="mb-1 text-sm font-semibold">Screens and actions</h2>
            <p className="mb-3 text-xs text-muted-foreground">Any action includes View. On Approve, enter the highest amount this role may approve (₹); leave it blank for no limit. A dash means the screen has no such action.</p>
            <div className="overflow-x-auto rounded-md border border-border">
              <table className="w-full text-sm">
                <thead className="bg-muted/60 text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 text-left">Screen</th>
                    {cat.actions.map((a) => <th key={a} className="px-2 py-2 text-center">{ACTION_LABEL[a] ?? a}</th>)}
                    <th className="px-2 py-2 text-center">All</th>
                  </tr>
                </thead>
                <tbody>
                  {cat.modules.map((m) => (
                    <ModuleRows key={m.key} module={m} columns={cat.actions} selected={selected} limits={limits} badLimits={badLimits} locked={locked}
                      onCell={(row, a) => setSelected((s) => toggleCell(s, row, a, locked))}
                      onRow={(row) => setSelected((s) => toggleRow(s, row, locked))}
                      onLimit={(k, v) => setLimits((l) => ({ ...l, [k]: v }))} />
                  ))}
                </tbody>
              </table>
            </div>
            {badLimits.length > 0 && <p className="mt-2 text-xs text-destructive" role="alert">Approval limits must be amounts in rupees, e.g. 50000 or 1500.50.</p>}
          </section>

          <section>
            <h2 className="mb-1 text-sm font-semibold">Hidden fields</h2>
            <p className="mb-3 text-xs text-muted-foreground">Users with this role never receive these fields from the server, on any screen.</p>
            <div className="flex flex-wrap gap-x-6 gap-y-2">
              {cat.hideableFields.map((f) => (
                <label key={f} className="flex items-center gap-2 text-sm">
                  <Checkbox checked={hidden.has(f)} onChange={() => setHidden((h) => { const n = new Set(h); n.has(f) ? n.delete(f) : n.add(f); return n; })} />
                  {fieldLabel(f)}
                </label>
              ))}
            </div>
          </section>
        </fieldset>
      </FormPage>
    </>
  );
}

function ModuleRows({ module, columns, selected, limits, badLimits, locked, onCell, onRow, onLimit }: {
  module: Catalog['modules'][number];
  columns: string[];
  selected: Set<string>;
  limits: Record<string, string>;
  badLimits: string[];
  locked: ReadonlySet<string>;
  onCell: (row: GridRow, action: string) => void;
  onRow: (row: GridRow) => void;
  onLimit: (key: string, value: string) => void;
}) {
  return (
    <>
      <tr className="border-t border-border bg-muted/30">
        <td colSpan={columns.length + 2} className="px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{module.label}</td>
      </tr>
      {module.resources.map((r) => {
        const row: GridRow = { module: module.key, resource: r.key, actions: r.actions };
        const full = r.actions.every((a) => selected.has(permKey(module.key, r.key, a)));
        return (
          <tr key={r.key} className="border-t border-border">
            <td className="px-3 py-2">{r.label}</td>
            {columns.map((a) => {
              if (!r.actions.includes(a)) return <td key={a} className="px-2 py-2 text-center text-muted-foreground" aria-hidden>–</td>;
              const k = permKey(module.key, r.key, a);
              const on = selected.has(k);
              const isLocked = isLockedCell(k, locked);
              return (
                <td key={a} className="px-2 py-2 text-center align-top">
                  <Checkbox aria-label={`${r.label}: ${ACTION_LABEL[a] ?? a}`} checked={on} disabled={isLocked}
                    title={isLocked ? 'The Admin role always keeps this' : undefined} onChange={() => onCell(row, a)} />
                  {a === 'approve' && on && (
                    <Input aria-label={`${r.label} approval limit`} inputMode="decimal" placeholder="No limit" value={limits[k] ?? ''}
                      onChange={(e) => onLimit(k, e.target.value)}
                      className={cn('mt-1 h-7 w-24 px-2 text-right text-xs', badLimits.includes(k) && 'border-destructive')} />
                  )}
                </td>
              );
            })}
            <td className="px-2 py-2 text-center align-top">
              <Checkbox aria-label={`${r.label}: all actions`} checked={full} onChange={() => onRow(row)} />
            </td>
          </tr>
        );
      })}
    </>
  );
}
