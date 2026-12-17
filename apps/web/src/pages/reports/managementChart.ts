/** Axis and labels of the Management View's bar chart (6e). */

/** A scale with round steps that holds every value and zero: four or five lines. */
export function barScale(values: readonly number[]): { top: number; bottom: number; ticks: number[] } {
  const high = Math.max(0, ...values);
  const low = Math.min(0, ...values);
  const raw = (high - low || 1) / 4;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 2.5, 5, 10].find((m) => m * pow >= raw) ?? 10) * pow;
  const top = Math.max(step, Math.ceil(high / step) * step);
  const bottom = low < 0 ? Math.floor(low / step) * step : 0;
  const ticks: number[] = [];
  for (let i = 0; bottom + i * step <= top + step / 1000; i++) ticks.push(Math.round((bottom + i * step) * 100) / 100);
  return { top, bottom, ticks };
}

/** An axis amount in lakh and crore: 2.5 L, 1 Cr. */
export function shortINR(n: number): string {
  const a = Math.abs(n);
  const f = (x: number, unit: string) => `${n < 0 ? '-' : ''}${Number(x.toFixed(2))}${unit}`;
  return a >= 1e7 ? f(a / 1e7, ' Cr') : a >= 1e5 ? f(a / 1e5, ' L') : a >= 1000 ? f(a / 1000, 'k') : f(a, '');
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** 2026-08 is Aug 26. */
export const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1] ?? m} ${m.slice(2, 4)}`;
