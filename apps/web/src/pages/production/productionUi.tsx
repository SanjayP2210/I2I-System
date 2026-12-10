import { BOM_STATUS_LABEL, ORDER_BOM_STATUS_LABEL, PROD_STATUS_LABEL } from '@erp/shared';
import { Badge } from '@/components/ui';
import { BomStatus, OrderBomStatus, ProdStatus } from '@/lib/types';

const BOM_TONE = { DR: 'neutral', SB: 'warning', AU: 'success', RJ: 'danger' } as const;
const PROD_TONE = { DR: 'neutral', SB: 'warning', AU: 'info', RJ: 'danger', CL: 'success', CN: 'neutral' } as const;
const ORDER_BOM_TONE = { NONE: 'danger', PARTIAL: 'warning', FULL: 'success' } as const;

/** Status as a coloured badge with its word (13: never colour alone). */
export const BomStatusBadge = ({ status }: { status: BomStatus }) => <Badge tone={BOM_TONE[status]}>{BOM_STATUS_LABEL[status]}</Badge>;
export const ProdStatusBadge = ({ status, started }: { status: ProdStatus; started?: boolean }) =>
  <Badge tone={PROD_TONE[status]}>{status === 'AU' && started ? 'In production' : PROD_STATUS_LABEL[status]}</Badge>;
/** Red when no BOM exists, amber when some products lack one (12 Stores reference, Order BOM PO). */
export const OrderBomBadge = ({ status }: { status: OrderBomStatus }) => <Badge tone={ORDER_BOM_TONE[status]}>{ORDER_BOM_STATUS_LABEL[status]}</Badge>;

export const Info = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div><div className="text-xs text-muted-foreground">{label}</div><div>{children}</div></div>
);
