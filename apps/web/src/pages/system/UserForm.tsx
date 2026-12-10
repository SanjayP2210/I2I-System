import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { Branch, Page, Role, User } from '@/lib/types';
import { FormPage, useSave } from '@/components/form';
import { RefSelect } from '@/components/RefSelect';
import { formatDateTime } from '@/lib/format';
import { Alert, Checkbox, Field, Input, Loading, PageHeader } from '@/components/ui';

const base = z.object({
  username: z.string().trim().min(3, 'At least 3 characters').max(40).regex(/^[a-zA-Z0-9._-]+$/, 'Letters, digits, dot, dash or underscore only'),
  fullName: z.string().trim().min(1, 'Full name is required').max(100),
  email: z.string().trim().refine((v) => !v || z.email().safeParse(v).success, 'Enter a valid email'),
  password: z.string(),
  roleIds: z.array(z.string()).min(1, 'Pick at least one role'),
  branchIds: z.array(z.string()).min(1, 'Pick at least one branch: a user without one cannot sign in'),
  isActive: z.boolean(),
  reportsToId: z.string().nullable(),
});
// New users need a password; on edit a blank password means "keep the current one".
const createSchema = base.extend({ password: z.string().min(8, 'At least 8 characters') });
const editSchema = base.extend({ password: z.string().refine((v) => v === '' || v.length >= 8, 'At least 8 characters, or leave blank') });
type FormValues = z.infer<typeof base>;

const empty: FormValues = { username: '', fullName: '', email: '', password: '', roleIds: [], branchIds: [], isActive: true, reportsToId: null };

export default function UserForm() {
  const { id = 'new' } = useParams();
  const isNew = id === 'new';
  const { user: me } = useAuth();
  const canSave = can(me, isNew ? 'sys.user.create' : 'sys.user.edit');
  const users = useQuery({ queryKey: ['users', id], queryFn: () => api<User>(`/users/${id}`), enabled: !isNew });
  const roles = useQuery({ queryKey: ['roles', 'list'], queryFn: () => api<Page<Role>>('/roles?pageSize=100') });
  const branches = useQuery({ queryKey: ['branches', 'all'], queryFn: () => api<Page<Branch>>('/branches?pageSize=100') });
  const u = users.data;
  const save = useSave<object>({ key: 'users', path: '/users', id: isNew ? undefined : id, backTo: '/admin/users' });
  const isSelf = u?.id === me?.userId;

  const { register, control, handleSubmit, formState: { errors } } = useForm<FormValues>({
    resolver: zodResolver(isNew ? createSchema : editSchema),
    values: u ? { username: u.username, fullName: u.fullName, email: u.email ?? '', password: '', roleIds: u.roles.map((r) => r.role.id), branchIds: u.branches.map((b) => b.branch.id), isActive: u.isActive, reportsToId: u.reportsToId ?? null } : empty,
  });

  if (roles.isLoading || branches.isLoading || (!isNew && users.isLoading)) return <Loading />;
  if (roles.error || users.error || branches.error) return <Alert>{errorText(roles.error ?? users.error ?? branches.error)}</Alert>;
  if (!isNew && !u) return <Alert>User not found.</Alert>;

  const submit = handleSubmit((v) => {
    const common = { fullName: v.fullName, email: v.email || null, roleIds: v.roleIds, branchIds: v.branchIds, reportsToId: v.reportsToId ?? null };
    save.mutate(isNew
      ? { ...common, username: v.username, password: v.password }
      : { ...common, isActive: v.isActive, rowVersion: u!.rowVersion, ...(v.password ? { password: v.password } : {}) });
  });

  return (
    <>
      <PageHeader title={isNew ? 'New user' : u!.fullName} description={isNew ? 'Sign-in account' : `Username ${u!.username}`} />
      <FormPage onSubmit={submit} saving={save.isPending} canSave={canSave} backTo="/admin/users" error={save.error}>
        <fieldset disabled={!canSave} className="space-y-6">
          {u?.lockedUntil && new Date(u.lockedUntil) > new Date() && (
            <Alert tone="info">Sign-in is locked until {formatDateTime(u.lockedUntil)} after too many failed attempts. Set a new password to unlock now.</Alert>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Username" htmlFor="username" error={errors.username?.message} hint={isNew ? undefined : 'Usernames cannot be changed'}>
              <Input id="username" autoComplete="off" disabled={!isNew} {...register('username')} />
            </Field>
            <Field label="Full name" htmlFor="fullName" error={errors.fullName?.message}><Input id="fullName" {...register('fullName')} /></Field>
            <Field label="Email" htmlFor="email" error={errors.email?.message}><Input id="email" type="email" {...register('email')} /></Field>
            <Field label="Reports to" htmlFor="reportsToId" hint="Reporting head: a Sales head sees the parties of everyone reporting to them">
              <Controller control={control} name="reportsToId" render={({ field }) => (
                <RefSelect id="reportsToId" endpoint="/users" value={field.value} onChange={field.onChange} allowEmpty emptyLabel="Nobody"
                  label={(x: { fullName: string; username: string }) => `${x.fullName} (${x.username})`} current={u?.reportsTo ? { ...u.reportsTo, username: '' } : null} />
              )} />
            </Field>
            <Field label={isNew ? 'Password' : 'New password'} htmlFor="password" error={errors.password?.message} hint={isNew ? 'Company minimum length; not the username or a common password' : 'Leave blank to keep the current password. Setting one also lifts a sign-in lock.'}>
              <Input id="password" type="password" autoComplete="new-password" {...register('password')} />
            </Field>
          </div>

          <section>
            <h2 className="mb-2 text-sm font-semibold">Roles</h2>
            <Controller
              control={control}
              name="roleIds"
              render={({ field }) => (
                <div className="grid gap-2 sm:grid-cols-3">
                  {roles.data!.items.map((r) => (
                    <label key={r.id} className="flex items-center gap-2 text-sm">
                      <Checkbox
                        checked={field.value.includes(r.id)}
                        onChange={(e) => field.onChange(e.target.checked ? [...field.value, r.id] : field.value.filter((x) => x !== r.id))}
                      />
                      {r.name}
                    </label>
                  ))}
                </div>
              )}
            />
            {errors.roleIds && <p className="mt-1 text-xs text-destructive" role="alert">{errors.roleIds.message}</p>}
            {!isNew && <p className="mt-2 text-xs text-muted-foreground">Role and branch changes apply on the user's next request; they do not need to sign in again.</p>}
          </section>

          <section>
            <h2 className="mb-2 text-sm font-semibold">Branches</h2>
            <Controller
              control={control}
              name="branchIds"
              render={({ field }) => (
                <div className="grid gap-2 sm:grid-cols-3">
                  {branches.data!.items.filter((b) => b.isActive || field.value.includes(b.id)).map((b) => (
                    <label key={b.id} className="flex items-center gap-2 text-sm">
                      <Checkbox
                        checked={field.value.includes(b.id)}
                        onChange={(e) => field.onChange(e.target.checked ? [...field.value, b.id] : field.value.filter((x) => x !== b.id))}
                      />
                      {b.name} <span className="font-mono text-xs text-muted-foreground">{b.code}</span>
                    </label>
                  ))}
                </div>
              )}
            />
            {errors.branchIds && <p className="mt-1 text-xs text-destructive" role="alert">{errors.branchIds.message}</p>}
            <p className="mt-2 text-xs text-muted-foreground">The user chooses one of these after signing in, and works only there.</p>
          </section>

          {!isNew && (
            <label className="flex items-center gap-2 text-sm">
              <Checkbox disabled={isSelf} {...register('isActive')} /> Active (inactive users cannot sign in)
              {isSelf && <span className="text-xs text-muted-foreground">You cannot deactivate yourself.</span>}
            </label>
          )}
        </fieldset>
      </FormPage>
    </>
  );
}
