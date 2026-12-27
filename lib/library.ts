import type { MediaRow } from "./api";
import { clock } from "./time.ts";

export const STATES = ["processing", "unprocessed", "processed", "failed"] as const;
export const STATE_NAME: Record<string, string> = { processing: "Processing", unprocessed: "Not processed", processed: "Processed", failed: "Failed" };
export const SORTS = { newest: "Newest first", oldest: "Oldest first", name: "Name", length: "Longest first" } as const;
export type Sort = keyof typeof SORTS;

export type View = { q?: string; state?: string; kind?: string; sort?: string };

/* what a person reads for a media's kind; one the app does not know yet is just media */
export const kindName = (k: string) => (k === "audio" ? "Audio" : k === "pages" ? "Document" : k === "text" ? "Text"
  : k === "image" ? "Image" : k === "video" ? "Video" : "Media");

/* a document is measured in characters, anything else in time; a
   picture by the text found in it, and has no length before */
export const isDocument = (kind: string) => kind === "pages" || kind === "text" || kind === "image";
export const lengthLabel = (kind: string, extent: number | null | undefined) =>
  kind === "image" ? (extent ? `${Math.round(extent).toLocaleString("en-GB")} characters of text` : "")
  : !extent ? "length unknown" : isDocument(kind) ? `${Math.round(extent).toLocaleString("en-GB")} characters` : clock(extent);

/* the picture the media's source gave it, where the service reports one, or a
   document's first page; served from here */
export const thumbOf = (m: { cover?: string | null; external_id: string; kind?: string }) =>
  m.cover ? `/api/cover/${encodeURIComponent(m.external_id)}`
  : m.kind === "pages" || m.kind === "image" ? `/api/page/${encodeURIComponent(m.external_id)}/1` : null;

export function narrowed(media: MediaRow[], view: View): MediaRow[] {
  const q = (view.q ?? "").trim().toLowerCase();
  const kept = media.filter((m) => (!view.state || m.state === view.state) && (!view.kind || m.kind === view.kind)
    && (!q || (m.title ?? "").toLowerCase().includes(q)));
  const sort = (view.sort && view.sort in SORTS ? view.sort : "newest") as Sort;
  const by: Record<Sort, (a: MediaRow, b: MediaRow) => number> = {
    newest: (a, b) => b.id - a.id,
    oldest: (a, b) => a.id - b.id,
    name: (a, b) => (a.title || a.external_id).localeCompare(b.title || b.external_id, "en", { sensitivity: "base" }),
    /* seconds and characters do not compare: what plays first, then documents */
    length: (a, b) => Number(isDocument(a.kind)) - Number(isDocument(b.kind)) || (b.extent ?? -1) - (a.extent ?? -1),
  };
  return [...kept].sort(by[sort]);
}

/* counts ignore the state filter, so each button says what it would show */
export function stateCounts(media: MediaRow[], view: View): Record<string, number> {
  const base = narrowed(media, { ...view, state: undefined });
  return Object.fromEntries(STATES.map((s) => [s, base.filter((m) => m.state === s).length]));
}
