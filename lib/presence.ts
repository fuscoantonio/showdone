export type Heard = { name: string; seconds: number; spans: [number, number][] };

/* Past four voices a fifth grey is not one an eye can tell apart, and a trait
   colour would be read as a moment, so everyone else shares one darker tone. */
export const VOICE_GREYS = ["#C9CDD3", "#8E949D", "#5C626B", "#3F444B"];
export const OTHERS = "#2A2D33";
export const KEEP = VOICE_GREYS.length;

export type Voice = { name: string; color: string; ink: string };

const inkOn = (color: string) => (color === VOICE_GREYS[0] || color === VOICE_GREYS[1] ? "#111214" : "#EDEEF0");

export function voices(heard: Heard[]): Voice[] {
  return heard
    .filter((h) => h.seconds > 0)
    .slice()
    .sort((a, b) => b.seconds - a.seconds || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .slice(0, KEEP)
    .map((h, i) => ({ name: h.name, color: VOICE_GREYS[i], ink: inkOn(VOICE_GREYS[i]) }));
}

export function voiceOf(top: Voice[], name: string | null): Voice {
  return top.find((v) => v.name === name) ?? { name: name ?? "", color: OTHERS, ink: "#C9CDD3" };
}

export type Stretch = { start: number; end: number; color: string };

/* Two voices can overlap where diarization hands over: the later one starts
   where the earlier ends, so the strip never draws two colours in one place.
   Same-colour neighbours less than JOIN seconds apart merge, which keeps a
   two-hour video at a few hundred elements. */
export const JOIN = 1;

export function strip(heard: Heard[], extent: number): Stretch[] {
  const top = voices(heard);
  const all: Stretch[] = [];
  for (const h of heard) {
    const color = voiceOf(top, h.name).color;
    for (const [a, b] of h.spans) {
      const start = Math.max(0, a), end = Math.min(extent, b);
      if (end > start) all.push({ start, end, color });
    }
  }
  all.sort((x, y) => x.start - y.start || x.end - y.end);
  const out: Stretch[] = [];
  for (const s of all) {
    const last = out[out.length - 1];
    const start = last ? Math.max(s.start, last.end) : s.start;
    if (s.end <= start) continue;
    if (last && last.color === s.color && start - last.end < JOIN) last.end = s.end;
    else out.push({ start, end: s.end, color: s.color });
  }
  return out;
}

/* The smallest round step giving at most five steps, then the end itself. An
   interior tick closer to the end than half a step is dropped: the labels
   would overprint. */
const STEPS = [30, 60, 120, 300, 600, 900, 1200, 1800, 3600, 7200, 14400];

export type Tick = { at: number; align: "start" | "middle" | "end" };

export function ticks(total: number): Tick[] {
  if (!(total > 0)) return [{ at: 0, align: "start" }];
  const step = STEPS.find((s) => total / s <= 5) ?? Math.ceil(total / 5);
  const out: Tick[] = [];
  for (let t = 0; t < total; t += step) out.push({ at: t, align: t === 0 ? "start" : "middle" });
  if (out.length > 1 && total - out[out.length - 1].at < step / 2) out.pop();
  out.push({ at: total, align: "end" });
  return out;
}
