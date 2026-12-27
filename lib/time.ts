/* Seconds are FLOORED, never rounded, so the label and the `?t=` of a link
   built from the same number name the same second. */

const two = (n: number) => (n < 10 ? "0" : "") + n;

export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return h ? `${h}:${two(m)}:${two(x)}` : `${m}:${two(x)}`;
}

/* A part after the first must be below 60, so `1:75` is a typo rather than
   2:15; anything unreadable is null and the field keeps its old value. */
export function parseClock(text: string): number | null {
  const t = text.trim();
  if (!/^\d+(:\d{1,2}){0,2}$/.test(t)) return null;
  const parts = t.split(":").map(Number);
  if (parts.slice(1).some((p) => p >= 60)) return null;
  return parts.reduce((acc, p) => acc * 60 + p, 0);
}

export const span = (start: number, end: number) => `${clock(start)}–${clock(end)}`;

export const length = (seconds: number) => {
  const s = Math.max(0, Math.round(seconds));
  return s < 60 ? `${s} s` : clock(s);
};


/* By hand rather than through Intl: the server and the browser must print
   the same string or React throws the tree away, and a date parsed as UTC
   midnight prints as the day before west of London. */
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function day(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
  if (!m) return "";
  const month = MONTHS[Number(m[2]) - 1];
  return month ? `${Number(m[3])} ${month} ${m[1]}` : "";
}
