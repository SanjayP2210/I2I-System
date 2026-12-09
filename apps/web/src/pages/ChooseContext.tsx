import { FormEvent, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/lib/auth';
import { landingPath } from '@/lib/nav';
import { errorText } from '@/lib/api';
import { useDocumentTitle } from '@/lib/brand';
import { defaultChoice, fyLabel } from '@/lib/workContext';
import { Logo } from '@/components/Logo';
import { Alert, Button, Field, Select } from '@/components/ui';

/**
 * Full page after sign-in (and from the sidebar, to switch): the branch and financial year this tab works in.
 * Skipped at sign-in when the user has one branch and the company has a current year.
 */
export default function ChooseContext() {
  const { user, chooseContext, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from;
  useDocumentTitle('Choose branch and year');
  const d = defaultChoice(user?.branches ?? [], user?.financialYears ?? []);
  const [branch, setBranch] = useState(user?.context.branch?.code ?? d.branch ?? '');
  const [fy, setFy] = useState(user?.context.fy?.code ?? d.fy ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!user) return <Navigate to="/login" replace />;
  const year = user.financialYears.find((y) => y.code === fy);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const profile = await chooseContext(branch, fy);
      navigate(landingPath(profile, from), { replace: true });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-6 p-4">
      <Logo variant="full" size={56} />
      <form onSubmit={submit} className="w-full max-w-sm space-y-4 rounded-lg border border-border bg-background p-6 shadow-sm" noValidate>
        <div>
          <h1 className="text-xl font-semibold">Where are you working?</h1>
          <p className="text-sm text-muted-foreground">{user.fullName}, {user.tenantName}. Documents and numbers belong to this branch and year.</p>
        </div>
        {error && <Alert>{error}</Alert>}
        {!user.branches.length && <Alert>You are not set up to work in any branch. Ask an administrator.</Alert>}
        <Field label="Branch" htmlFor="branch">
          <Select id="branch" value={branch} onChange={(e) => setBranch(e.target.value)}>
            {user.branches.map((b) => <option key={b.id} value={b.code}>{b.name} ({b.code})</option>)}
          </Select>
        </Field>
        <Field label="Financial year" htmlFor="fy" hint={year && !year.isOpen ? 'This year is closed: you can read it, but not add documents.' : undefined}>
          <Select id="fy" value={fy} onChange={(e) => setFy(e.target.value)}>
            {user.financialYears.map((y) => (
              <option key={y.id} value={y.code}>{fyLabel(y.code)}{y.isCurrent ? ' (current)' : ''}{y.isOpen ? '' : ' (closed)'}</option>
            ))}
          </Select>
        </Field>
        <Button type="submit" className="w-full" disabled={busy || !branch || !fy}>{busy ? 'Opening…' : 'Continue'}</Button>
        <button type="button" className="w-full text-center text-sm text-muted-foreground hover:underline" onClick={() => { navigate('/login', { replace: true }); logout(); }}>
          Sign out
        </button>
      </form>
    </div>
  );
}
