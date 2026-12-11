import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { formatNumber } from '@/lib/format';
import { Select } from '@/components/ui';
import { effectiveGodown, LinePlace, Places, usableAt } from './places';

/** Godowns of the working branch, its main godown and the usable stock of the items on the form. */
export function usePlaces(base: '/dispatch/challans' | '/dispatch/invoices', itemIds: string[], enabled = true) {
  const ids = [...new Set(itemIds.filter(Boolean))].sort();
  return useQuery({
    queryKey: [base, 'godowns', ids], enabled,
    queryFn: () => api<Places>(`${base}/godowns${ids.length ? `?itemIds=${ids.join(',')}` : ''}`),
    staleTime: 30_000,
  });
}

/**
 * Where a dispatch line's goods leave from: a godown (default the branch's main godown) and optionally a location in
 * it, each with the item's usable stock there, so the user sees where the stock is.
 */
export function GodownPick({ id, places, itemId, value, onChange, disabled }: {
  id: string; places: Places | undefined; itemId?: string; value: LinePlace; onChange: (v: LinePlace) => void; disabled?: boolean;
}) {
  const main = places?.godowns.find((g) => g.id === places.mainGodownId);
  const gid = effectiveGodown(places, value);
  const godown = places?.godowns.find((g) => g.id === gid);
  const qty = (g: string, l?: string) => (itemId ? ` · ${formatNumber(usableAt(places, itemId, g, l))} usable` : '');
  return (
    <div className="flex flex-wrap gap-1">
      <Select id={id} aria-label="Godown" className="w-auto" disabled={disabled} value={value.godownId} onChange={(e) => onChange({ godownId: e.target.value, locationId: '' })}>
        <option value="">{main ? `Main godown (${main.code}${qty(main.id)})` : 'Main godown'}</option>
        {places?.godowns.map((g) => <option key={g.id} value={g.id}>{g.code}{qty(g.id)}</option>)}
      </Select>
      {godown && godown.locations.length > 0 && (
        <Select id={`${id}-loc`} aria-label="Location" className="w-auto" disabled={disabled} value={value.locationId}
          onChange={(e) => onChange({ godownId: value.godownId || gid, locationId: e.target.value })}>
          <option value="">Any location</option>
          {godown.locations.map((l) => <option key={l.id} value={l.id}>{l.code}{qty(godown.id, l.id)}</option>)}
        </Select>
      )}
    </div>
  );
}
