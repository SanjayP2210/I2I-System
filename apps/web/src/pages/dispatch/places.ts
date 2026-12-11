/** What the challan and invoice forms get from GET /dispatch/{challans|invoices}/godowns (3a-2). */
export interface PlaceGodown { id: string; code: string; name: string; locations: { id: string; code: string; name: string }[] }
export interface Places { mainGodownId: string | null; godowns: PlaceGodown[]; stock: { itemId: string; godownId: string; locationId: string | null; qty: number }[] }
/** A line's chosen place: blank godown means the branch's main godown (the server fills it in). */
export interface LinePlace { godownId: string; locationId: string }
export const NO_PLACE: LinePlace = { godownId: '', locationId: '' };

/** Usable stock of an item in a godown (all its locations), or in one location of it. */
export function usableAt(p: Places | undefined, itemId: string | undefined, godownId: string, locationId?: string): number {
  if (!p || !itemId || !godownId) return 0;
  return Math.round(p.stock
    .filter((s) => s.itemId === itemId && s.godownId === godownId && (locationId === undefined || (s.locationId ?? '') === locationId))
    .reduce((t, s) => t + s.qty, 0) * 1e4) / 1e4;
}

/** The godown a line goes out of: the one chosen, else the main godown. */
export const effectiveGodown = (p: Places | undefined, place: LinePlace) => place.godownId || p?.mainGodownId || '';

/** The place fields of a saved line, for the API: blank godown left out (main godown), blank location sent as none. */
export const placeBody = (place: LinePlace | undefined) =>
  place?.godownId ? { godownId: place.godownId, locationId: place.locationId || null } : {};

/** The place of a saved line, for the form. */
export const placeOf = (l: { godownId?: string | null; locationId?: string | null }): LinePlace => ({ godownId: l.godownId ?? '', locationId: l.locationId ?? '' });
