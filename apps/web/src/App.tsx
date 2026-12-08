import { lazy, ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from '@/components/Layout';
import { RequireAuth, RequirePerm } from '@/components/guards';
import Login from '@/pages/Login';
import Home from '@/pages/Home';

const Parties = lazy(() => import('@/pages/masters/Parties'));
const PartyForm = lazy(() => import('@/pages/masters/PartyForm'));
const Items = lazy(() => import('@/pages/masters/Items'));
const ItemForm = lazy(() => import('@/pages/masters/ItemForm'));
const Ledgers = lazy(() => import('@/pages/masters/Ledgers'));
const LedgerForm = lazy(() => import('@/pages/masters/LedgerForm'));
const Roles = lazy(() => import('@/pages/system/Roles'));
const RoleForm = lazy(() => import('@/pages/system/RoleForm'));
const Users = lazy(() => import('@/pages/system/Users'));
const UserForm = lazy(() => import('@/pages/system/UserForm'));
const Settings = lazy(() => import('@/pages/system/Settings'));
const Import = lazy(() => import('@/pages/system/Import'));
const Audit = lazy(() => import('@/pages/system/Audit'));

/** Route permissions match docs/PAGES.md and lib/nav.ts. The server checks the same keys on every call. */
const guard = (permission: string, page: ReactNode) => <RequirePerm permission={permission}>{page}</RequirePerm>;

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route element={<RequireAuth><Layout /></RequireAuth>}>
        <Route index element={<Home />} />
        <Route path="masters/parties" element={guard('mst.party.view', <Parties />)} />
        <Route path="masters/parties/:id" element={guard('mst.party.view', <PartyForm />)} />
        <Route path="masters/items" element={guard('mst.item.view', <Items />)} />
        <Route path="masters/items/:id" element={guard('mst.item.view', <ItemForm />)} />
        <Route path="masters/ledgers" element={guard('mst.ledger.view', <Ledgers />)} />
        <Route path="masters/ledgers/:id" element={guard('mst.ledger.view', <LedgerForm />)} />
        <Route path="system/roles" element={guard('sys.roles.view', <Roles />)} />
        <Route path="system/roles/:id" element={guard('sys.roles.view', <RoleForm />)} />
        <Route path="system/users" element={guard('sys.users.view', <Users />)} />
        <Route path="system/users/:id" element={guard('sys.users.view', <UserForm />)} />
        <Route path="system/settings" element={guard('sys.settings.view', <Settings />)} />
        <Route path="system/import" element={guard('sys.import.create', <Import />)} />
        <Route path="system/audit" element={guard('sys.audit.view', <Audit />)} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
