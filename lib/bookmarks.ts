/* Bookmarks and dockets. A bookmark is a range on one content and where
   it came from; a docket is a named list for a show that points at bookmarks.
   `apply` is the client's copy of what the server does with an operation, so
   a change shows at once; the server's answer then replaces it. Imports name
   the `.ts` file: node runs this module directly in the tests. */
import { clock } from "./time.ts";

/* `finding` and `passage` are a document's: their start and end are characters */
export type Kind = "moment" | "line" | "custom" | "finding" | "passage";
/* where a document's bookmark is, as a reader finds it: its page, or a passage's number */
export type Place = { cite: string; page: number | null };
export type Trait = { short: string; color: string };

export type Bookmark = {
  /* what it points at: `<external_id>@<t>#<trait>` for a moment, `<external_id>@<t>`
     for a transcript line, `custom:<random>` for a range drawn by hand */
  key: string;
  external_id: string;
  title: string;
  start: number;
  end: number;
  kind: Kind;
  trait: Trait | null;
  quote: string;
  who: string | null;
  note: string;
  /* the source's own link; null means the YouTube short link is built from the id */
  href: string | null;
  /* a document's bookmark: where it is. Absent for anything timed */
  place?: Place | null;
};

/* a document's bookmark is placed in characters, not seconds */
export const isText = (b: Pick<Bookmark, "kind">) => b.kind === "finding" || b.kind === "passage";

/* a bookmark's use in one show: its own note and, if trimmed for the show, its own bounds */
export type Entry = { key: string; note: string; start: number | null; end: number | null };
export type Docket = { key: string; title: string; entries: Entry[] };
export type State = { bookmarks: Bookmark[]; dockets: Docket[]; aside: Record<string, string[]> };

export const EMPTY: State = { bookmarks: [], dockets: [], aside: {} };

/* The part of a workspace one page shows, never the whole of it: one
   recording's bookmarks, one docket, or a page of the newest bookmarks.
   `dockets` holds only the dockets those bookmarks are in, and in a docket
   only the entries for those bookmarks, unless the slice is that docket. */
/* a search may narrow to some trait labels ("" is a bookmark with none: a
   transcript line or a range) and to those in no docket yet */
export type Search = { q: string; limit: number; traits?: string[]; loose?: boolean };
export type Scope = { recording: string } | { docket: string } | Search;
export type Facets = { traits: { short: string; color: string | null; n: number }[]; loose: number };
export type Slice = State & {
  /* bookmarks in the workspace, for the count on the Bookmarks tab */
  total: number;
  /* for a search: how many bookmarks match, from how many recordings */
  matched?: number;
  recordings?: number;
  /* for a search: how many match each filter, with the search applied but not the filters */
  facets?: Facets;
};
export type DocketSummary = {
  key: string; title: string; clips: number; seconds: number;
  /* how many media its clips come from, when it last changed, and its first clip, for a cover */
  media?: number; updated?: string;
  first?: { external_id: string; start: number; href: string | null; kind?: string; page?: number | null } | null;
};
export type DocketSort = "recent" | "name" | "created";
export const DOCKET_SORTS: DocketSort[] = ["recent", "name", "created"];

export const PAGE = 50;

/* the query string a slice is read with: the page's address for it, and its key in the browser */
export function scopeQuery(s: Scope): string {
  if ("recording" in s) return `recording=${encodeURIComponent(s.recording)}`;
  if ("docket" in s) return `docket=${encodeURIComponent(s.docket)}`;
  const t = (s.traits ?? []).map((x) => `&t=${encodeURIComponent(x)}`).join("");
  return `q=${encodeURIComponent(s.q)}&limit=${s.limit}${t}${s.loose ? "&loose=1" : ""}`;
}

export function parseScope(p: URLSearchParams): Scope | null {
  const recording = p.get("recording"), docket = p.get("docket");
  if (recording) return { recording };
  if (docket) return { docket };
  if (p.has("q") || p.has("limit")) {
    const s: Search = { q: (p.get("q") ?? "").slice(0, 200), limit: pageSize(p.get("limit")) };
    const traits = p.getAll("t").slice(0, 50).map((x) => x.slice(0, 100));
    if (traits.length) s.traits = traits;
    if (p.get("loose") === "1") s.loose = true;
    return s;
  }
  return null;
}

export const pageSize = (raw: string | null) => Math.min(500, Math.max(1, Math.floor(Number(raw)) || PAGE));

export type Op =
  | { op: "save"; bookmark: Bookmark }
  | { op: "unsave"; key: string }
  | { op: "note"; key: string; note: string }
  | { op: "span"; key: string; start: number; end: number }
  | { op: "docket.create"; key: string; title: string }
  | { op: "docket.rename"; key: string; title: string }
  | { op: "docket.delete"; key: string }
  /* `title` is the docket's, for the browser's own copy when its slice did not hold that docket yet */
  | { op: "docket.add"; docket: string; bookmark: Bookmark; title?: string }
  | { op: "docket.remove"; docket: string; key: string }
  | { op: "docket.order"; docket: string; keys: string[] }
  | { op: "entry.note"; docket: string; key: string; note: string }
  | { op: "entry.span"; docket: string; key: string; start: number | null; end: number | null }
  | { op: "aside"; external_id: string; ref: string }
  | { op: "unaside"; external_id: string };

export const LIMIT = { title: 300, note: 2000, quote: 2000, entries: 500 };

export const saved = (s: State, key: string) => s.bookmarks.some((b) => b.key === key);
export const docketsOf = (s: State, key: string) => s.dockets.filter((d) => d.entries.some((e) => e.key === key));
export const inDocket = (d: Docket | undefined, key: string) => !!d && d.entries.some((e) => e.key === key);

/* A bookmark from a client or from storage, kept only if it reads back as one. */
export function parseBookmark(raw: unknown): Bookmark | null {
  if (!raw || typeof raw !== "object") return null;
  const b = raw as Record<string, unknown>;
  const start = Number(b.start), end = Number(b.end);
  if (typeof b.key !== "string" || !b.key || b.key.length > 300 || typeof b.external_id !== "string" || !b.external_id) return null;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) return null;
  const t = b.trait && typeof b.trait === "object" ? (b.trait as Record<string, unknown>) : null;
  const kind: Kind = b.kind === "moment" || b.kind === "line" || b.kind === "custom" || b.kind === "finding" || b.kind === "passage" ? b.kind
    : t ? "moment" : b.key.startsWith("custom:") ? "custom" : "line";
  const p = b.place && typeof b.place === "object" ? (b.place as Record<string, unknown>) : null;
  const place: Place | null = p && typeof p.cite === "string"
    ? { cite: p.cite.slice(0, 40), page: typeof p.page === "number" && Number.isInteger(p.page) && p.page >= 1 ? p.page : null } : null;
  /* a document's bookmark is nothing without where it is */
  if ((kind === "finding" || kind === "passage") && !place) return null;
  return {
    key: b.key, external_id: b.external_id, start, end, kind,
    title: (typeof b.title === "string" ? b.title : b.external_id).slice(0, LIMIT.title),
    trait: t && typeof t.short === "string" && typeof t.color === "string" ? { short: t.short, color: t.color } : null,
    quote: (typeof b.quote === "string" ? b.quote : "").slice(0, LIMIT.quote),
    who: typeof b.who === "string" ? b.who : null,
    note: (typeof b.note === "string" ? b.note : "").slice(0, LIMIT.note),
    href: typeof b.href === "string" ? b.href : null,
    ...(place ? { place } : {}),
  };
}

const bounds = (start: unknown, end: unknown) =>
  Number.isFinite(Number(start)) && Number.isFinite(Number(end)) && Number(start) >= 0 && Number(end) > Number(start);

/* a slice's workspace count moves with the bookmarks it saves and removes */
function counted(s: State, by: number, next: State): State {
  const t = (s as Partial<Slice>).total;
  return typeof t === "number" ? { ...next, total: Math.max(0, t + by) } as State : next;
}

function withDocket(s: State, key: string, change: (d: Docket) => Docket): State {
  return { ...s, dockets: s.dockets.map((d) => (d.key === key ? change(d) : d)) };
}

/* What the server does too. An operation naming something already gone does
   nothing: a teammate may have removed it a moment ago. */
export function apply(s: State, o: Op): State {
  switch (o.op) {
    case "save": {
      const b = parseBookmark(o.bookmark);
      return !b || saved(s, b.key) ? s : counted(s, 1, { ...s, bookmarks: [...s.bookmarks, b] });
    }
    case "unsave":
      return { ...counted(s, saved(s, o.key) ? -1 : 0, s), bookmarks: s.bookmarks.filter((b) => b.key !== o.key),
               dockets: s.dockets.map((d) => ({ ...d, entries: d.entries.filter((e) => e.key !== o.key) })) };
    case "note":
      return { ...s, bookmarks: s.bookmarks.map((b) => (b.key === o.key ? { ...b, note: String(o.note).slice(0, LIMIT.note) } : b)) };
    case "span":
      if (!bounds(o.start, o.end)) return s;
      /* a document's bookmark is a passage, not a range to trim */
      return { ...s, bookmarks: s.bookmarks.map((b) => (b.key === o.key && !isText(b) ? { ...b, start: Number(o.start), end: Number(o.end) } : b)) };
    case "docket.create":
      return s.dockets.some((d) => d.key === o.key) ? s
        : { ...s, dockets: [...s.dockets, { key: o.key, title: String(o.title).slice(0, LIMIT.title), entries: [] }] };
    case "docket.rename":
      return withDocket(s, o.key, (d) => ({ ...d, title: String(o.title).slice(0, LIMIT.title) }));
    case "docket.delete":
      return { ...s, dockets: s.dockets.filter((d) => d.key !== o.key) };
    case "docket.add": {
      const b = parseBookmark(o.bookmark);
      if (!b) return s;
      const known = s.dockets.some((d) => d.key === o.docket) ? s
        : { ...s, dockets: [...s.dockets, { key: o.docket, title: String(o.title ?? "").slice(0, LIMIT.title), entries: [] }] };
      const next = saved(known, b.key) ? known : counted(known, 1, { ...known, bookmarks: [...known.bookmarks, b] });
      return withDocket(next, o.docket, (d) => inDocket(d, b.key) ? d
        : { ...d, entries: [...d.entries, { key: b.key, note: "", start: null, end: null }] });
    }
    case "docket.remove":
      return withDocket(s, o.docket, (d) => ({ ...d, entries: d.entries.filter((e) => e.key !== o.key) }));
    case "docket.order":
      /* the ones named take that order; any this client did not know of yet go after them */
      return withDocket(s, o.docket, (d) => {
        const named = o.keys.map((k) => d.entries.find((e) => e.key === k)).filter((e): e is Entry => !!e);
        return { ...d, entries: [...named, ...d.entries.filter((e) => !o.keys.includes(e.key))] };
      });
    case "entry.note":
      return withDocket(s, o.docket, (d) => ({ ...d, entries: d.entries.map((e) =>
        e.key === o.key ? { ...e, note: String(o.note).slice(0, LIMIT.note) } : e) }));
    case "entry.span":
      if (o.start !== null && !bounds(o.start, o.end)) return s;
      if (s.bookmarks.some((b) => b.key === o.key && isText(b))) return s;
      return withDocket(s, o.docket, (d) => ({ ...d, entries: d.entries.map((e) =>
        e.key === o.key ? { ...e, start: o.start === null ? null : Number(o.start), end: o.start === null ? null : Number(o.end) } : e) }));
    case "aside": {
      const mine = s.aside[o.external_id] ?? [];
      return mine.includes(o.ref) ? s : { ...s, aside: { ...s.aside, [o.external_id]: [...mine, o.ref] } };
    }
    case "unaside": {
      const { [o.external_id]: _gone, ...rest } = s.aside;
      return { ...s, aside: rest };
    }
    default:
      return s;
  }
}

/* an entry with its bookmark, trimmed for the show where the entry says so */
export function entries(s: State, d: Docket): (Bookmark & { entry: Entry })[] {
  const byKey = new Map(s.bookmarks.map((b) => [b.key, b]));
  return d.entries.flatMap((e) => {
    const b = byKey.get(e.key);
    return b ? [{ ...b, start: e.start ?? b.start, end: e.end ?? b.end, entry: e }] : [];
  });
}

/* the media's own address at a second, from the pattern the service gave it */
export const linkAt = (pattern: string, t: number) => pattern.replace("{t}", String(Math.max(0, Math.floor(t))));

/* where a bookmark leads: its media's own address, or this app's review at its time,
   or, for a document's, its passage */
export const bookmarkUrl = (b: Pick<Bookmark, "href" | "external_id" | "start" | "kind">, origin = globalThis.location?.origin ?? "") =>
  isText(b) ? `${origin}/v/${encodeURIComponent(b.external_id)}?at=${Math.floor(b.start)}`
    : b.href ?? `${origin}/v/${encodeURIComponent(b.external_id)}?t=${Math.floor(b.start)}`;

/* this app's review, where the bookmark is: its passage, or its time */
export const reviewAt = (b: Pick<Bookmark, "external_id" | "start" | "kind">) =>
  `/v/${encodeURIComponent(b.external_id)}?${isText(b) ? "at" : "t"}=${Math.floor(b.start)}`;

/* where a bookmark is, as shown: a document's citation, or the time it starts at */
export const whereAt = (b: Pick<Bookmark, "kind" | "start" | "place">) =>
  isText(b) ? b.place?.cite || "" : clock(b.start);

const flat = (t: string) => t.replace(/\s+/g, " ").trim();

/* One docket as text: its title, then each clip with its time, quote, link
   and note, a media's title repeated where the clips change media. */
export function docketText(s: State, d: Docket): string {
  const list = entries(s, d);
  const lines = [(flat(d.title) || "Docket").toUpperCase()];
  list.forEach((b, i) => {
    if (i === 0 || b.external_id !== list[i - 1].external_id) {
      if (i > 0) lines.push("");
      lines.push(flat(b.title), "");
    }
    lines.push(`${i + 1}  ${whereAt(b)}  "${flat(b.quote)}"`);
    lines.push(`   ${bookmarkUrl(b).replace(/^https:\/\//, "")}`);
    if (flat(b.entry.note)) lines.push(`   Note: ${flat(b.entry.note)}`);
  });
  return lines.join("\n");
}

/* a key for something new the client makes: a docket, or a range drawn by hand */
export const newKey = (prefix: string) =>
  `${prefix}:${Array.from(crypto.getRandomValues(new Uint8Array(9)), (x) => x.toString(16).padStart(2, "0")).join("")}`;
