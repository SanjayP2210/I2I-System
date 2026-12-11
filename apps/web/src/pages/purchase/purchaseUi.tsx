import { INDENT_SOURCES, INDENT_STATUS_LABEL, IndentSource, IndentStatus, PO_STATUS_LABEL, PoStatus, REQUISITION_STATUS_LABEL, RequisitionStatus, SHORTAGE_STATUSES, ShortageStatus } from '@erp/shared';
import { Badge } from '@/components/ui';

const INDENT_TONE = { DR: 'neutral', SB: 'warning', AU: 'success', RJ: 'danger', CN: 'neutral', CL: 'info' } as const;
const SHORT_TONE = { SHORT: 'danger', INDENTED: 'warning', ON_ORDER: 'info', IN_STOCK: 'success' } as const;
const REQ_TONE = { DR: 'neutral', OP: 'warning', CL: 'success', CN: 'neutral' } as const;
const SOURCE_TONE = { SHORTAGE: 'info', MIN_STOCK: 'warning', MANUAL: 'neutral' } as const;

/** Statuses as badges with their word (13: never colour alone). */
export const IndentStatusBadge = ({ status }: { status: IndentStatus }) => <Badge tone={INDENT_TONE[status]}>{INDENT_STATUS_LABEL[status]}</Badge>;
export const ShortageStatusBadge = ({ status }: { status: ShortageStatus }) => <Badge tone={SHORT_TONE[status]}>{SHORTAGE_STATUSES[status]}</Badge>;
export const RequisitionStatusBadge = ({ status }: { status: RequisitionStatus }) => <Badge tone={REQ_TONE[status]}>{REQUISITION_STATUS_LABEL[status]}</Badge>;
export const SourceBadge = ({ source }: { source: IndentSource }) => <Badge tone={SOURCE_TONE[source]}>{INDENT_SOURCES[source]}</Badge>;

const PO_TONE = { DR: 'neutral', SB: 'warning', AU: 'success', RJ: 'danger', CN: 'neutral', CL: 'info' } as const;
export const PoStatusBadge = ({ status }: { status: PoStatus }) => <Badge tone={PO_TONE[status]}>{PO_STATUS_LABEL[status]}</Badge>;
