/* The sound of a media drawn as bars: the service keeps
   one byte of loudness per 1/perS s. Drawn as a window around the playhead,
   since a whole hour of talk squeezed into one strip is loud everywhere. */

/* how much sound the strip shows at once: enough to see turns and pauses */
export const WINDOW_S = 120;
/* the spans the strip zooms through, in seconds; Infinity is the whole media */
export const ZOOMS = [30, 60, WINDOW_S, 300, 600, 1800, Infinity];

/* the next span in, or out, from `span` */
export function zoomed(span: number, dir: "in" | "out"): number {
  const i = ZOOMS.indexOf(span);
  const at = i < 0 ? ZOOMS.indexOf(WINDOW_S) : i;
  return ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, at + (dir === "in" ? -1 : 1)))];
}

/* the stretch of `span` seconds the strip shows: centred on `t`, held inside the media */
export function windowOf(t: number, total: number, span = WINDOW_S): { from: number; to: number } {
  if (!(total > 0)) return { from: 0, to: span };
  if (!(span < total)) return { from: 0, to: total };
  const from = Math.min(Math.max(0, t - span / 2), total - span);
  return { from, to: from + span };
}

/* this media's own quiet and loud: the 10th and 98th percentile of its peaks, so a
   steady recording still shows its rises and falls instead of a flat wall */
export function levels(peaks: Uint8Array): { low: number; high: number } {
  if (!peaks.length) return { low: 0, high: 255 };
  const sorted = Array.from(peaks).sort((a, b) => a - b);
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
  const low = at(0.1), high = at(0.98);
  return high > low ? { low, high } : { low: 0, high: Math.max(1, high) };
}

/* `count` bars, each 0..1, over seconds `from`..`to`: the typical loudness of each
   bar's share, scaled between the media's own quiet and loud */
export function windowBars(peaks: Uint8Array, perS: number, from: number, to: number, count: number,
                           level = levels(peaks)): number[] {
  const n = Math.max(0, Math.floor(count));
  const out: number[] = [];
  const span = Math.max(0, to - from);
  for (let i = 0; i < n; i++) {
    const a = Math.floor((from + (i * span) / n) * perS);
    const b = Math.max(a + 1, Math.floor((from + ((i + 1) * span) / n) * perS));
    let sum = 0, k = 0;
    for (let j = Math.max(0, a); j < b && j < peaks.length; j++) { sum += peaks[j]; k++; }
    const mean = k ? sum / k : 0;
    out.push(Math.min(1, Math.max(0, (mean - level.low) / (level.high - level.low))));
  }
  return out;
}

/* the colour of whoever is talking at `t`, or `none` */
export function speakerAt(talk: { start: number; end: number; color: string }[], t: number, none: string): string {
  return talk.find((s) => t >= s.start && t < s.end)?.color ?? none;
}
