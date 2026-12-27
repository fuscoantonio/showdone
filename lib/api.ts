/* `server-only` fails the build if a client component imports this file:
   SHOWDONE_TOKEN is read and sent from here, and a browser never holds it. */
import "server-only";
import { parseMomentTraits, type MomentTraits } from "./moments.ts";
import type { Heard } from "./presence.ts";

/* Required: whoever runs the app points it at a service; it has no default one. */
function setting(name: string): string {
  const value = (process.env[name] ?? "").trim();
  if (!value) throw new Error(`${name} is not set: the app needs it to reach its archive service`);
  return value;
}
const root = () => `${setting("SHOWDONE_API").replace(/\/+$/, "")}/api/${encodeURIComponent(setting("SHOWDONE_WORKSPACE"))}`;
export const WORKSPACE = (process.env.SHOWDONE_WORKSPACE ?? "").trim();
const TOKEN = process.env.SHOWDONE_TOKEN || "";

export type Action = {
  label: string;
  position: string;
  href: string;
  external: boolean;
  provider: string | null;
};

export type ContentRow = {
  id: number;
  external_id: string;
  title: string;
  published_at: string | null;
  duration: number | null;
  segments: number;
  chapters: number;
  speakers: number;
};

export type ContentDetail = {
  external_id: string;
  title: string;
  published_at: string | null;
  extent: number | null;
  extent_shown: string;
  action: Action;
  /* how far apart the stored keyframes are, and the picture the source gave it */
  frame_interval_s?: number;
  cover?: string | null;
  /* the media's own address at a second, with `{t}` for the second; null where it has none */
  link_at?: string | null;
  /* what it is */
  content_type?: string;
  /* a document's pages once pictured, each size in points, and its text once read */
  pages?: { count: number; sizes?: [number, number][] } | null;
  document?: { length: number; model: string; ocr_pages: number[] } | null;
  locator_type?: string;
  chapters: { start_pos: number; end_pos: number; title: string; at: string }[];
  speakers?: { name: string; minutes: number }[];
};

export type Presence = { external_id: string; extent: number | null; heard: Heard[] };

export type Line = {
  t: number;
  who: string | null;
  who_verified?: boolean | null;
  at: string;
  text: string;
  ref?: string;
  action?: Action;
};

export type Hit = { t: number; at: string; who: string | null; text: string; ref: string; action?: Action };

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

/* a stalled call becomes a page that says try again, not a tab that spins forever */
export const READ_TIMEOUT_MS = 25_000;

async function get<T>(path: string, params?: Record<string, string | number | undefined>, revalidate = 30): Promise<T> {
  const query = new URLSearchParams();
  for (const [k, v] of Object.entries(params ?? {})) if (v !== undefined && v !== "") query.set(k, String(v));
  const url = `${root()}${path}${query.size ? `?${query}` : ""}`;
  /* the API's edge refuses node's default user agent with a 403 */
  const headers: Record<string, string> = { "user-agent": "client/1", accept: "application/json" };
  if (TOKEN) headers["x-promythium-token"] = TOKEN;
  const started = Date.now();
  let res: Response;
  try {
    res = await fetch(url, { headers, next: { revalidate }, signal: AbortSignal.timeout(READ_TIMEOUT_MS) });
  } catch (err) {
    const timedOut = Date.now() - started >= READ_TIMEOUT_MS - 1000;
    console.warn(`[api] read failed ${path} after ${Date.now() - started}ms: ${(err as Error)?.message}`);
    throw new ApiError(timedOut ? 504 : 502,
      timedOut ? "This took too long. Try again in a moment." : "This is not available right now. Try again in a moment.");
  }
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new ApiError(res.status, detail(body) ?? `${res.status} ${res.statusText}`);
  }
  return res.json() as Promise<T>;
}

function detail(body: unknown): string | null {
  if (!body || typeof body !== "object" || !("detail" in body)) return null;
  const d = (body as { detail: unknown }).detail;
  if (typeof d === "string") return d;
  if (Array.isArray(d)) return d.map((x) => String(x?.msg ?? x)).join("; ");
  return null;
}

/* null for a 404 only: "not there" is an answer, "not answering" is not */
async function orNull<T>(read: Promise<T>): Promise<T | null> {
  try {
    return await read;
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }
}

const id = (externalId: string) => `/content/${encodeURIComponent(externalId)}`;

export const contentList = (offset: number, limit: number) =>
  get<{ count: number; content: ContentRow[] }>("/content", { sort: "recent", limit, offset: offset || undefined }, 60);

export const content = (externalId: string) => orNull(get<ContentDetail>(id(externalId), {}, 60));

export const presence = (externalId: string) => get<Presence>(`${id(externalId)}/presence`, {}, 300);

export const MAX_WINDOW = 3600;

export const transcript = (externalId: string, start: number, window: number) =>
  get<{ external_id: string; start: number; window: number; lines: Line[] }>(
    `${id(externalId)}/transcript`, { start: Math.max(0, Math.floor(start)), window: Math.min(MAX_WINDOW, Math.max(1, Math.floor(window))) }, 60);

export const find = (externalId: string, q: string) =>
  get<{ count: number; hits: Hit[] }>(`${id(externalId)}/find`, { q }, 0);

/* The list the archive kept before traits moved to the app:
   read once, to import it; null when the service has none to give. */
export async function legacyTraits(): Promise<unknown | null> {
  return orNull(get<unknown>("/traits", {}, 0));
}

export async function momentTraits(externalId: string): Promise<MomentTraits | null> {
  const raw = await orNull(get<unknown>(`${id(externalId)}/findings`, {}, 0));
  return raw === null ? null : parseMomentTraits(raw);
}

/* How many moments of each trait each media has, for a page of them in one
   call per COUNTS_PAGE; a media the service will not show is absent. */
export type MomentCount = { status: "ready" | "not_asked"; traits: string[]; counts: Record<string, number> };
const COUNTS_PAGE = 200;
export async function momentCounts(externalIds: string[]): Promise<Record<string, MomentCount>> {
  const pages: string[][] = [];
  for (let i = 0; i < externalIds.length; i += COUNTS_PAGE) pages.push(externalIds.slice(i, i + COUNTS_PAGE));
  const got = await Promise.all(pages.map((ids) => orNull(get<{ media?: Record<string, MomentCount> }>("/moment_traits/counts", { ids: ids.join(",") }, 0))));
  return Object.assign({}, ...got.map((g) => g?.media ?? {}));
}

/* The proxies under app/api put a browser's id into an upstream path; it is
   encoded there, and refused here if it could still mean a different path. */
export function safeId(externalId: string): boolean {
  return /^[^/\\?#]{1,200}$/.test(externalId) && externalId !== "." && externalId !== "..";
}

/* never cached: a proxy answers for one workspace */
export function failure(err: unknown): Response {
  const status = err instanceof ApiError ? err.status : 502;
  const message = err instanceof ApiError ? err.message : "This is not available right now. Try again in a moment.";
  return Response.json({ detail: message }, { status, headers: { "cache-control": "private, no-store" } });
}

/* null on a 404: a public workspace, or no stored video. Never cached: the
   signed link expires after `expires_in` seconds. */
export type Recording = { external_id: string; url: string; expires_in: number; content_type: string };

async function stored(externalId: string): Promise<Recording | null> {
  const r = await orNull(get<Recording>(`${id(externalId)}/recording`, {}, 0));
  return r && typeof r.url === "string" && r.url ? r : null;
}

/* where the service itself has it, for reading on this server: `headers` only
   for its own disk, never for a signed link's host */
export async function recordingSource(externalId: string): Promise<(Recording & { headers: Record<string, string> }) | null> {
  const r = await stored(externalId);
  if (!r?.url.startsWith("/")) return r && { ...r, headers: {} };
  return { ...r, url: `${root()}${id(externalId)}/recording/file`, headers: TOKEN ? { "x-promythium-token": TOKEN } : {} };
}

/* the address a browser plays: a signed link as it is, a file on the service's
   disk through this app */
export async function recording(externalId: string): Promise<Recording | null> {
  const r = await stored(externalId);
  return r?.url.startsWith("/") ? { ...r, url: `/api/recording/${encodeURIComponent(externalId)}/file` } : r;
}

/* the time limit is on the answer beginning: a long recording streams for as long as it is watched */
export async function recordingFile(externalId: string, range: string | null, gone: AbortSignal): Promise<Response> {
  const headers: Record<string, string> = { "user-agent": "client/1" };
  if (TOKEN) headers["x-promythium-token"] = TOKEN;
  if (range) headers.range = range;
  const late = new AbortController();
  const timer = setTimeout(() => late.abort(), READ_TIMEOUT_MS);
  try {
    const res = await fetch(`${root()}${id(externalId)}/recording/file`,
      { headers, cache: "no-store", redirect: "error", signal: AbortSignal.any([gone, late.signal]) });
    if (!res.ok && res.status !== 416) {
      await res.body?.cancel();
      throw new ApiError(res.status, res.status === 404 ? "This media has no stored file." : "This is not available right now. Try again in a moment.");
    }
    return res;
  } finally {
    clearTimeout(timer);
  }
}

/* The redirect to the store is followed by hand: a fetch that followed it
   itself would carry the token to the store's host. */
export async function frame(externalId: string, seconds: number): Promise<{ body: ArrayBuffer; type: string } | null> {
  const url = `${root()}/frame/${encodeURIComponent(externalId)}/${Math.max(0, Math.floor(seconds))}`;
  const headers: Record<string, string> = { "user-agent": "client/1" };
  if (TOKEN) headers["x-promythium-token"] = TOKEN;
  let res = await fetch(url, { headers, redirect: "manual", signal: AbortSignal.timeout(READ_TIMEOUT_MS) });
  const to = res.headers.get("location");
  if (res.status >= 300 && res.status < 400 && to) {
    res = await fetch(new URL(to, url), { headers: { "user-agent": "client/1" }, signal: AbortSignal.timeout(READ_TIMEOUT_MS) });
  }
  if (res.status === 404) return null;
  if (!res.ok) throw new ApiError(res.status, `${res.status} ${res.statusText}`);
  return { body: await res.arrayBuffer(), type: res.headers.get("content-type") || "image/jpeg" };
}

/* The picture the service says a media's source gave it, fetched here so the
   page loads every image from this app and names no image host. Null where it
   has none, or where what is there is not a picture of a sane size. */
const COVER_MAX_BYTES = 5_000_000;
export async function cover(externalId: string): Promise<{ body: ArrayBuffer; type: string } | null> {
  const where = (await orNull(get<ContentDetail>(id(externalId), {}, 3600)))?.cover;
  if (!where) return null;
  const res = await fetch(where, { headers: { "user-agent": "client/1" }, cache: "no-store", signal: AbortSignal.timeout(READ_TIMEOUT_MS) });
  if (res.status === 404) return null;
  if (!res.ok) throw new ApiError(502, "The cover could not be read.");
  const type = res.headers.get("content-type") ?? "";
  if (!type.startsWith("image/") || Number(res.headers.get("content-length") ?? 0) > COVER_MAX_BYTES) return null;
  const body = await res.arrayBuffer();
  return body.byteLength > COVER_MAX_BYTES ? null : { body, type };
}

/* A document's passages and pages; null until its text is read. */
export const documentText = (externalId: string) => orNull(get<unknown>(`${id(externalId)}/text`, {}, 60));

/* One page's picture, followed to storage like a frame; null where there is none. */
export async function page(externalId: string, n: number): Promise<{ body: ArrayBuffer; type: string } | null> {
  const url = `${root()}${id(externalId)}/pages/${Math.max(1, Math.floor(n))}`;
  const headers: Record<string, string> = { "user-agent": "client/1" };
  if (TOKEN) headers["x-promythium-token"] = TOKEN;
  let res = await fetch(url, { headers, redirect: "manual", signal: AbortSignal.timeout(READ_TIMEOUT_MS) });
  const to = res.headers.get("location");
  if (res.status >= 300 && res.status < 400 && to) {
    res = await fetch(new URL(to, url), { headers: { "user-agent": "client/1" }, signal: AbortSignal.timeout(READ_TIMEOUT_MS) });
  }
  if (res.status === 404) return null;
  if (!res.ok) throw new ApiError(res.status, `${res.status} ${res.statusText}`);
  return { body: await res.arrayBuffer(), type: res.headers.get("content-type") || "image/jpeg" };
}

/* read and sent from here only, like SHOWDONE_TOKEN */
const WRITE_KEY = process.env.SHOWDONE_WRITE_KEY || "";
export const WRITABLE = WRITE_KEY !== "";

export const WRITE_TIMEOUT_MS = 30 * 60_000;
export const DELETE_TIMEOUT_MS = 5 * 60_000;

async function send<T>(method: string, path: string, body?: unknown,
                       query?: Record<string, string | number | undefined>, raw?: ReadableStream<Uint8Array> | null): Promise<T> {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined && v !== "") q.set(k, String(v));
  const url = `${root()}${path}${q.size ? `?${q}` : ""}`;
  const headers: Record<string, string> = { "user-agent": "client/1", accept: "application/json",
    "x-promythium-token": WRITE_KEY };
  /* a delete removes every stored file first, a minute and more for a long video: it is not cut off at a read's 25 s */
  const timeout = raw ? WRITE_TIMEOUT_MS : method === "DELETE" ? DELETE_TIMEOUT_MS : READ_TIMEOUT_MS;
  const init: RequestInit & { duplex?: "half" } = { method, headers, cache: "no-store", signal: AbortSignal.timeout(timeout) };
  if (raw) {
    headers["content-type"] = "application/octet-stream";
    init.body = raw;
    init.duplex = "half";
  } else if (body !== undefined) {
    headers["content-type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch (err) {
    console.warn(`[api] write failed ${method} ${path}: ${(err as Error)?.message}`);
    if ((err as Error)?.name === "TimeoutError") {
      throw new ApiError(504, "This is taking too long. It may still finish: reload in a minute to see.");
    }
    throw new ApiError(502, "This is not available right now. Try again in a moment.");
  }
  if (!res.ok) {
    const answer = await res.json().catch(() => null);
    throw new ApiError(res.status, detail(answer) ?? `${res.status} ${res.statusText}`);
  }
  return res.json() as Promise<T>;
}

/* catalogue only: what runs over it is asked separately, once the team chooses */
export const addLink = (uri: string) =>
  send<{ source_id: number; external_id: string | null }>("POST", "/admin/content", { uri, capabilities: [], kind: "work" });

export const uploadRecording = (stream: ReadableStream<Uint8Array>, q: { external_id: string; suffix: string; title: string }) =>
  send<{ content_id?: number }>("POST", "/admin/content/upload", undefined, q, stream);

/* never cached: polled while the catalogue reads a new link */
export const contentNow = (externalId: string) => orNull(get<ContentDetail & { id: number }>(id(externalId), {}, 0));

export type CatalogueEntry = { name: string; stage: string; implies: string[]; after: string[]; paid: boolean; applies_to: string[] };
export const capabilities = () => send<{ capabilities: CatalogueEntry[] }>("GET", "/capabilities");

export type Estimate = { capabilities: { name: string; contents: number; not_viable: number; paid: boolean;
  units?: number; unit?: string; usd?: number | null }[]; usd: number; unpriced: string[] };
export type RequestBody = { capabilities: string[]; content_ids: number[]; params?: Record<string, unknown> };
export const estimate = (body: RequestBody) => send<Estimate>("POST", "/requests/estimate", body);
export const createRequest = (body: RequestBody) => send<{ request_id: number }>("POST", "/requests", body);




export type MediaState = "reading" | "failed" | "unprocessed" | "processing" | "processed";
export type MediaRow = { id: number; external_id: string; title: string; extent: number | null;
  kind: "video" | "audio" | "pages" | "text"; origin: "link" | "upload"; uri: string | null; collection_id: number | null;
  state: MediaState; failed: string[]; cover: string | null };
export type LinkRow = { source_id: number; uri: string; external_id: string | null; state: "reading" | "failed"; error: string | null };
export const mediaList = (offset = 0, limit = 200, collection?: number | "none") =>
  send<{ count: number; links: LinkRow[]; media: MediaRow[] }>("GET", "/media", undefined, { offset, limit, collection });
export const mediaProcessing = (externalId: string) =>
  send<{ capabilities: Record<string, string> }>("GET", `/media/${encodeURIComponent(externalId)}/processing`);
export type MediaChange = { title?: string; collection_id?: number | null };
export const changeMedia = (externalId: string, change: MediaChange) =>
  send<{ title: string; collection_id: number | null }>("PATCH", `/media/${encodeURIComponent(externalId)}`, change);

export type CollectionRow = { id: number; title: string; kind: string | null; count: number;
  cover: { external_id: string; kind: string; origin: string; cover?: string | null }[] };
export const collectionList = () => send<{ collections: CollectionRow[]; unfiled: number }>("GET", "/collections");
export const createCollection = (title: string) => send<{ id: number; title: string }>("POST", "/collections", { title });
export const renameCollection = (id: number, title: string) => send<{ id: number; title: string }>("PATCH", `/collections/${id}`, { title });
export const deleteCollection = (id: number) => send<unknown>("DELETE", `/collections/${id}`);
export const deleteMedia = (externalId: string) => send<unknown>("DELETE", `/media/${encodeURIComponent(externalId)}`);
export const deleteLink = (sourceId: number) => send<unknown>("DELETE", `/links/${sourceId}`);
