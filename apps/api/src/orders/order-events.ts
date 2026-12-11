/** Order events (04 Events), in a file of their own so listeners can import them without a cycle. */

/** Raised when Order Clearance confirms an order; Invoice Clearance opens its request (planning, BOM check and shortage will listen too). */
export const ORDER_CONFIRMED = 'order.confirmed';
export interface OrderConfirmedEvent { tenantId: string; orderId: string; docNo: string; branchId: string; confirmedAmount: string; clearedBy: string }
