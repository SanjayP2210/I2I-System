import { DOC_STATUSES, ORDER_STATUSES } from '@erp/shared';

/** One record from GET /search (mirrors apps/api/src/search/search.module.ts). */
export interface SearchHit {
  type: string; typeLabel: string; id: string; number: string; party: string | null; date: string | null; status: string | null; link: string;
}
export interface SearchResult { items: SearchHit[]; total: number; page: number; pageSize: number }

/** The shortest query sent to the server (the API returns nothing for less). */
export const SEARCH_MIN_LENGTH = 2;

const MASTER_STATUSES: Record<string, string> = { DRAFT: 'Draft', SUBMITTED: 'Submitted', APPROVED: 'Approved', REJECTED: 'Rejected', INACTIVE: 'Inactive' };

/** A status code in words: orders use the order statuses, other documents the document statuses, masters their approval. */
export function searchStatusLabel(type: string, status: string | null): string {
  if (!status) return '';
  if (type === 'order') return status === 'DRAFT' ? 'Draft' : ORDER_STATUSES[status as keyof typeof ORDER_STATUSES] ?? status;
  return DOC_STATUSES[status as keyof typeof DOC_STATUSES] ?? MASTER_STATUSES[status] ?? status;
}

/** Hits grouped by type, in the order the server sent them (documents first, then masters). */
export function groupHits(items: SearchHit[]): { type: string; label: string; items: SearchHit[] }[] {
  const groups: { type: string; label: string; items: SearchHit[] }[] = [];
  for (const h of items) {
    let g = groups.find((x) => x.type === h.type);
    if (!g) groups.push((g = { type: h.type, label: h.typeLabel, items: [] }));
    g.items.push(h);
  }
  return groups;
}

/** One row of the Ctrl+K list: a page, a record, or "all results" for the query. */
export interface PaletteEntry { key: string; kind: 'page' | 'record' | 'all'; label: string; hint: string; path: string }

/**
 * The Ctrl+K list: matching pages first, then records found by number or party, then a link to the full results page
 * (only when the query is long enough to search records).
 */
export function paletteEntries(pages: { path: string; label: string; group: string }[], hits: SearchHit[], query: string): PaletteEntry[] {
  const q = query.trim();
  const out: PaletteEntry[] = pages.map((p) => ({ key: `page:${p.path}`, kind: 'page', label: p.label, hint: p.group, path: p.path }));
  for (const h of hits) out.push({ key: `rec:${h.type}:${h.id}`, kind: 'record', label: h.party && h.party !== h.number ? `${h.number} · ${h.party}` : h.number, hint: h.typeLabel, path: h.link });
  if (q.length >= SEARCH_MIN_LENGTH) out.push({ key: 'all', kind: 'all', label: `See all results for “${q}”`, hint: 'Search', path: `/search?q=${encodeURIComponent(q)}` });
  return out;
}
