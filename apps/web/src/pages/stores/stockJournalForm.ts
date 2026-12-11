import { OPENING_STOCK_STATUS_LABEL, StockJournalAction, stockJournalActionRefusal, StockJournalStatus, StockType } from '@erp/shared';
import { can, PermissionHolder } from '@/lib/permissions';
import type { Ref } from './storesUi';

export interface StockJournalLine {
  id: string; seq: number; itemId: string; godownId: string; locationId: string | null; stockType: StockType; direction: number; qty: string; rate?: string; value?: string; remarks: string | null;
  item: Ref & { uom: { code: string } | null }; godown: Ref; location: (Ref & { isRejected: boolean }) | null;
}
export interface StockJournal {
  id: string; rowVersion: number; docNo: string | null; docDate: string; status: StockJournalStatus; adjustReason: string; remarks: string | null; reason: string | null;
  totalIn: string; totalOut: string; totalValue?: string; approvalStep: number | null; enteredByName: string | null; authByName: string | null; authAt: string | null;
  branch: Ref; voucherType: Ref; lines: StockJournalLine[];
}
export type StockJournalRow = Omit<StockJournal, 'lines' | 'branch' | 'voucherType' | 'enteredByName' | 'authByName'> & { _count: { lines: number } };

/** One line as typed: numbers stay text until saved; direction '1' increases, '-1' decreases. */
export interface JournalFormLine { itemId: string; godownId: string; locationId: string; stockType: string; direction: '1' | '-1'; qty: string; rate: string; remarks: string }
export interface JournalForm { docDate: string; adjustReason: string; remarks: string; lines: JournalFormLine[] }

export const emptyJournalLine = (godownId = '', direction: '1' | '-1' = '1'): JournalFormLine => ({ itemId: '', godownId, locationId: '', stockType: 'FRESH', direction, qty: '', rate: '', remarks: '' });
export const emptyJournalForm = (today = new Date().toISOString().slice(0, 10)): JournalForm => ({ docDate: today, adjustReason: '', remarks: '', lines: [emptyJournalLine()] });

export const formFromJournal = (d: StockJournal): JournalForm => ({
  docDate: d.docDate.slice(0, 10), adjustReason: d.adjustReason, remarks: d.remarks ?? '',
  lines: d.lines.map((l) => ({
    itemId: l.itemId, godownId: l.godownId, locationId: l.locationId ?? '', stockType: l.stockType, direction: l.direction < 0 ? '-1' : '1', qty: String(Number(l.qty)),
    rate: l.direction > 0 && l.rate !== undefined ? String(Number(l.rate)) : '', remarks: l.remarks ?? '',
  })),
});

/**
 * The body for the API: complete lines only (item, godown and a quantity above zero). A rate goes only with an
 * increase that has one typed (blank: the item's purchase rate), and never when the role hides the purchase rate; a
 * decrease goes out at the valuation cost.
 */
export function journalBody(f: JournalForm, hideCost: boolean, rowVersion?: number) {
  const lines = f.lines
    .filter((l) => l.itemId && l.godownId && Number(l.qty) > 0)
    .map((l) => ({
      itemId: l.itemId, godownId: l.godownId, locationId: l.locationId || null, stockType: l.stockType || 'FRESH', direction: Number(l.direction), qty: Number(l.qty),
      ...(!hideCost && l.direction === '1' && l.rate.trim() !== '' ? { rate: Number(l.rate) } : {}),
      ...(l.remarks.trim() ? { remarks: l.remarks.trim() } : {}),
    }));
  return {
    docDate: f.docDate, adjustReason: f.adjustReason.trim(), ...(f.remarks.trim() ? { remarks: f.remarks.trim() } : {}), lines,
    ...(rowVersion !== undefined ? { rowVersion } : {}),
  };
}

/** Why the form cannot be saved yet, or null. */
export function journalFormProblem(f: JournalForm): string | null {
  if (!f.adjustReason.trim()) return 'Say why the stock is adjusted';
  if (!f.lines.some((l) => l.itemId && l.godownId && Number(l.qty) > 0)) return 'Add at least one line with an item, a godown and a quantity';
  return null;
}

export type JournalAct = Exclude<StockJournalAction, 'edit'>;
export const JOURNAL_ACT_LABEL: Record<JournalAct, string> = { submit: 'Submit for approval', approve: 'Approve and post', reject: 'Reject', cancel: 'Cancel' };
const PERM: Record<JournalAct, string> = { submit: 'sto.stock_journal.edit', approve: 'sto.stock_journal.approve', reject: 'sto.stock_journal.approve', cancel: 'sto.stock_journal.cancel' };

/** The action buttons a journal shows: allowed in its status and held by the user. */
export const journalActions = (user: PermissionHolder | null | undefined, status: StockJournalStatus) =>
  (Object.keys(JOURNAL_ACT_LABEL) as JournalAct[]).filter((a) => !stockJournalActionRefusal(status, a) && can(user, PERM[a]));

export const JOURNAL_STATUS_LABEL = OPENING_STOCK_STATUS_LABEL;
