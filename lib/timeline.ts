import { clamp } from "./layout.ts";

/* seconds */
export type View = { from: number; to: number };

export const MIN_SPAN = 20;
export const ZOOM_STEP = 2;
export const WHEEL_STEP = 1.25;

export const full = (total: number): View => ({ from: 0, to: Math.max(total, MIN_SPAN) });
export const span = (v: View) => v.to - v.from;
export const zoomed = (v: View, total: number) => span(v) < Math.max(total, MIN_SPAN) - 0.5;

export function fit(from: number, to: number, total: number): View {
  const end = Math.max(total, MIN_SPAN);
  const s = clamp(to - from, MIN_SPAN, end);
  const f = clamp(from, 0, end - s);
  return { from: f, to: f + s };
}

/* `factor` above 1 zooms in; the second `at` stays where it is on screen */
export function zoomAt(v: View, total: number, factor: number, at: number): View {
  const s = span(v), next = clamp(s / factor, MIN_SPAN, Math.max(total, MIN_SPAN));
  const share = s > 0 ? (at - v.from) / s : 0.5;
  return fit(at - share * next, at - share * next + next, total);
}

export const panBy = (v: View, total: number, dt: number): View => fit(v.from + dt, v.to + dt, total);

export const toX = (t: number, v: View, width: number) => ((t - v.from) / (span(v) || 1)) * width;
export const toT = (x: number, v: View, width: number) => v.from + (clamp(x, 0, width) / (width || 1)) * span(v);
export const share = (t: number, v: View) => `${(((t - v.from) / (span(v) || 1)) * 100).toFixed(3)}%`;

/* the smallest round step that leaves at least MIN_GAP pixels between labels */
export const STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600];
export const MIN_GAP = 72;

export function tickStep(v: View, width: number): number {
  const perSecond = width / (span(v) || 1);
  return STEPS.find((s) => s * perSecond >= MIN_GAP) ?? STEPS[STEPS.length - 1];
}

export function tickList(v: View, step: number): number[] {
  const out: number[] = [];
  for (let t = Math.ceil(v.from / step) * step; t <= v.to + 1e-6; t += step) out.push(t);
  return out;
}

/* Once the playhead leaves the view, the view turns the page so the playhead
   sits a tenth of the way in; while it is in view, nothing moves. */
export function pageTo(v: View, total: number, t: number): View {
  if (t >= v.from && t <= v.to) return v;
  const s = span(v);
  return fit(t - s * 0.1, t - s * 0.1 + s, total);
}

/* past SEEK_ROWS traits every trait shares one row, or the bar would grow a
   band as tall as itself */
export const SEEK_ROWS = 4;
export function seekRows(traits: string[]): Map<string, number> {
  const one = traits.length > SEEK_ROWS;
  return new Map(traits.map((t, i) => [t, one ? 0 : i]));
}

/* all of them, so two traits over one stretch are both named */
export function under<M extends { t: number; end: number }>(list: M[], at: number): M[] {
  return list.filter((m) => at >= m.t && at < m.end);
}
