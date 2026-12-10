import { Plus, Trash2 } from 'lucide-react';
import { RefSelect } from '@/components/RefSelect';
import { Button, Input } from '@/components/ui';
import { Item } from '@/lib/types';

/** One editable BOM line: an existing line keeps its id (order BOM), a new one has none. */
export interface BomLineForm { id?: string; itemId: string | null; item?: { id: string; code: string; name: string; unit?: string }; qty: string; scrapPct: string; remarks: string; note?: string }
export const emptyBomLine = (): BomLineForm => ({ itemId: null, qty: '1', scrapPct: '0', remarks: '' });

/**
 * The lines grid of a BOM form: item (approved, active items only), quantity per unit of the product, unit (from the
 * item), scrap % and remarks. Full-page, inline (13: no pop-up forms).
 */
export function BomLinesEditor({ lines, onChange, idPrefix = 'line' }: { lines: BomLineForm[]; onChange: (l: BomLineForm[]) => void; idPrefix?: string }) {
  const set = (i: number, patch: Partial<BomLineForm>) => onChange(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  return (
    <div className="space-y-2">
      <div className="hidden grid-cols-[2fr_6rem_4rem_6rem_2fr_2.5rem] gap-2 text-xs text-muted-foreground sm:grid">
        <span>Item (part code)</span><span>Qty per unit</span><span>Unit</span><span>Scrap %</span><span>Remarks</span><span />
      </div>
      {lines.map((l, i) => (
        <div key={l.id ?? `n${i}`} className="grid gap-2 sm:grid-cols-[2fr_6rem_4rem_6rem_2fr_2.5rem] sm:items-center">
          <div>
            <RefSelect id={`${idPrefix}-item-${i}`} endpoint="/masters/items" filter={{ usable: 'true' }} searchable value={l.itemId} allowEmpty emptyLabel="Choose…"
              current={l.item ?? null} label={(x: { code: string; name: string }) => `${x.code}: ${x.name}`}
              onChange={(v, row) => { const it = row as Item | undefined; set(i, { itemId: v, item: it ? { id: it.id, code: it.code, name: it.name, unit: it.uom.code } : undefined }); }} />
            {l.note && <div className="mt-0.5 text-xs text-muted-foreground">{l.note}</div>}
          </div>
          <Input aria-label={`Quantity, line ${i + 1}`} type="number" min={0} step="0.0001" value={l.qty} onChange={(e) => set(i, { qty: e.target.value })} />
          <span className="text-sm text-muted-foreground">{l.item?.unit ?? '—'}</span>
          <Input aria-label={`Scrap %, line ${i + 1}`} type="number" min={0} max={99.99} step="0.01" value={l.scrapPct} onChange={(e) => set(i, { scrapPct: e.target.value })} />
          <Input aria-label={`Remarks, line ${i + 1}`} maxLength={500} value={l.remarks} onChange={(e) => set(i, { remarks: e.target.value })} />
          <Button type="button" variant="ghost" size="sm" aria-label={`Remove line ${i + 1}`} onClick={() => onChange(lines.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button>
        </div>
      ))}
      <Button type="button" variant="secondary" size="sm" onClick={() => onChange([...lines, emptyBomLine()])}><Plus className="h-4 w-4" /> Add line</Button>
    </div>
  );
}

/** Lines as the API takes them: blank rows left out, numbers as numbers. */
export const bomLinesBody = (lines: BomLineForm[]) => lines.filter((l) => l.itemId).map((l) => ({
  ...(l.id ? { id: l.id } : {}), itemId: l.itemId!, qty: Number(l.qty), scrapPct: Number(l.scrapPct || 0), ...(l.remarks.trim() ? { remarks: l.remarks.trim() } : {}),
}));
