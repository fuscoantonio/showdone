import { clamp } from "./layout.ts";

export const PLAY_RATES = [0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];

/* 4x at most: the fastest a browser still plays sound */
export const SKIM_RATES_OWN = [1, 1.5, 2, 3, 4];

/* A frame can carry the position past a moment's first second: when the last
   position was outside every moment and this one went past a moment's start,
   `back` is that start. A move of more than BACK_REACH seconds is a seek by
   the reader, not a frame, and is left where it landed. */
export type Span = { start: number; end: number };
export const BACK_REACH = 10;

export function skimAt(spans: Span[], prev: number | null, t: number): { inside: boolean; back: number | null } {
  const within = (x: number) => spans.some((s) => x >= s.start && x < s.end);
  if (prev !== null && t > prev && t - prev <= BACK_REACH && !within(prev)) {
    const crossed = spans.filter((s) => s.start > prev && s.start <= t).map((s) => s.start);
    if (crossed.length) return { inside: true, back: Math.min(...crossed) };
  }
  return { inside: within(t), back: null };
}

export function stepRate(rate: number, dir: 1 | -1, rates = PLAY_RATES): number {
  if (dir === 1) return rates.find((r) => r > rate) ?? rates[rates.length - 1];
  return [...rates].reverse().find((r) => r < rate) ?? rates[0];
}

export function storedFrom(raw: string | null, rates: number[], fallback: number): number {
  const v = Number(raw);
  return raw !== null && rates.includes(v) ? v : fallback;
}

export type Action =
  | { kind: "toggle" } | { kind: "seek"; by: number } | { kind: "rate"; dir: 1 | -1 }
  | { kind: "fullscreen" } | { kind: "mute" };

export type Target = { tag: string; type?: string; editable?: boolean; role?: string | null };

const TEXT_INPUTS = new Set(["", "text", "search", "email", "url", "tel", "password", "number"]);
export function typing(t: Target): boolean {
  const tag = t.tag.toLowerCase();
  if (t.editable) return true;
  if (tag === "textarea" || tag === "select") return true;
  return tag === "input" && TEXT_INPUTS.has((t.type ?? "").toLowerCase());
}

/* null lets the key do what it does anyway: Space presses a button or link,
   the arrows move a slider, separator or range input. */
export function keyAction(key: string, mods: { ctrl?: boolean; meta?: boolean; alt?: boolean }, target: Target): Action | null {
  if (mods.ctrl || mods.meta || mods.alt || typing(target)) return null;
  const tag = target.tag.toLowerCase();
  const presses = tag === "button" || tag === "a" || target.role === "button";
  const slides = target.role === "slider" || target.role === "separator" || (tag === "input" && target.type === "range");
  switch (key) {
    case " ": return presses ? null : { kind: "toggle" };
    case "k": case "K": return { kind: "toggle" };
    case "j": case "J": return { kind: "seek", by: -10 };
    case "l": case "L": return { kind: "seek", by: 10 };
    case "ArrowLeft": return slides ? null : { kind: "seek", by: -5 };
    case "ArrowRight": return slides ? null : { kind: "seek", by: 5 };
    case "<": return { kind: "rate", dir: -1 };
    case ">": return { kind: "rate", dir: 1 };
    case "f": case "F": return { kind: "fullscreen" };
    case "m": case "M": return { kind: "mute" };
    default: return null;
  }
}

export function timeAt(x: number, left: number, width: number, duration: number): number {
  if (!(width > 0) || !(duration > 0)) return 0;
  return clamp((x - left) / width, 0, 1) * duration;
}

export function barKey(key: string, t: number, duration: number): number | null {
  const by: Record<string, number> = { ArrowLeft: -5, ArrowDown: -5, ArrowRight: 5, ArrowUp: 5, PageDown: -60, PageUp: 60 };
  if (key === "Home") return 0;
  if (key === "End") return duration;
  return key in by ? clamp(t + by[key], 0, duration) : null;
}

export const along = (t: number, duration: number) =>
  `${duration > 0 ? ((clamp(t, 0, duration) / duration) * 100).toFixed(3) : "0"}%`;

/* The link is signed and expires; an expired link answers 403, which the
   element reports as a network (2) or source (4) error, and a fresh link
   mends it once. An abort (1) is nothing; a decode error (3) is a broken file
   a new link does not mend. */
export type Retry = "refresh" | "fail" | "ignore";

export function onMediaError(code: number, retried: boolean): Retry {
  if (code === 1) return "ignore";
  if (code === 2 || code === 4) return retried ? "fail" : "refresh";
  return "fail";
}

/* Media seconds per wall second over the last ACTUAL_MS, null until half a
   second has been seen. Four seconds, because a starved player moves in
   bursts: a shorter view catches a burst and reports the speed asked for. */
export const ACTUAL_MS = 4000;
export type Sample = { wall: number; media: number };
export function actualRate(samples: Sample[]): number | null {
  if (samples.length < 2) return null;
  const a = samples[0], b = samples[samples.length - 1];
  const dt = (b.wall - a.wall) / 1000;
  return dt >= 0.5 ? (b.media - a.media) / dt : null;
}
export const lagging = (actual: number | null, asked: number) => actual !== null && actual < asked * 0.75;
