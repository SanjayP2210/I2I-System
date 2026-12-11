import { OpeningStockAction, openingStockActionRefusal, OpeningStockStatus, STOCK_COST_FIELD } from '@erp/shared';
import { can, isHidden, PermissionHolder } from '@/lib/permissions';
import type { OpeningStock } from './storesUi';

/** One line as typed: numbers stay text until saved. */
export interface FormLine { itemId: string; godownId: string; locationId: string; stockType: string; qty: string; rate: string }
export interface OpeningForm { docDate: string; remarks: string; lines: FormLine[] }

export const emptyLine = (godownId = ''): FormLine => ({ itemId: '', godownId, locationId: '', stockType: 'FRESH', qty: '', rate: '' });
export const emptyOpeningForm = (today = new Date().toISOString().slice(0, 10)): OpeningForm => ({ docDate: today, remarks: '', lines: [emptyLine()] });

export const formFromOpening = (d: OpeningStock): OpeningForm => ({
  docDate: d.docDate.slice(0, 10), remarks: d.remarks ?? '',
  lines: d.lines.map((l) => ({ itemId: l.itemId, godownId: l.godownId, locationId: l.locationId ?? '', stockType: l.stockType, qty: String(Number(l.qty)), rate: l.rate === undefined ? '' : String(Number(l.rate)) })),
});

/**
 * The body for the API: complete lines only (item, godown and a quantity above zero); a blank rate is left out (the
 * server takes the item's purchase rate), and so is every rate when the user's role hides the purchase rate.
 */
export function openingBody(f: OpeningForm, hideCost: boolean, rowVersion?: number) {
  const lines = f.lines
    .filter((l) => l.itemId && l.godownId && Number(l.qty) > 0)
    .map((l) => ({
      itemId: l.itemId, godownId: l.godownId, locationId: l.locationId || null, stockType: l.stockType || 'FRESH', qty: Number(l.qty),
      ...(!hideCost && l.rate.trim() !== '' ? { rate: Number(l.rate) } : {}),
    }));
  return { docDate: f.docDate, ...(f.remarks.trim() ? { remarks: f.remarks.trim() } : {}), lines, ...(rowVersion !== undefined ? { rowVersion } : {}) };
}

export type OpeningAct = Exclude<OpeningStockAction, 'edit'>;
export const OPENING_ACT_LABEL: Record<OpeningAct, string> = { submit: 'Submit for approval', approve: 'Approve and post', reject: 'Reject', cancel: 'Cancel' };
const PERM: Record<OpeningAct, string> = { submit: 'sto.opening_stock.edit', approve: 'sto.opening_stock.approve', reject: 'sto.opening_stock.approve', cancel: 'sto.opening_stock.cancel' };

/** The action buttons an entry shows: allowed in its status and held by the user. */
export const openingActions = (user: PermissionHolder | null | undefined, status: OpeningStockStatus) =>
  (Object.keys(OPENING_ACT_LABEL) as OpeningAct[]).filter((a) => !openingStockActionRefusal(status, a) && can(user, PERM[a]));

/** A role that hides the purchase rate sees and types no rate or value. */
export const hidesCost = (user: PermissionHolder | null | undefined) => isHidden(user, STOCK_COST_FIELD);
