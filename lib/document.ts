/* A document as the service serves it: one text, its passages
   located by character offsets, and, for a PDF, each passage's page and one
   box per line as fractions of the page, y down. A page is a range of the text. */

export type Box = [number, number, number, number];
export type Passage = { id: number; start: number; end: number; page: number | null; boxes: Box[]; text: string };
export type DocPage = { n: number; start: number; end: number };
export type DocText = { length: number; model: string; ocr_pages: number[]; pages: DocPage[]; passages: Passage[] };

const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function box(v: unknown): Box | null {
  if (!Array.isArray(v) || v.length !== 4 || !v.every(num)) return null;
  const [x0, y0, x1, y1] = v.map((x) => Math.min(1, Math.max(0, x)));
  return x1 > x0 && y1 > y0 ? [x0, y0, x1, y1] : null;
}

/* What the page can draw from, or null when the answer is not a document's text.
   A passage that does not fit is dropped, not drawn somewhere wrong. */
export function parseDocText(raw: unknown): DocText | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r.passages) || !num(r.length)) return null;
  const passages: Passage[] = [];
  for (const p of r.passages as Record<string, unknown>[]) {
    if (!p || !num(p.id) || !num(p.start) || !num(p.end) || p.end < p.start || typeof p.text !== "string") continue;
    const page = num(p.page) && p.page >= 1 ? p.page : null;
    const boxes = Array.isArray(p.boxes) ? (p.boxes.map(box).filter(Boolean) as Box[]) : [];
    passages.push({ id: p.id, start: p.start, end: p.end, page, boxes, text: p.text });
  }
  passages.sort((a, b) => a.start - b.start);
  const pages = Array.isArray(r.pages)
    ? (r.pages as Record<string, unknown>[]).filter((g) => g && num(g.n) && num(g.start) && num(g.end))
        .map((g) => ({ n: g.n as number, start: g.start as number, end: g.end as number }))
    : [];
  return {
    length: r.length, model: typeof r.model === "string" ? r.model : "",
    ocr_pages: Array.isArray(r.ocr_pages) ? r.ocr_pages.filter(num) : [], pages, passages,
  };
}

export function onPage(doc: DocText, n: number): Passage[] {
  return doc.passages.filter((p) => p.page === n);
}

/* The passage holding this offset, else the first after it: an offset between
   passages is a place in the text, and the next words are what is read there. */
export function passageAt(doc: DocText, offset: number): Passage | null {
  return doc.passages.find((p) => offset < p.end) ?? null;
}

export function clampPage(n: number, count: number): number {
  if (count < 1) return 1;
  return Math.min(count, Math.max(1, Math.round(Number.isFinite(n) ? n : 1)));
}

/* How a place in a document is cited. */
export const cite = (page: number | null) => (page ? `p. ${page}` : "");

/* The passages grouped by page, in order; a text file's passages are one group with no page. */
export function byPage(doc: DocText): { page: number | null; passages: Passage[] }[] {
  const out: { page: number | null; passages: Passage[] }[] = [];
  for (const p of doc.passages) {
    const last = out.at(-1);
    if (last && last.page === p.page) last.passages.push(p);
    else out.push({ page: p.page, passages: [p] });
  }
  return out;
}

export type View = "page" | "text";

/* The views a document has: pages only once they are pictured, text only once it is read. */
export function views(pages: number, hasText: boolean): View[] {
  return [...(pages > 0 ? ["page" as const] : []), ...(hasText ? ["text" as const] : [])];
}

/* Where the address puts the reader: a view the document has, a page it has,
   and the offset of a passage. */
export function place(q: { view?: string; p?: string; at?: string }, have: View[], pages: number):
    { view: View; page: number; at: number | null } {
  const view = have.includes(q.view as View) ? (q.view as View) : have[0] ?? "text";
  const at = q.at !== undefined && /^\d{1,9}$/.test(q.at) ? Number(q.at) : null;
  return { view, page: clampPage(Number(q.p ?? 1), pages), at };
}

export function address(view: View, page: number, at: number | null, have: View[]): string {
  const q = new URLSearchParams();
  if (view !== have[0]) q.set("view", view);
  if (view === "page" || at === null) q.set("p", String(page));
  if (at !== null) q.set("at", String(at));
  return `?${q}`;
}

/* Per trait, the hottest moment on each page (1..pages), 0 where it has none: what
   a lane along the pages draws. Moments with no page (a text file) are placed by
   their characters on `pages` equal parts of the text instead. */
export function laneCells(moments: { trait: string; heat: number; start: number; page?: number | null }[],
                          slugs: string[], pages: number, length: number): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  for (const s of slugs) out[s] = Array.from({ length: Math.max(1, pages) }, () => 0);
  const n = Math.max(1, pages);
  for (const m of moments) {
    const row = out[m.trait];
    if (!row) continue;
    const at = m.page ? m.page - 1 : Math.min(n - 1, Math.floor((m.start / Math.max(1, length)) * n));
    if (at >= 0 && at < n) row[at] = Math.max(row[at], m.heat);
  }
  return out;
}

/* A text with no pages is cut into this many parts along its lanes, or one a
   passage when it has fewer: a part is a place to go, as a page is. */
export const TEXT_PARTS = 20;
export const textParts = (doc: DocText | null) => Math.max(1, Math.min(TEXT_PARTS, doc?.passages.length ?? 1));

/* which of `n` equal parts of the text an offset is in, and where a part begins and ends */
export const partOf = (offset: number, length: number, n: number) =>
  Math.min(n - 1, Math.max(0, Math.floor((offset / Math.max(1, length)) * n)));
export const partRange = (i: number, length: number, n: number): [number, number] =>
  [Math.ceil((i * length) / n), Math.ceil(((i + 1) * length) / n)];

/* where a part is, by the passages starting in it: ¶ 3, or ¶ 3–5; a part inside
   one long passage is that passage */
export function partCite(doc: DocText, i: number, n: number): string {
  let nos = doc.passages.flatMap((p, k) => (partOf(p.start, doc.length, n) === i ? [k + 1] : []));
  if (!nos.length) {
    const at = passageAt(doc, partRange(i, doc.length, n)[0]);
    nos = at ? [doc.passages.indexOf(at) + 1] : [];
  }
  if (!nos.length) return "";
  return nos.length === 1 ? `\u00b6 ${nos[0]}` : `\u00b6 ${nos[0]}\u2013${nos.at(-1)}`;
}

/* passage start -> the findings in that passage, hottest first; a finding from a
   service that does not say its passage is the passage itself */
export function momentsOnPassages<M extends { start: number; heat: number; passage_start?: number | null }>(moments: M[]): Map<number, M[]> {
  const out = new Map<number, M[]>();
  for (const m of [...moments].sort((a, b) => b.heat - a.heat)) {
    const at = m.passage_start ?? m.start;
    const list = out.get(at) ?? [];
    list.push(m);
    out.set(at, list);
  }
  return out;
}

/* A passage's text cut around the findings' quotes in it, for marking them:
   [text, the finding it belongs to or null], in order. Quotes are offsets into
   the document; ones outside the passage, or overlapping one already cut, are left out. */
export function quoteParts<M extends { start: number; end: number }>(passage: { start: number; text: string }, found: M[]): [string, M | null][] {
  const out: [string, M | null][] = [];
  let at = 0;
  for (const m of [...found].sort((a, b) => a.start - b.start)) {
    const s = m.start - passage.start, e = m.end - passage.start;
    if (s < at || e > passage.text.length || e <= s) continue;
    if (s > at) out.push([passage.text.slice(at, s), null]);
    out.push([passage.text.slice(s, e), m]);
    at = e;
  }
  if (at < passage.text.length) out.push([passage.text.slice(at), null]);
  return out;
}

/* Every place `q` is in the document's passages, in reading order: offsets into the
   document, with the passage and page each is in. Matched as quotes are
   checked: case, curly quotes and runs of whitespace aside. Two letters at least. */
export type Hit = { start: number; end: number; passage: number; page: number | null };
const QUOTES: Record<string, string> = { "\u201c": '"', "\u201d": '"', "\u2018": "'", "\u2019": "'" };
export function findAll(doc: DocText, q: string, max = 2000): Hit[] {
  const want = q.replace(/[\u201c\u201d\u2018\u2019]/g, (c) => QUOTES[c]).toLowerCase().split(/\s+/).filter(Boolean).join(" ");
  if (want.length < 2) return [];
  const out: Hit[] = [];
  for (const p of doc.passages) {
    /* the passage normalised, with where each normalised character came from */
    let norm = "";
    const from: number[] = [];
    let space = false;
    for (let i = 0; i < p.text.length; i += 1) {
      const ch = p.text[i];
      if (/\s/.test(ch)) {
        if (!space && norm) { norm += " "; from.push(i); }
        space = true;
        continue;
      }
      space = false;
      norm += (QUOTES[ch] ?? ch).toLowerCase();
      from.push(i);
    }
    for (let at = norm.indexOf(want); at >= 0; at = norm.indexOf(want, at + want.length)) {
      out.push({ start: p.start + from[at], end: p.start + from[at + want.length - 1] + 1, passage: p.start, page: p.page });
      if (out.length >= max) return out;
    }
  }
  return out;
}

/* Where a passage is, as a reader finds it and as its findings cite it: its page, or
   for a text file with no pages, its number among the passages. */
export function passageCite(doc: DocText, ps: Passage): string {
  if (ps.page) return cite(ps.page);
  const n = doc.passages.findIndex((x) => x.start === ps.start);
  return n >= 0 ? `\u00b6 ${n + 1}` : "";
}

/* A document's length as a person reads it. */
export function extentLabel(pages: number, characters: number | null): string {
  const parts = [];
  if (pages > 0) parts.push(`${pages.toLocaleString("en-GB")} ${pages === 1 ? "page" : "pages"}`);
  if (characters) parts.push(`${characters.toLocaleString("en-GB")} characters`);
  return parts.join(" · ");
}
