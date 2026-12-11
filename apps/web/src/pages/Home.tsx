import { Link } from 'react-router-dom';
import { useAuth } from '@/lib/auth';
import { visibleNav } from '@/lib/nav';
import { Card, PageHeader } from '@/components/ui';

/** Simple home for Phase 1. The "My work" inbox (documents waiting for me) arrives with approvals in Phase 2. */
export default function Home() {
  const { user } = useAuth();
  const groups = visibleNav(user);
  return (
    <>
      <PageHeader title={`Welcome, ${user?.fullName ?? ''}`} description={`${user?.tenantName} · press Ctrl+K to jump to any page, document or party`} />
      {groups.length === 0 && <Card><p className="text-sm text-muted-foreground">Your role has no pages yet. Ask an administrator to grant access in Role Master.</p></Card>}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {groups.map((g) => (
          <Card key={g.label}>
            <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">{g.label}</h2>
            <ul className="space-y-1">
              {g.items.map((i) => (
                <li key={i.path}><Link to={i.path} className="text-sm text-primary hover:underline">{i.label}</Link></li>
              ))}
            </ul>
          </Card>
        ))}
      </div>
    </>
  );
}
