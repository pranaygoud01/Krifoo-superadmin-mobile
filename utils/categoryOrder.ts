/**
 * Category order as customers see it, per store type (each Home tab has its own order).
 * Mirrors the backend (OD_Mobile_Backend utils/categoryOrder.js): arranged categories first in
 * that order, then the rest by item count, then name.
 */
import type { Category } from '../types';

export type OrderStoreType = 'food' | 'grocery' | 'meat_poultry';

export const ORDER_STORE_TYPES: { value: OrderStoreType; label: string; tab: string }[] = [
  { value: 'food', label: 'Food', tab: 'Food' },
  { value: 'grocery', label: 'Grocery', tab: 'Grocery' },
  { value: 'meat_poultry', label: 'Meat & Poultry', tab: 'Store' },
];

const position = (c: Category, key: OrderStoreType) => {
  const v = c.sortOrders?.[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
};

/** Items in this category for a store type (falls back to the total on older servers). */
export const itemsFor = (c: Category, key: OrderStoreType) => c.itemCountsByType?.[key] ?? c.menuItemCount ?? 0;

/** Categories that belong in a store type's list: its own type, or "All stores". */
export const appliesTo = (c: Category, key: OrderStoreType) => {
  const t = c.categoryType || 'both';
  return t === 'both' || t === key;
};

export function customerOrder(list: Category[], key: OrderStoreType): Category[] {
  return list
    .filter((c) => appliesTo(c, key))
    .sort((a, b) => {
      const pa = position(a, key);
      const pb = position(b, key);
      if (pa !== null && pb !== null && pa !== pb) return pa - pb;
      if ((pa === null) !== (pb === null)) return pa === null ? 1 : -1;
      return itemsFor(b, key) - itemsFor(a, key) || (a.categoryName || '').localeCompare(b.categoryName || '');
    });
}

/** Moves one item to a new index (clamped), returning a new array. */
export function moveTo<T>(list: T[], from: number, to: number): T[] {
  const target = Math.max(0, Math.min(list.length - 1, to));
  if (from === target || from < 0 || from >= list.length) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(target, 0, item);
  return next;
}

export const byMostItems = (list: Category[], key: OrderStoreType) =>
  [...list].sort((a, b) => itemsFor(b, key) - itemsFor(a, key) || (a.categoryName || '').localeCompare(b.categoryName || ''));

export const byName = (list: Category[]) => [...list].sort((a, b) => (a.categoryName || '').localeCompare(b.categoryName || ''));
