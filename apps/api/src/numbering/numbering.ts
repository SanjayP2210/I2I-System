/** Pure formatter. Tokens: {T} tenant code, {FY} FY code, {N:5} zero-padded number. */
export function formatDocNo(pattern: string, ctx: { tenant: string; fy: string; no: number }): string {
  return pattern
    .replace('{T}', ctx.tenant)
    .replace('{FY}', ctx.fy)
    .replace(/\{N:(\d+)\}/, (_m, w) => String(ctx.no).padStart(Number(w), '0'));
}

export const DEFAULT_SERIES: Record<string, string> = {
  VR: '{T}/VR/{N:4}/{FY}',
  QT: '{T}/QT/{N:5}/{FY}',
  PRO: '{T}/PRO/{N:4}/{FY}',
  OB: '{T}/OB/{N:5}/{FY}',
  PROD: '{T}/PROD/{N:5}/{FY}',
  IND: '{T}/IND/{N:5}/{FY}',
  GR: '{T}/GR/{FY}/{N:5}',
  QC: '{T}/QC/{N:5}/{FY}',
  SR: '{T}/SR/{N:5}/{FY}',
  DC: '{T}/DC/{N:5}/{FY}',
  SRT: '{T}/SRT/{N:5}/{FY}',
};
