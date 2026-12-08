import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { User } from '@/lib/types';
import { ActiveBadge, Alert, Button, Loading, PageHeader } from '@/components/ui';

export default function Users() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const users = useQuery({ queryKey: ['users'], queryFn: () => api<User[]>('/users') });

  return (
    <>
      <PageHeader
        title="Users"
        description="Who can sign in, and with which roles"
        actions={can(user, 'sys.users.create') && <Link to="/system/users/new"><Button><Plus className="h-4 w-4" /> New user</Button></Link>}
      />
      {users.isLoading && <Loading />}
      {users.error && <Alert>{errorText(users.error)}</Alert>}
      {users.data && (
        <div className="overflow-hidden rounded-lg border border-border bg-background">
          <table className="w-full text-sm">
            <thead className="bg-muted/60 text-left text-xs uppercase tracking-wide text-muted-foreground">
              <tr><th className="px-3 py-2">Username</th><th className="px-3 py-2">Full name</th><th className="px-3 py-2">Email</th><th className="px-3 py-2">Roles</th><th className="px-3 py-2">Status</th></tr>
            </thead>
            <tbody>
              {users.data.map((u) => (
                <tr key={u.id} tabIndex={0} className="cursor-pointer border-t border-border hover:bg-accent/60"
                  onClick={() => navigate(`/system/users/${u.id}`)} onKeyDown={(e) => e.key === 'Enter' && navigate(`/system/users/${u.id}`)}>
                  <td className="px-3 py-2 font-medium">{u.username}</td>
                  <td className="px-3 py-2">{u.fullName}</td>
                  <td className="px-3 py-2 text-muted-foreground">{u.email}</td>
                  <td className="px-3 py-2">{u.roles.map((r) => r.role.name).join(', ')}</td>
                  <td className="px-3 py-2"><ActiveBadge active={u.isActive} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
