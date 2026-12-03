/**
 * Rules for "Select → Complete" on the Orders screen. Mirrors the backend
 * (OD_Mobile_Backend orderController.bulkCompleteOrders).
 */
import type { Order } from '../types';

/** How long the Undo bar waits before the change is sent to the server. */
export const UNDO_SECONDS = 5;

/** Orders that can still be completed (not already completed or cancelled). */
export const isCompletable = (o: Pick<Order, 'status'>) => o.status !== 'delivered' && o.status !== 'cancelled';

const isCashUnpaid = (o: any) => {
  const type = String(o.paymentType || o.paymentMethod || '').toLowerCase();
  return (type === 'cash' || type === 'cod') && String(o.paymentStatus || '').toLowerCase() !== 'paid' && !o.table?.sessionId;
};

/** What the order looks like once completed (used for the instant on-screen change). */
export function completionPatch(o: any): Partial<Order> {
  const patch: any = { status: 'delivered' };
  if (!o.acceptanceStatus || o.acceptanceStatus === 'pending') {
    patch.acceptanceStatus = 'accepted';
    if (!o.acceptedAt) patch.acceptedAt = new Date().toISOString();
  }
  if (isCashUnpaid(o)) patch.paymentStatus = 'paid';
  return patch;
}

/** Totals for the preview sheet. */
export function summarizeSelection(orders: any[]) {
  const total = orders.reduce((sum, o) => sum + (Number(o.pricing?.totalAmount ?? o.totalAmount) || 0), 0);
  return {
    count: orders.length,
    total: Math.round(total * 100) / 100,
    newOrders: orders.filter((o) => o.status === 'placed' || !o.acceptanceStatus || o.acceptanceStatus === 'pending').length,
    cashToMarkPaid: orders.filter(isCashUnpaid).length,
  };
}

/** Toggles one id in a selection set (returns a new set). */
export function toggleId(set: Set<string>, id: string): Set<string> {
  const next = new Set(set);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}
