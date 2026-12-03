/**
 * Delivery hours: several time windows per day, each inside the store's opening hours.
 * Mirrors the backend rules (OD_Mobile_Backend utils/timings.js → normalizeHours):
 * a window may run past midnight, must sit inside a store window that day (or the overnight part
 * of it), and windows on the same day can't overlap.
 */
import { format12h, toMinutes } from './timeOfDay';

export type TimeWindow = { openTime: string; closeTime: string };
export type HoursDay = { day: string; isOpen: boolean; windows: TimeWindow[] };

export const WEEK = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
export const dayLabel = (d: string) => d.charAt(0).toUpperCase() + d.slice(1);

const DAY = 1440;

/** The windows a saved day has: its `slots`, or its single open/close pair (older records). */
export function windowsOf(day: any): TimeWindow[] {
  if (!day) return [];
  const list = Array.isArray(day.slots) && day.slots.length ? day.slots : day.openTime && day.closeTime ? [day] : [];
  return list
    .map((w: any) => ({ openTime: String(w.openTime), closeTime: String(w.closeTime) }))
    .sort((a: TimeWindow, b: TimeWindow) => toMinutes(a.openTime) - toMinutes(b.openTime));
}

/** Monday..Sunday from what the server returns (missing days are closed). */
export function toHoursDays(list: any[] | undefined): HoursDay[] {
  return WEEK.map((day) => {
    const found = (list || []).find((d) => String(d?.day).toLowerCase() === day);
    const windows = windowsOf(found);
    return { day, isOpen: Boolean(found?.isOpen) && windows.length > 0, windows };
  });
}

/** What the backend expects: the first window as openTime/closeTime (older apps) plus all windows. */
export function toPayload(days: HoursDay[]) {
  return days.map((d) => {
    const windows = [...d.windows].sort((a, b) => toMinutes(a.openTime) - toMinutes(b.openTime));
    return { day: d.day, isOpen: d.isOpen && windows.length > 0, ...(windows[0] || {}), slots: windows };
  });
}

const interval = (w: TimeWindow) => {
  const start = toMinutes(w.openTime);
  const close = toMinutes(w.closeTime);
  return { start, end: close < start ? close + DAY : close };
};

/** Store windows of a day as merged intervals (touching windows count as one). */
function storeRanges(storeDay: HoursDay | undefined) {
  const ranges = storeDay?.isOpen ? storeDay.windows.map(interval).sort((a, b) => a.start - b.start) : [];
  const merged: { start: number; end: number }[] = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (last && r.start === last.end) last.end = r.end;
    else merged.push({ ...r });
  }
  return merged;
}

/** "12:00 AM – 11:00 PM, 5:00 PM – 10:00 PM" or "Closed" */
export function describeWindows(windows: TimeWindow[]) {
  return windows.length ? windows.map((w) => `${format12h(w.openTime)} – ${format12h(w.closeTime)}`).join(', ') : 'Closed';
}

/**
 * Why a window can't be used on this day, or null when it's fine.
 * `others` are the day's other windows (to check overlaps).
 */
export function windowIssue(w: TimeWindow, others: TimeWindow[], storeDay: HoursDay | undefined): string | null {
  if (w.openTime === w.closeTime) return 'Start and end times can’t be the same.';
  if (!storeDay?.isOpen) return 'The store is closed this day.';
  const { start, end } = interval(w);
  const ranges = storeRanges(storeDay);
  const fits = [0, DAY].some((offset) => ranges.some((r) => r.start <= start + offset && end + offset <= r.end));
  if (!fits) return `Must be within store hours (${describeWindows(storeDay.windows)}).`;
  const clash = others.find((o) => {
    const b = interval(o);
    return start < b.end && b.start < end;
  });
  if (clash) return `Overlaps ${format12h(clash.openTime)} – ${format12h(clash.closeTime)}.`;
  return null;
}

/** First problem per day, keyed by day (only open days are checked). */
export function hoursIssues(days: HoursDay[], store: HoursDay[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const d of days) {
    if (!d.isOpen) continue;
    const storeDay = store.find((s) => s.day === d.day);
    if (!d.windows.length) {
      out[d.day] = 'Add a delivery time, or switch the day off.';
      continue;
    }
    for (let i = 0; i < d.windows.length; i++) {
      const issue = windowIssue(d.windows[i], d.windows.filter((_, j) => j !== i), storeDay);
      if (issue) {
        out[d.day] = `${format12h(d.windows[i].openTime)} – ${format12h(d.windows[i].closeTime)}: ${issue}`;
        break;
      }
    }
  }
  return out;
}

/** A sensible new window for a day: straight after the last one, else the start of store hours. */
export function suggestWindow(day: HoursDay, storeDay: HoursDay | undefined): TimeWindow {
  const pad = (m: number) => `${String(Math.floor((m % DAY) / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  const ranges = storeRanges(storeDay);
  const storeEnd = ranges.length ? ranges[ranges.length - 1].end : 22 * 60;
  const last = day.windows[day.windows.length - 1];
  const start = last ? interval(last).end + 30 : ranges.length ? ranges[0].start : 11 * 60;
  const end = Math.min(start + 120, storeEnd);
  return end > start ? { openTime: pad(start), closeTime: pad(end) } : { openTime: pad(start), closeTime: pad(start + 60) };
}

/** Settings row summary: "Same as store hours" or "Own hours · 2 times on some days". */
export function deliveryHoursSummary(custom: boolean, days: HoursDay[]): string {
  if (!custom) return 'Same as store hours';
  const open = days.filter((d) => d.isOpen);
  if (!open.length) return 'Own hours · no delivery days';
  const most = Math.max(...open.map((d) => d.windows.length));
  return `Own hours · ${open.length} day${open.length === 1 ? '' : 's'}${most > 1 ? `, up to ${most} times a day` : ''}`;
}
