/**
 * List filters in the address bar (?q=&type=&isActive=...), so Back, links and saved filters all restore the same
 * view. Saved filters keep these parameters (never the page number).
 */

/** The filter parameters of a list, read from the URL: q plus the list's own filter keys, blanks left out. */
export function filterParamsOf(params: URLSearchParams, keys: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of ['q', ...keys]) {
    const v = params.get(k);
    if (v) out[k] = v;
  }
  return out;
}

/** The URL after applying a saved filter: its parameters replace the list's filters, other parameters stay, page 1. */
export function applyFilterParams(current: URLSearchParams, keys: readonly string[], next: Record<string, string>): URLSearchParams {
  const p = new URLSearchParams(current);
  for (const k of ['q', 'page', ...keys]) p.delete(k);
  for (const [k, v] of Object.entries(next)) if (v && (k === 'q' || keys.includes(k))) p.set(k, v);
  return p;
}

/** True when the filters on screen are exactly those of a saved filter (to show it as selected). */
export function sameFilters(a: Record<string, string>, b: Record<string, string>): boolean {
  const ka = Object.keys(a).filter((k) => a[k]);
  const kb = Object.keys(b).filter((k) => b[k]);
  return ka.length === kb.length && ka.every((k) => a[k] === b[k]);
}

/** File name from a Content-Disposition header, or the fallback. */
export function fileNameOf(disposition: string | null, fallback: string): string {
  const m = disposition?.match(/filename="?([^";]+)"?/i);
  return m ? m[1] : fallback;
}
