export type Signal = "said" | "sound" | "picture";

export type Moment = {
  /* `${ref}#${trait}`: one place can show two traits, so the ref alone collides */
  key: string;
  ref: string;
  trait: string;
  start: number;
  end: number;
  /* 1..5 */
  heat: number;
  why: string;
  quote: string;
  who: string | null;
  signals: Signal[];
  /* like lines the team stopped on before */
  learned: boolean;
  version: number | null;
  /* a document's finding: start and end are its quote's characters,
     inside the passage from passage_start; page is a PDF's; cite says where, as a reader finds it */
  page?: number | null;
  passage_start?: number | null;
  cite?: string;
};

export type MomentStatus = "ready" | "not_asked";

export type MomentTraits = {
  external_id: string;
  status: MomentStatus;
  moments: Moment[];
  /* the traits this media was analysed for; null from a service that does not say */
  traits: string[] | null;
};

/* The archive serves every moment it found, for every trait it was ever asked
  : the app shows those of the traits it has now. A trait
   deleted here keeps its moments there, and shows them again if made again. */
export function knownMoments(answer: MomentTraits | null, traits: { slug: string }[]): MomentTraits | null {
  if (!answer) return null;
  const known = new Set(traits.map((t) => t.slug));
  return { ...answer, moments: answer.moments.filter((m) => known.has(m.trait)),
           traits: answer.traits ? answer.traits.filter((s) => known.has(s)) : null };
}

/* What a review draws lanes and filters for: the traits the media was
   analysed for, or, from a service that does not say, those it has moments of. */
export function analysedTraits(answer: MomentTraits | null): Set<string> {
  if (!answer) return new Set();
  return new Set(answer.traits ?? answer.moments.map((m) => m.trait));
}

export type Order = "heat" | "time";

/* the key is the last tie-break, so the list never reshuffles between renders */
export function sortMoments(list: Moment[], order: Order): Moment[] {
  const byRef = (a: Moment, b: Moment) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
  return list.slice().sort(order === "heat"
    ? (a, b) => b.heat - a.heat || a.start - b.start || byRef(a, b)
    : (a, b) => a.start - b.start || b.heat - a.heat || byRef(a, b));
}

export function visibleMoments(list: Moment[], trait: string, hidden: ReadonlySet<string>): Moment[] {
  return list.filter((m) => !hidden.has(m.key) && (trait === "all" || m.trait === trait));
}

/* always in time order, whatever the panel's sort: "next" on a video means later */
export function neighbour(list: Moment[], key: string | null, step: 1 | -1): Moment | null {
  const inTime = sortMoments(list, "time");
  const at = inTime.findIndex((m) => m.key === key);
  if (at === -1) return step === 1 ? inTime[0] ?? null : null;
  return inTime[at + step] ?? null;
}

/* the earliest when two overlap */
export function momentAt(list: Moment[], t: number): Moment | null {
  return sortMoments(list, "time").find((m) => t >= m.start && t < m.end) ?? null;
}

/* The selection stays while the position is still inside it, so two moments
   over one stretch do not trade places on every tick, and between moments it
   stays on the last one. null means no change. */
export function follow(list: Moment[], t: number, selected: string | null): string | null {
  const now = list.find((m) => m.key === selected);
  if (now && t >= now.start && t < now.end) return null;
  return momentAt(list, t)?.key ?? null;
}

/* Each moment is a bump centred on its middle, as tall as its heat and about
   SPREAD bins wide; a bin sums the bumps over it, capped at 1. No noise under
   the bumps, unlike the design's sample: an empty stretch draws at the floor. */
export const SPREAD = 4 / 3;

export function heatBins(moments: Moment[], total: number, bins: number): number[] {
  const width = total > 0 ? total / bins : 1;
  const sigma = width * SPREAD;
  const out: number[] = [];
  for (let b = 0; b < bins; b += 1) {
    const centre = b * width + width / 2;
    let v = 0;
    for (const m of moments) {
      const d = (centre - (m.start + m.end) / 2) / sigma;
      v += (m.heat / 5) * Math.exp(-d * d);
    }
    out.push(Math.min(1, v));
  }
  return out;
}

/* a moment missing a number it is placed by is dropped, never drawn at 0:00 */
export function parseMomentTraits(raw: unknown): MomentTraits | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const status: MomentStatus = r.status === "ready" ? "ready" : "not_asked";
  const list = Array.isArray(r.moments) ? r.moments : [];
  const moments: Moment[] = [];
  const seen = new Set<string>();
  for (const x of list) {
    if (!x || typeof x !== "object") continue;
    const m = x as Record<string, unknown>;
    const start = Number(m.start), end = Number(m.end), heat = Number(m.heat);
    if (typeof m.ref !== "string" || typeof m.trait !== "string") continue;
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
    const key = `${m.ref}#${m.trait}`;
    if (seen.has(key)) continue;
    seen.add(key);
    moments.push({
      key, ref: m.ref, trait: m.trait, start, end,
      heat: Number.isFinite(heat) ? Math.min(5, Math.max(1, Math.round(heat))) : 1,
      why: typeof m.why === "string" ? m.why : "",
      quote: typeof m.quote === "string" ? m.quote : "",
      who: typeof m.who === "string" ? m.who : null,
      signals: Array.isArray(m.signals)
        ? m.signals.filter((s): s is Signal => s === "said" || s === "sound" || s === "picture")
        : [],
      learned: m.learned === true,
      version: typeof m.version === "number" && Number.isFinite(m.version) ? m.version : null,
      page: typeof m.page === "number" && Number.isInteger(m.page) && m.page >= 1 ? m.page : null,
      passage_start: typeof m.passage_start === "number" && Number.isFinite(m.passage_start) ? m.passage_start : null,
      cite: typeof m.cite === "string" ? m.cite : "",
    });
  }
  const traits = Array.isArray(r.traits) ? r.traits.filter((t): t is string => typeof t === "string") : null;
  return { external_id: typeof r.external_id === "string" ? r.external_id : "", status, moments, traits };
}

export const SIGNAL_LABEL: Record<Signal, string> = { said: "Said", sound: "Sound", picture: "On screen" };
