/* The API's find is a literal substring search, so the page marks the same:
   the words as typed, ignoring case, nothing a regular expression would add. */

export type Piece = { text: string; hit: boolean };

export function marks(text: string, q: string): Piece[] {
  const needle = q.trim().toLowerCase();
  if (!needle) return [{ text, hit: false }];
  const hay = text.toLowerCase();
  const out: Piece[] = [];
  let from = 0;
  for (let at = hay.indexOf(needle); at !== -1; at = hay.indexOf(needle, at + needle.length)) {
    if (at > from) out.push({ text: text.slice(from, at), hit: false });
    out.push({ text: text.slice(at, at + needle.length), hit: true });
    from = at + needle.length;
  }
  if (from < text.length) out.push({ text: text.slice(from), hit: false });
  return out;
}

const YOUTUBE = /(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/))([\w-]{6,})/;

export function youtubeId(href: string | null | undefined): string | null {
  return href ? YOUTUBE.exec(href)?.[1] ?? null : null;
}

/* Not in the client component that uses them: the page renders the first
   window on the server, and a constant exported from a "use client" module
   reaches a server component as a client reference, not a number. */
export const LEAD = 60;
export const WINDOW = 300;

/* a line both stretches carry is kept once */
type Said = { t: number; text: string };
export function joinWin<L extends Said>(a: { start: number; window: number; lines: L[] },
                                        b: { start: number; window: number; lines: L[] }): { start: number; window: number; lines: L[] } {
  const start = Math.min(a.start, b.start);
  const end = Math.max(a.start + a.window, b.start + b.window);
  const seen = new Set<string>();
  const lines = [...a.lines, ...b.lines]
    .sort((x, y) => x.t - y.t)
    .filter((l) => { const k = `${l.t}|${l.text}`; if (seen.has(k)) return false; seen.add(k); return true; });
  return { start, window: end - start, lines };
}
