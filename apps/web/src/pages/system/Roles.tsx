import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { Page, Role } from '@/lib/types';
import { ActiveBadge, Alert, Badge, Button, Loading, PageHeader } from '@/components/ui';

export default function Roles() {
  const { user } = useAuth();
  const navigate = useNavigate();
  // A company has a few dozen roles at most: one page of 100 holds them all.
  const roles = useQuery({ queryKey: ['roles', 'list'], queryFn: () => api<Page<Role>>('/roles?pageSize=100') });

  return (
    <>
      <PageHeader
        title="Role Master"
        description="What each role may see and do, the fields it cannot see, and its approval limits"
        actions={can(user, 'sys.role.create') && <Link to="/admin/roles/new"><Button><Plus className="h-4 w-4" /> New role</Button></Link>}
      />
      {roles.isLoading && <Loading />}
      {roles.error && <Alert>{errorText(roles.error)}</Alert>}
      {roles.data && (
        <div className="overflow-hidden rounded-lg border border-border bg-background">
          <table className="w-full text-sm">
            <thead className="bg-muted/60 text-left text-xs uppercase tracking-wide text-muted-foreground">
              <tr><th className="px-3 py-2">Role</th><th className="px-3 py-2">Description</th><th className="px-3 py-2 text-right">Permissions</th><th className="px-3 py-2 text-right">Users</th><th className="px-3 py-2">Status</th></tr>
            </thead>
            <tbody>
              {roles.data.items.map((r) => (
                <tr key={r.id} tabIndex={0} className="cursor-pointer border-t border-border hover:bg-accent/60"
                  onClick={() => navigate(`/admin/roles/${r.id}`)} onKeyDown={(e) => e.key === 'Enter' && navigate(`/admin/roles/${r.id}`)}>
                  <td className="px-3 py-2 font-medium">{r.name} {r.isSystem && <Badge tone="info">Seeded</Badge>}</td>
                  <td className="px-3 py-2 text-muted-foreground">{r.description}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{r.permissions.length}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{r._count.users}</td>
                  <td className="px-3 py-2"><ActiveBadge active={r.isActive} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
