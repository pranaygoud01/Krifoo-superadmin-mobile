/**
 * Pure helpers for the drag-to-reorder list (components/ui/SortableList.tsx).
 * Marked as worklets so they also run on the UI thread during a drag.
 */

export type Positions = Record<string, number>;

/** { id: index } from an ordered list of ids. */
export function positionsFrom(ids: string[]): Positions {
  'worklet';
  const out: Positions = {};
  for (let i = 0; i < ids.length; i++) out[ids[i]] = i;
  return out;
}

/** Moves `id` to index `to`; everything between shifts by one. Returns a new map. */
export function movePosition(positions: Positions, id: string, to: number): Positions {
  'worklet';
  const from = positions[id];
  if (from === undefined || from === to) return positions;
  const out: Positions = {};
  for (const key in positions) {
    const p = positions[key];
    if (key === id) out[key] = to;
    else if (from < to && p > from && p <= to) out[key] = p - 1;
    else if (from > to && p >= to && p < from) out[key] = p + 1;
    else out[key] = p;
  }
  return out;
}

/** Index a dragged row lands on for its current top offset. */
export function indexForOffset(top: number, rowHeight: number, count: number): number {
  'worklet';
  return Math.max(0, Math.min(count - 1, Math.round(top / rowHeight)));
}

/** Ids in position order. */
export function orderFrom(positions: Positions): string[] {
  'worklet';
  return Object.keys(positions).sort((a, b) => positions[a] - positions[b]);
}
