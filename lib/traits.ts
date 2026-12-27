import { colourFor, slugFor } from "./adding.ts";

export type Trait = {
  slug: string;
  name: string;
  short: string;
  color: string;
  definition: string;
};

/* what a processing request carries for each trait: the words judged by, nothing about display */
export const asked = (t: Trait) => ({ slug: t.slug, name: t.name, definition: t.definition });

export function parseTraits(raw: unknown): Trait[] {
  const list = raw && typeof raw === "object" ? (raw as { traits?: unknown }).traits : null;
  const out: Trait[] = [];
  for (const x of Array.isArray(list) ? list : []) {
    if (!x || typeof x !== "object") continue;
    const t = x as Record<string, unknown>;
    if (typeof t.slug !== "string" || typeof t.name !== "string" || typeof t.color !== "string") continue;
    out.push({
      slug: t.slug, name: t.name,
      short: typeof t.short === "string" && t.short ? t.short : t.name,
      color: t.color,
      definition: typeof t.definition === "string" ? t.definition : "",
    });
  }
  return out;
}

/* a slug this list lacks (renamed, or added after the page loaded) still draws, in grey */
export function traitFor(traits: Trait[], slug: string): Trait {
  return traits.find((l) => l.slug === slug)
    ?? { slug, name: slug, short: slug, color: "#A9AEB6", definition: "" };
}

export function tint(color: string, alpha = 0.14): string {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color);
  if (!m) return `rgba(237,238,240,${alpha})`;
  const [r, g, b] = [m[1], m[2], m[3]].map((h) => parseInt(h, 16));
  return `rgba(${r},${g},${b},${alpha})`;
}

/* One change to the workspace's traits, applied on the server to the
   list as it is then, so a teammate's change made meanwhile is kept. */
export type TraitOp =
  | { op: "add"; name: string; short?: string; color?: string; definition: string }
  | { op: "edit"; slug: string; name: string; short?: string; color?: string; definition: string }
  | { op: "delete"; slug: string };

export const TRAIT_LIMIT = { name: 60, short: 30, definition: 600 };
const COLOR = /^#[0-9A-Fa-f]{6}$/;

/* what the judge reads: a change here is a new version of the trait, which a re-read buys again */
export const judged = (a: Pick<Trait, "name" | "definition">, b: Pick<Trait, "name" | "definition">) =>
  a.name.trim() !== b.name.trim() || a.definition.trim() !== b.definition.trim();

function words(o: { name?: unknown; short?: unknown; definition?: unknown }) {
  const name = String(o.name ?? "").trim().slice(0, TRAIT_LIMIT.name);
  const definition = String(o.definition ?? "").trim().slice(0, TRAIT_LIMIT.definition);
  if (!name || !definition) throw new RangeError("A trait needs a name and a description.");
  const short = String(o.short ?? "").trim().slice(0, TRAIT_LIMIT.short) || name;
  return { name, short, definition };
}

export function applyTraitOp(list: Trait[], o: TraitOp): Trait[] {
  const colour = (c: unknown, fallback: string) => {
    if (c === undefined || c === null || c === "") return fallback;
    if (typeof c !== "string" || !COLOR.test(c)) throw new RangeError("A colour is #RRGGBB.");
    return c.toUpperCase();
  };
  const at = "slug" in o ? list.findIndex((t) => t.slug === o.slug) : -1;
  switch (o.op) {
    case "add": {
      const w = words(o);
      if (list.some((t) => t.name.trim().toLowerCase() === w.name.toLowerCase())) throw new RangeError(`There is already a trait called ${w.name}.`);
      return [...list, { slug: slugFor(w.name, list.map((t) => t.slug)), ...w,
        color: colour(o.color, colourFor(list.map((t) => t.color))) }];
    }
    case "edit": {
      if (at < 0) throw new RangeError("That trait is gone: someone may have deleted it.");
      const w = words(o);
      if (list.some((t, i) => i !== at && t.name.trim().toLowerCase() === w.name.toLowerCase())) throw new RangeError(`There is already a trait called ${w.name}.`);
      /* the slug stays: it is what the stored moments name */
      return list.map((t, i) => (i === at ? { ...t, ...w, color: colour(o.color, t.color) } : t));
    }
    case "delete":
      return at < 0 ? list : list.filter((_, i) => i !== at);
    default:
      throw new TypeError("Not a change to the traits.");
  }
}

/* Traits have no order of their own: a list shows them by name, and a
   timeline's lanes follow the order this browser dragged them into, the rest
   by name after it. Never written back: it is how one person likes to look. */
export const byName = (list: Trait[]) => [...list].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));

export function laneOrder(list: Trait[], dragged: string[] | null): Trait[] {
  const named = byName(list);
  const placed = (dragged ?? []).map((s) => named.find((t) => t.slug === s)).filter((t): t is Trait => !!t);
  return [...placed, ...named.filter((t) => !placed.includes(t))];
}

/* `moved` taken out and put where `onto` was */
export function moveLane(order: string[], moved: string, onto: string): string[] {
  const from = order.indexOf(moved), to = order.indexOf(onto);
  if (from < 0 || to < 0 || from === to) return order;
  const next = order.filter((s) => s !== moved);
  next.splice(to, 0, moved);
  return next;
}
