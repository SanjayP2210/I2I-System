import { ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { api, ApiError, errorText } from '@/lib/api';
import { Alert, Button, Card } from './ui';

/**
 * Create-or-update for full-page forms. Updates send the loaded rowVersion; a 409 means someone else saved first.
 * On success the list cache is refreshed and the user returns to the list.
 */
export function useSave<TBody, TResult = unknown>(opts: { key: string; path: string; id?: string; backTo: string }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  return useMutation({
    mutationFn: (body: TBody) =>
      api<TResult>(opts.id ? `${opts.path}/${opts.id}` : opts.path, { method: opts.id ? 'PUT' : 'POST', json: body }),
    onSuccess: async () => {
      // Refetch inactive lists too, so the list does not flash the old row when the user lands back on it.
      await qc.invalidateQueries({ queryKey: [opts.key], refetchType: 'all' });
      navigate(opts.backTo);
    },
  });
}

/** Error banner for a save; a version conflict offers a reload. */
export function SaveError({ error }: { error: unknown }) {
  if (!error) return null;
  if (error instanceof ApiError && error.status === 409) {
    return (
      <Alert>
        {error.message}{' '}
        <button type="button" className="font-medium underline" onClick={() => window.location.reload()}>Reload</button>
      </Alert>
    );
  }
  return <Alert>{errorText(error)}</Alert>;
}

/** Full-page form frame: sections in a card, Save / Cancel at the bottom. */
export function FormPage({ onSubmit, children, saving, canSave, backTo, error }: {
  onSubmit: () => void; children: ReactNode; saving: boolean; canSave: boolean; backTo: string; error: unknown;
}) {
  const navigate = useNavigate();
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSubmit(); }} noValidate className="max-w-4xl space-y-4">
      <SaveError error={error} />
      <Card className="space-y-6">{children}</Card>
      <div className="flex gap-2">
        {canSave && <Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button>}
        <Button variant="secondary" onClick={() => navigate(backTo)}>{canSave ? 'Cancel' : 'Back'}</Button>
      </div>
    </form>
  );
}

/**
 * Blank text inputs are sent as null, not omitted: an omitted field keeps its old value on update,
 * so clearing a GSTIN or phone would otherwise silently not save.
 */
export function blankToNull<T extends Record<string, unknown>>(v: T): { [K in keyof T]: T[K] | null } {
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v)) out[k] = typeof x === 'string' && x.trim() === '' ? null : x;
  return out as { [K in keyof T]: T[K] | null };
}
