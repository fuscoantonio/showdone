/* Bookmarks, dockets and the set-aside moments live in the app's database,
   shared by the team. A page holds only its slice of them: one
   recording, one docket, a page of the newest. A change shows at once in every
   slice held (`apply`) and travels as operations; once it has landed, every
   slice in use is read again, so a teammate's change arrives with it. Until
   the first read a slice is `null`, drawn as nothing rather than as an empty
   list that then fills in. */
import { createContext, useCallback, useContext, useRef, useSyncExternalStore } from "react";
import { apply, scopeQuery, type DocketSort, type DocketSummary, type Op, type Scope, type Slice } from "@/lib/bookmarks";

const REFRESH_MS = 15_000;
const OFFLINE = "The last change could not be saved. Try again in a moment.";
const UNREACHABLE = "This could not be loaded. Reload to try again.";

/* one thing read from the server, by its address: a slice, the docket list, the library's counts */
type Held = { data: unknown; listeners: Set<() => void> };
const held = new Map<string, Held>();
const slices = new Set<string>();
let writeError = "";
const errorListeners = new Set<() => void>();
let pending = 0;
let queue: Promise<unknown> = Promise.resolve();
let started = false;

function notify(url: string) { held.get(url)?.listeners.forEach((l) => l()); }
function setError(e: string) { writeError = e; errorListeners.forEach((l) => l()); }

async function load(url: string) {
  /* behind any write already sent, so a page opened right after a change reads it */
  await queue;
  if (pending) return;
  const res = await fetch(url, { cache: "no-store" }).catch(() => null);
  const body = res ? await res.json().catch(() => null) : null;
  const h = held.get(url);
  if (!h || pending) return;
  if (!res?.ok || !body) return setError(body?.detail ?? UNREACHABLE);
  if (writeError === UNREACHABLE) setError("");
  h.data = body;
  notify(url);
}

const reloadAll = () => { for (const url of held.keys()) void load(url); };

/* sent one after another, so the server applies them in the order they were made */
function send(ops: Op[]) {
  pending += 1;
  queue = queue.then(async () => {
    const res = await fetch("/api/bookmarks", {
      method: "POST", cache: "no-store", headers: { "content-type": "application/json" }, body: JSON.stringify({ ops }),
    }).catch(() => null);
    const body = res ? await res.json().catch(() => null) : null;
    pending -= 1;
    if (res?.ok) setError("");
    else setError(body?.detail ?? OFFLINE);
    if (!pending) reloadAll();
  });
}

function start() {
  if (started) return;
  started = true;
  setInterval(() => { if (document.visibilityState === "visible") reloadAll(); }, REFRESH_MS);
  window.addEventListener("focus", reloadAll);
}

function subscriber(url: string | null, slice: boolean) {
  return (onChange: () => void) => {
    if (!url) return () => {};
    start();
    let h = held.get(url);
    if (!h) {
      h = { data: null, listeners: new Set() };
      held.set(url, h);
      if (slice) slices.add(url);
      void load(url);
    }
    h.listeners.add(onChange);
    return () => {
      h.listeners.delete(onChange);
      /* a search typed and left is not kept, nor read every 15 s */
      if (!h.listeners.size) { held.delete(url); slices.delete(url); }
    };
  };
}

function useHeld<T>(url: string | null, slice = false): T | null {
  const subscribe = useCallback(subscriber(url, slice), [url, slice]);
  return useSyncExternalStore(subscribe, () => (url ? (held.get(url)?.data as T) ?? null : null), () => null);
}

/* every change goes through here: shown at once in every slice held, then sent */
export function act(ops: Op | Op[]) {
  const list = Array.isArray(ops) ? ops : [ops];
  if (!list.length) return;
  for (const url of slices) {
    const h = held.get(url);
    if (h?.data) { h.data = list.reduce(apply, h.data as Slice); notify(url); }
  }
  send(list);
}

export const sliceUrl = (s: Scope) => `/api/bookmarks?${scopeQuery(s)}`;

export function useSlice(scope: Scope | null): Slice | null {
  return useHeld<Slice>(scope ? sliceUrl(scope) : null, true);
}

/* The slice a review page holds, for the + on each moment and line inside it. */
export const SliceScope = createContext<Scope | null>(null);
export const useSaved = () => useSlice(useContext(SliceScope));

/* why the last change did not land, or "" */
export function useSaveError(): string {
  return useSyncExternalStore((l) => { errorListeners.add(l); return () => { errorListeners.delete(l); }; }, () => writeError, () => "");
}

/* dockets most recently changed first, or those whose title has `q` */
export function useDockets(q: string, limit: number, sort?: DocketSort) {
  return useHeld<{ dockets: DocketSummary[]; matched: number }>(`/api/dockets?q=${encodeURIComponent(q.trim())}&limit=${limit}${sort ? `&sort=${sort}` : ""}`);
}

export function useBookmarkCounts() {
  return useHeld<{ counts: Record<string, number> }>("/api/bookmarks?counts=1")?.counts ?? null;
}

const NONE: ReadonlySet<string> = new Set();
/* cached on the array it came from, so the snapshot is stable */
const sets = new WeakMap<string[], ReadonlySet<string>>();

export function useSetAside(externalId: string) {
  const s = useSlice({ recording: externalId });
  const refs = s?.aside[externalId];
  let hidden = NONE;
  if (Array.isArray(refs) && refs.length) {
    hidden = sets.get(refs) ?? new Set(refs.filter((r) => typeof r === "string"));
    sets.set(refs, hidden);
  }
  const hide = useCallback((ref: string) => act({ op: "aside", external_id: externalId, ref }), [externalId]);
  const unhide = useCallback(() => act({ op: "unaside", external_id: externalId }), [externalId]);
  return { hidden, hide, unhide };
}

/* the last thing read, kept while the next is on its way, so a list does not blank between pages */
export function useLast<T>(v: T | null): T | null {
  const last = useRef<T | null>(null);
  if (v !== null) last.current = v;
  return v ?? last.current;
}
