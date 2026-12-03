/** "HH:MM" (24-hour) helpers shared by the opening-hours screen and its time sheet. */

export const toMinutes = (t: string) => {
  const [h, m] = String(t || '0:0').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};

/** "21:30" → "9:30 PM" */
export const format12h = (t?: string) => {
  if (!t) return '—';
  const [hRaw, m] = t.split(':');
  const h = parseInt(hRaw, 10);
  if (isNaN(h)) return t;
  return `${h % 12 || 12}:${m} ${h >= 12 ? 'PM' : 'AM'}`;
};

/** A Date (today, local time) at "HH:MM", for the native picker. */
export const timeToDate = (t: string, base = new Date()) => {
  const d = new Date(base);
  const mins = toMinutes(t);
  d.setHours(Math.floor(mins / 60), mins % 60, 0, 0);
  return d;
};

/** Date → "HH:MM" */
export const dateToTime = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

/** Reads typed times: "9", "930", "9:30", "21.30", "9:30pm" → "HH:MM", or null. */
export const parseTypedTime = (text: string): string | null => {
  const m = String(text || '')
    .trim()
    .toLowerCase()
    .match(/^(\d{1,2})(?:[:.]?(\d{2}))?\s*(am|pm)?$/);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] || 0);
  if (m[3]) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (m[3] === 'pm' ? 12 : 0);
  }
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
};

/**
 * How long the day's hours run: "Open 13 h", "Open 8 h 30 min", "Open 24 hours",
 * with overnight hours (close ≤ open) counted into the next morning.
 * Returns { label, overnight, invalid }.
 */
export const describeHours = (open: string, close: string) => {
  const o = toMinutes(open);
  const c = toMinutes(close);
  if (o === c) return { label: 'Opening and closing times can’t be the same.', overnight: false, invalid: true };
  const overnight = c < o;
  const span = overnight ? c + 1440 - o : c - o;
  if (span >= 1439) return { label: 'Open all day', overnight, invalid: false };
  const h = Math.floor(span / 60);
  const m = span % 60;
  const dur = `${h ? `${h} h` : ''}${h && m ? ' ' : ''}${m ? `${m} min` : ''}`;
  return { label: overnight ? `Open ${dur}, closes after midnight` : `Open ${dur}`, overnight, invalid: false };
};
