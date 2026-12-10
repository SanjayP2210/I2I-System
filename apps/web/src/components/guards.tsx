import { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { Alert, Loading } from './ui';

/** Signed-in area: waits for the stored session check, then sends guests to /login. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <Loading />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return <>{children}</>;
}

/** The signed-in area needs a branch and year (X-Branch, X-FY): until they are chosen, the user goes to /context. */
export function RequireContext({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const location = useLocation();
  if (user && (!user.context.branch || !user.context.fy)) {
    return <Navigate to="/context" replace state={{ from: location.pathname + location.search }} />;
  }
  return <>{children}</>;
}

/** Page-level permission check (the server enforces the same permission on every call). */
export function RequirePerm({ permission, children }: { permission: string | readonly string[]; children: ReactNode }) {
  const { user } = useAuth();
  if (!can(user, permission)) return <Alert>You do not have access to this page.</Alert>;
  return <>{children}</>;
}
