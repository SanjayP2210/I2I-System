import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/lib/auth';
import { landingPath } from '@/lib/nav';
import { ApiError, errorText } from '@/lib/api';
import { useDocumentTitle } from '@/lib/brand';
import { Logo } from '@/components/Logo';
import { Alert, Button, Field, Input } from '@/components/ui';

const schema = z.object({
  tenant: z.string().trim().min(1, 'Enter your company code').transform((v) => v.toUpperCase()),
  username: z.string().trim().min(1, 'Enter your username'),
  password: z.string().min(1, 'Enter your password'),
});
type Form = z.input<typeof schema>;
type Parsed = z.output<typeof schema>;

export default function Login() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<Form, unknown, Parsed>({ resolver: zodResolver(schema) });
  useDocumentTitle('Sign in');

  const from = (location.state as { from?: string } | null)?.from;
  if (user) return <Navigate to={user.context.branch && user.context.fy ? landingPath(user, from) : '/context'} replace state={{ from }} />;

  const onSubmit = async (v: Parsed) => {
    setError(null);
    try {
      const profile = await login(v.tenant, v.username, v.password);
      // With one branch and a current year the choice is made already; otherwise the user picks them next.
      if (profile.context.branch && profile.context.fy) navigate(landingPath(profile, from), { replace: true });
      else navigate('/context', { replace: true, state: { from } });
    } catch (e) {
      // 429: too many failed sign-ins; the server's message says how long to wait.
      setError(e instanceof ApiError && e.status === 401 ? 'Company code, username or password is incorrect.' : errorText(e));
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-6 p-4">
      <Logo variant="full" size={56} />
      <form onSubmit={handleSubmit(onSubmit)} className="w-full max-w-sm space-y-4 rounded-lg border border-border bg-background p-6 shadow-sm" noValidate>
        <div>
          <h1 className="text-xl font-semibold">Sign in</h1>
          <p className="text-sm text-muted-foreground">Use the company code your administrator gave you.</p>
        </div>
        {error && <Alert>{error}</Alert>}
        <Field label="Company code" htmlFor="tenant" error={errors.tenant?.message}>
          <Input id="tenant" autoComplete="organization" autoFocus className="uppercase" {...register('tenant')} />
        </Field>
        <Field label="Username" htmlFor="username" error={errors.username?.message}>
          <Input id="username" autoComplete="username" {...register('username')} />
        </Field>
        <Field label="Password" htmlFor="password" error={errors.password?.message}>
          <Input id="password" type="password" autoComplete="current-password" {...register('password')} />
        </Field>
        <Button type="submit" className="w-full" disabled={isSubmitting}>{isSubmitting ? 'Signing in…' : 'Sign in'}</Button>
      </form>
    </div>
  );
}
