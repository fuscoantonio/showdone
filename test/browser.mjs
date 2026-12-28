/* Drives the built app (`npm run build:test` first) in Chromium against a
   fake API on 127.0.0.1: nothing touches the network and .env.local is never
   used. Signed links name an R2 host so the page's real `media-src` allows
   them; playwright routes that host to the fake API. `PLAYWRIGHT_CHROMIUM`
   overrides the browser path. Not part of `npm test`: CI has no browser. */
import { chromium } from "playwright";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const HERE = dirname(fileURLToPath(import.meta.url));
const APP = join(HERE, "..");
/* not a name the code holds anywhere: the check below sees it came from configuration */
const APP_NAME = "Testname 7f3";
const FIX = join(HERE, "fixtures");
const PORT_API = 8831, PORT_SITE = 3131;
const WS = "showtest";
const TOKEN = "dummy-test-token";
const WRITE_KEY = "dummy-write-key";
/* the team's shared password */
const PASSWORD = "a shared test password";
const MEDIA_HOST = "https://media.showtest.example";
const SHOT = process.env.SHOWDONE_PLAYER_SHOT ?? "";
/* SHOWDONE_SHOTS=<dir>: a screenshot of each main screen, to look at the design */
const SHOTS = process.env.SHOWDONE_SHOTS ?? "";
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); };

let PASS = 0;
const FAILED = [];
const check = (name, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) PASS += 1;
  else FAILED.push(`  FAIL ${name}\n        got  ${g}\n        want ${w}`);
};

const data = JSON.parse(readFileSync(join(FIX, "review.json"), "utf8"));
/* a media that is sound alone, served on its own pages and kept out of the
   library, so the library's checks keep their three media */
const SOUND_ID = "soundonly01";
const SOUND = (() => {
  const v = structuredClone(data.contents.clipvideo01);
  v.detail = { ...v.detail, external_id: SOUND_ID, title: "A call, sound alone", content_type: "audio", cover: null, link_at: null,
               action: { ...v.detail.action, href: "", provider: null }, waveform: { per_s: 10, count: 1180 } };
  v.moments = { ...v.moments, external_id: SOUND_ID,
                moments: v.moments.moments.map((m) => ({ ...m, ref: m.ref.replace("clipvideo01", SOUND_ID) })) };
  v.recordingType = "audio/mp4";
  /* loud, then quiet: a ramp the drawing can be seen to follow */
  v.peaks = Buffer.from(Array.from({ length: 1180 }, (_, i) => (i < 590 ? 220 : 20)));
  return v;
})();
const KEPT_ID = "keptaudio01";
const KEPT = (() => {
  const v = structuredClone(SOUND);
  v.detail = { ...v.detail, external_id: KEPT_ID, title: "An episode kept as audio", content_type: "episode", waveform: null };
  delete v.peaks;
  /* as the service does: a video kept only as its audio is not served as sound */
  delete v.recording;
  return v;
})();
/* documents: a PDF of three pages with its text read, the third page by
   OCR; a text file; and a PDF not yet processed. Served on their own pages. */
const DOC_ID = "paperdoc01", PLAIN_ID = "notesdoc01", UNREAD_ID = "freshdoc01";
const docDetail = (external_id, title, extra) => ({ external_id, title, published_at: null, extent: null, extent_shown: "",
  action: { label: "Read", position: "0", href: `/m/${external_id}@0`, external: false, provider: null },
  content_type: "document", locator_type: "char_offset", cover: null, link_at: null, waveform: null, chapters: [],
  pages: null, document: null, ...extra });
const DOC = {
  detail: docDetail(DOC_ID, "A paper", { extent: 72, pages: { count: 3, sizes: [[612, 792], [612, 792], [792, 612]] },
    document: { length: 72, model: "text layer, fast_base+crnn_vgg16_bn", ocr_pages: [3] } }),
  text: { length: 72, model: "text layer, fast_base+crnn_vgg16_bn", ocr_pages: [3],
    pages: [{ n: 1, start: 0, end: 33 }, { n: 2, start: 35, end: 52 }, { n: 3, start: 54, end: 72 }],
    passages: [
      { id: 11, start: 0, end: 18, page: 1, boxes: [[0.1, 0.1, 0.5, 0.12], [0.1, 0.13, 0.4, 0.15]], text: "First line\ngoes on" },
      { id: 12, start: 20, end: 33, page: 1, boxes: [[0.1, 0.3, 0.45, 0.32]], text: "A new passage" },
      { id: 13, start: 35, end: 52, page: 2, boxes: [[0.1, 0.1, 0.5, 0.12]], text: "On the second page" },
      { id: 14, start: 54, end: 72, page: 3, boxes: [[0.2, 0.2, 0.6, 0.23]], text: "Read from a picture" },
    ] },
  /* its moments, as core serves a document's: passages, with their pages */
  moments: { external_id: DOC_ID, status: "ready", traits: ["dramatic", "wry"], moments: [
    { ref: `${DOC_ID}@0.00`, trait: "dramatic", start: 0, end: 10, passage_start: 0, passage_end: 18, heat: 4, page: 1, cite: "p. 1",
      why: "It opens hard.", quote: "First line", who: null, signals: ["said"], learned: false },
    { ref: `${DOC_ID}@54.00`, trait: "wry", start: 54, end: 72, passage_start: 54, passage_end: 72, heat: 3, page: 3, cite: "p. 3",
      why: "A dry aside.", quote: "Read from a picture", who: null, signals: ["said"], learned: false },
  ] },
};
const PLAIN = {
  detail: docDetail(PLAIN_ID, "Notes", { content_type: "text", extent: 31, document: { length: 31, model: "text", ocr_pages: [] } }),
  moments: { external_id: PLAIN_ID, status: "not_asked", traits: [], moments: [] },
  text: { length: 31, model: "text", ocr_pages: [], pages: [],
    passages: [{ id: 21, start: 0, end: 7, page: null, boxes: [], text: "# Notes" },
               { id: 22, start: 9, end: 31, page: null, boxes: [], text: "- one thing\n- another" }] },
};
const UNREAD = { detail: docDetail(UNREAD_ID, "Not read yet", {}) };
/* a text file with a finding: four passages, the third carrying it */
const FOUND_ID = "foundtext01";
const FOUND = {
  detail: docDetail(FOUND_ID, "Found notes", { content_type: "text", extent: 46, document: { length: 46, model: "text", ocr_pages: [] } }),
  moments: { external_id: FOUND_ID, status: "ready", traits: ["wry"], moments: [
    { ref: `${FOUND_ID}@27.00`, trait: "wry", start: 27, end: 31, passage_start: 24, passage_end: 34, heat: 3, page: null, cite: "\u00b6 3",
      why: "A dry aside.", quote: "rlie", who: null, signals: ["said"], learned: false }] },
  text: { length: 46, model: "text", ocr_pages: [], pages: [],
    passages: [{ id: 31, start: 0, end: 10, page: null, boxes: [], text: "Alpha one." },
               { id: 32, start: 12, end: 22, page: null, boxes: [], text: "Bravo two." },
               { id: 33, start: 24, end: 34, page: null, boxes: [], text: "Charlie 3!" },
               { id: 34, start: 36, end: 46, page: null, boxes: [], text: "Delta four" }] },
};
/* pictures: one with words on it and a finding, one with none */
const IMG_ID = "photoimg01", BLANK_ID = "blankimg01";
const IMG = {
  detail: docDetail(IMG_ID, "A photo", { content_type: "image", extent: 18, pages: { count: 1, sizes: [[200, 300]] },
    document: { length: 18, model: "fast_base+crnn_vgg16_bn", ocr_pages: [1] } }),
  text: { length: 18, model: "fast_base+crnn_vgg16_bn", ocr_pages: [1], pages: [{ n: 1, start: 0, end: 18 }],
    passages: [{ id: 41, start: 0, end: 18, page: 1, boxes: [[0.05, 0.07, 0.95, 0.12], [0.05, 0.13, 0.8, 0.2]], text: "A SIGN ON\nTHE WALL" }] },
  moments: { external_id: IMG_ID, status: "ready", traits: ["wry"], moments: [
    { ref: `${IMG_ID}@0.00`, trait: "wry", start: 0, end: 9, passage_start: 0, passage_end: 18, heat: 3, page: 1, cite: "p. 1",
      why: "A wry sign.", quote: "A SIGN ON", who: null, signals: ["said"], learned: false }] },
};
const BLANK = {
  detail: docDetail(BLANK_ID, "A blank photo", { content_type: "image", pages: { count: 1, sizes: [[300, 200]] },
    document: { length: 0, model: "fast_base+crnn_vgg16_bn", ocr_pages: [1] } }),
  text: { length: 0, model: "fast_base+crnn_vgg16_bn", ocr_pages: [1], pages: [{ n: 1, start: 0, end: 0 }], passages: [] },
  moments: { external_id: BLANK_ID, status: "not_asked", traits: [], moments: [] },
};
const DOCS = { [DOC_ID]: DOC, [PLAIN_ID]: PLAIN, [UNREAD_ID]: UNREAD, [FOUND_ID]: FOUND, [IMG_ID]: IMG, [BLANK_ID]: BLANK };
const CLIP = readFileSync(join(FIX, "clip.webm"));
const FRAME = readFileSync(join(FIX, "frame.jpg"));

/* `expire()` turns every link handed out so far into a 403, as an expired R2
   link. `downAfter`: the recording route fails once asked more than that many
   times. Ranges are served at most CHUNK bytes at a time, so the element keeps
   asking while it plays and an expired link is noticed mid-video. */
const CHUNK = 16 * 1024;
const api = {
  frames: [], covers: [], waveforms: [], pages: [], texts: 0, txSlow: 0, sig: 0, good: new Set(), stale: 0, down: false, downAfter: Infinity, asked: 0, tokens: new Set(), media403: 0, slow: 0, onDisk: false, disk: [],
  expire() { this.good.clear(); },
};
/* The add flow's half of the service: what it was asked, with which key. A new
   video is answered with a 404 for a poll or two, as the catalogue reads it. */
const add = { calls: [], estimates: [], requests: [], traitPuts: [], pending: new Map(), byId: new Map(), extent: new Map(), polls: 0,
  sources: new Map(), titles: new Map(), renames: [], deletes: [],
  collections: new Map([[1, "Archive"]]), nextCollection: 2, filed: new Map(), filings: [], collectionCalls: [], momentReads: [] };
const titleOf = (id) => add.titles.get(id) ?? `Video ${id}`;
add.gone = new Set();
/* The fixtures are filed in Archive, except the last, which is unfiled. */
const allMedia = () => {
  const ids = Object.keys(data.contents);
  const fixtures = ids.map((id, i) => ({ id: i + 1, external_id: id, title: add.titles.get(id) ?? data.contents[id].detail.title,
    extent: 120 + i * 60, kind: "video", origin: "link", uri: null, cover: data.contents[id].detail.cover ?? null,
    collection_id: add.filed.has(id) ? add.filed.get(id) : i < ids.length - 1 ? 1 : null, state: "processed", failed: [] }));
  const added = [...add.pending].filter(([, v]) => v < 0).map(([id, v]) => ({ id: -v, external_id: id, title: titleOf(id),
    extent: extentOf(id), kind: "video", origin: "upload", uri: null, collection_id: add.filed.get(id) ?? null,
    state: inRequest(-v) ? "processing" : "unprocessed", failed: [], cover: null }));
  return [...added, ...fixtures].filter((m) => !add.gone.has(m.external_id));
};
const inRequest = (n) => add.requests.some((r) => r.body.content_ids.includes(n));
const extentOf = (id) => add.extent.has(id) ? add.extent.get(id) : 600;
const CATALOGUE = [
  { name: "transcription", stage: "transcribe", implies: [], after: [], paid: false, applies_to: ["video", "audio"] },
  { name: "diarization", stage: "diarize", implies: [], after: [], paid: false, applies_to: ["video", "audio"] },
  { name: "keyframes", stage: "frames", implies: [], after: [], paid: false, applies_to: ["video"] },
  { name: "faces", stage: "detect_faces", implies: [], after: [], paid: false, applies_to: ["video"] },
  { name: "trait_findings", stage: "trait_findings", implies: ["transcription", "diarization", "keyframes"], after: [], paid: true, applies_to: ["video", "audio"] },
];
const readBody = (req, raw = false) => new Promise((ok) => {
  const parts = [];
  req.on("data", (c) => parts.push(c));
  req.on("end", () => { const b = Buffer.concat(parts); ok(raw ? b : b.toString("utf8")); });
});
const json = (res, status, body) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
const server = createServer(async (req, res) => {
  const u = new URL(req.url, "http://x");
  if (u.pathname === "/media/clip.webm") {
    const sig = Number(u.searchParams.get("sig"));
    if (!api.good.has(sig)) { api.media403 += 1; res.writeHead(403, { "content-type": "application/xml" }); res.end("<Error><Code>AccessDenied</Code><Message>Request has expired</Message></Error>"); return; }
    const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? "");
    const from = m ? Number(m[1]) : 0;
    const to = Math.min(m && m[2] ? Number(m[2]) : CLIP.length - 1, from + CHUNK - 1, CLIP.length - 1);
    if (api.slow) await new Promise((r) => setTimeout(r, api.slow));
    res.writeHead(206, { "content-type": "video/webm", "accept-ranges": "bytes", "content-length": String(to - from + 1),
      "content-range": `bytes ${from}-${to}/${CLIP.length}` });
    res.end(CLIP.subarray(from, to + 1));
    return;
  }
  if (u.pathname === "/media/page.html") {
    res.writeHead(200, { "content-type": "text/html" });
    res.end("<!doctype html><title>not a picture</title>");
    return;
  }
  if (u.pathname === "/media/cover.jpg") {
    api.covers.push(u.searchParams.get("of"));
    res.writeHead(200, { "content-type": "image/jpeg", "content-length": String(FRAME.length) });
    res.end(FRAME);
    return;
  }
  if (u.pathname === "/media/page.jpg") {
    api.pages.push(Number(u.searchParams.get("n")));
    res.writeHead(200, { "content-type": "image/jpeg", "content-length": String(FRAME.length) });
    res.end(FRAME);
    return;
  }
  if (u.pathname === "/media/frame.jpg") {
    api.frames.push({ s: Number(u.searchParams.get("s")), token: req.headers["x-promythium-token"] ?? null });
    res.writeHead(200, { "content-type": "image/jpeg", "content-length": String(FRAME.length) });
    res.end(FRAME);
    return;
  }
  const base = `/api/${WS}`;
  if (!u.pathname.startsWith(base)) return json(res, 404, { detail: "Not Found" });
  api.tokens.add(req.headers["x-promythium-token"] ?? "");
  const path = u.pathname.slice(base.length);
  const key = req.headers["x-promythium-token"] ?? "";
  if (path === "/admin/content" && req.method === "POST") {
    const body = JSON.parse(await readBody(req));
    add.calls.push({ path, key, body });
    /* as the service: one media's link says the id it will have; a link to many is refused when one was meant */
    const one = /v=([\w-]{11})/.exec(body.uri);
    if (!one && body.kind === "work") return json(res, 422, { detail: "this link names many media (a channel or a list), not one" });
    add.pending.set(one[1], 2);
    add.sources.set(add.calls.length, one[1]);
    return json(res, 200, { source_id: add.calls.length, external_id: one[1] });
  }
  if (path === "/admin/content/upload" && req.method === "POST") {
    const bytes = (await readBody(req, true)).length;
    const q = Object.fromEntries(u.searchParams);
    add.calls.push({ path, key, q, bytes });
    add.pending.set(q.external_id, 1);
    add.extent.set(q.external_id, q.extent ? Number(q.extent) : null);
    return json(res, 201, { content_id: 900 });
  }
  if (path === "/capabilities") { add.calls.push({ path, key }); return json(res, 200, { capabilities: CATALOGUE }); }
  if (path === "/requests/estimate" && req.method === "POST") {
    const body = JSON.parse(await readBody(req));
    add.estimates.push({ key, body });
    const traits = body.params?.trait_findings?.traits?.length ?? 0;
    if (body.content_ids.some((id) => extentOf(add.byId.get(id)) == null)) {
      return json(res, 200, { capabilities: [{ name: "trait_findings", contents: body.content_ids.length, not_viable: 0,
        paid: true, units: null, unit: "stretch", usd: null }], usd: 0, unpriced: [], unknown: ["trait_findings"] });
    }
    return json(res, 200, { capabilities: [
      { name: "transcription", contents: 1, not_viable: 0, paid: false },
      { name: "trait_findings", contents: body.content_ids.length, not_viable: 0, paid: true,
        units: 20 * traits * body.content_ids.length, unit: "stretch", usd: 0.05 * traits * body.content_ids.length }],
      usd: 0.05 * traits * body.content_ids.length, unpriced: [] });
  }
  if (path === "/requests" && req.method === "POST") {
    add.requests.push({ key, body: JSON.parse(await readBody(req)) });
    return json(res, 201, { request_id: 77 });
  }
  if (path === "/requests/77") {
    add.polls += 1;
    const state = add.polls > 1 ? "done" : "pending";
    const r = add.requests.at(-1)?.body ?? { content_ids: [] };
    return json(res, 200, { id: 77, capabilities: r.capabilities, created_at: "2026-10-08 12:00:00",
      progress: { units: 1, satisfied: state === "done" ? 1 : 0, complete: state === "done" },
      works: r.content_ids.map((id) => ({ id, external_id: add.byId.get(id) ?? String(id), title: `Video ${add.byId.get(id)}`,
        capabilities: { transcription: "done", trait_findings: state } })) });
  }
  /* gone from the service: the app keeps its traits, and a write here is a failed check */
  if (path === "/admin/traits") {
    add.traitPuts.push({ key, method: req.method });
    return json(res, 404, { detail: "Not Found" });
  }
  const fresh = /^\/content\/([^/]+)$/.exec(path);
  if (fresh && add.pending.has(decodeURIComponent(fresh[1]))) {
    const id = decodeURIComponent(fresh[1]);
    const left = add.pending.get(id);
    if (left > 0) { add.pending.set(id, left - 1); return json(res, 404, { detail: "Not Found" }); }
    const n = 500 + add.byId.size;
    add.byId.set(n, id);
    add.pending.set(id, -n);
    return json(res, 200, { id: n, external_id: id, title: titleOf(id), extent: extentOf(id) });
  }
  if (fresh && add.pending.get(decodeURIComponent(fresh[1])) < 0) {
    const id = decodeURIComponent(fresh[1]);
    return json(res, 200, { id: -add.pending.get(id), external_id: id, title: titleOf(id), extent: extentOf(id) });
  }
  if (path === "/media" && req.method === "GET") {
    const all = allMedia();
    const want = u.searchParams.get("collection");
    const media = want === null ? all : all.filter((m) => m.collection_id === (want === "none" ? null : Number(want)));
    const links = [...add.sources].filter(([, id]) => (add.pending.get(id) ?? 0) > 0)
      .map(([sid, id]) => ({ source_id: sid, uri: `https://www.youtube.com/watch?v=${id}`, external_id: id, state: "reading", error: null }));
    return json(res, 200, { count: media.length, links, media });
  }
  if (path === "/collections" && req.method === "GET") {
    const all = allMedia();
    return json(res, 200, { unfiled: all.filter((m) => m.collection_id === null).length,
      collections: [...add.collections].map(([id, title]) => {
        const held = all.filter((m) => m.collection_id === id).sort((a, b) => b.id - a.id);
        return { id, title, kind: "team", count: held.length,
          cover: held.slice(0, 4).map((m) => ({ external_id: m.external_id, kind: m.kind, origin: m.origin, cover: m.cover ?? null })) };
      }) });
  }
  if (path === "/collections" && req.method === "POST") {
    const body = JSON.parse(await readBody(req));
    const id = add.nextCollection++;
    add.collections.set(id, body.title);
    add.collectionCalls.push({ what: "create", id, title: body.title, key });
    return json(res, 201, { id, title: body.title });
  }
  const coll = /^\/collections\/(\d+)$/.exec(path);
  if (coll && add.collections.has(Number(coll[1]))) {
    const id = Number(coll[1]);
    if (req.method === "PATCH") {
      const body = JSON.parse(await readBody(req));
      add.collections.set(id, body.title);
      add.collectionCalls.push({ what: "rename", id, title: body.title, key });
      return json(res, 200, { id, title: body.title });
    }
    if (req.method === "DELETE") {
      add.collections.delete(id);
      for (const [ext, c] of add.filed) if (c === id) add.filed.set(ext, null);
      add.collectionCalls.push({ what: "delete", id, key });
      return json(res, 200, { deleted: id });
    }
  }
  const one = /^\/media\/([^/]+)(\/processing)?$/.exec(path);
  if (one) {
    const id = decodeURIComponent(one[1]);
    if (one[2]) return json(res, 200, { external_id: id, capabilities: { transcription: "done", diarization: "done",
      keyframes: "done", faces: "never", trait_findings: "done" } });
    if (req.method === "PATCH") {
      const body = JSON.parse(await readBody(req));
      if ("title" in body) { add.renames.push({ id, title: body.title, key }); add.titles.set(id, body.title); }
      if ("collection_id" in body) { add.filings.push({ id, to: body.collection_id, key }); add.filed.set(id, body.collection_id); }
      return json(res, 200, { external_id: id, title: titleOf(id), collection_id: add.filed.get(id) ?? null });
    }
    if (req.method === "DELETE") {
      add.deletes.push({ what: "media", id, key });
      add.pending.delete(id);
      add.gone.add(id);
      return json(res, 200, { deleted: id });
    }
  }
  const link = /^\/links\/(\d+)$/.exec(path);
  if (link && req.method === "DELETE") {
    const sid = Number(link[1]);
    add.deletes.push({ what: "link", id: add.sources.get(sid), key });
    add.pending.delete(add.sources.get(sid));
    add.sources.delete(sid);
    return json(res, 200, { deleted: sid });
  }
  if (path === "/traits") return json(res, 200, data.traits);
  if (path === "/moment_traits/counts") {
    const ids = (u.searchParams.get("ids") ?? "").split(",").filter(Boolean);
    add.momentReads.push(`counts:${ids.length}`);
    const media = {};
    for (const i of ids) {
      const m = data.contents[i]?.moments;
      if (!m) continue;
      const counts = {};
      for (const x of m.moments ?? []) counts[x.trait] = (counts[x.trait] ?? 0) + 1;
      media[i] = { status: m.status, traits: m.traits ?? [], counts };
    }
    return json(res, 200, { media });
  }
  const fr = /^\/frame\/([^/]+)\/(\d+)$/.exec(path);
  if (fr) {
    if (!data.contents[decodeURIComponent(fr[1])]) return json(res, 404, { detail: "Not Found" });
    res.writeHead(302, { location: `http://127.0.0.1:${PORT_API}/media/frame.jpg?s=${fr[2]}` });
    res.end();
    return;
  }
  const pg = /^\/content\/([^/]+)\/pages\/(\d+)$/.exec(path);
  if (pg) {
    const d = DOCS[decodeURIComponent(pg[1])];
    if (!d?.detail.pages || Number(pg[2]) < 1 || Number(pg[2]) > d.detail.pages.count) return json(res, 404, { detail: "no such page" });
    res.writeHead(302, { location: `http://127.0.0.1:${PORT_API}/media/page.jpg?n=${pg[2]}` });
    res.end();
    return;
  }
  const hit = /^\/content\/([^/]+)(\/recording\/file|\/[a-z_]+)?$/.exec(path);
  const c = hit && (data.contents[decodeURIComponent(hit[1])] ?? ({ [SOUND_ID]: SOUND, [KEPT_ID]: KEPT, ...DOCS })[decodeURIComponent(hit[1])] ?? null);
  if (!c) return json(res, 404, { detail: "Not Found" });
  const id = c.detail.external_id;
  switch (hit[2] ?? "") {
    case "": return json(res, 200, c.detail);
    case "/presence": return json(res, 200, { external_id: id, extent: 120, heard: data.heard });
    case "/moment_traits":
    case "/findings":
      if (api.findingsDown) return json(res, 503, { detail: "not answering" });
      add.momentReads.push(id); return json(res, 200, c.moments);
    case "/text": api.texts += 1; return c.text ? json(res, 200, { external_id: id, ...c.text }) : json(res, 404, { detail: "this content's text has not been read" });
    case "/waveform": {
      if (!c.peaks) return json(res, 404, { detail: "no waveform for this content" });
      api.waveforms.push(id);
      res.writeHead(200, { "content-type": "application/octet-stream", "content-length": String(c.peaks.length) });
      res.end(c.peaks);
      return;
    }
    case "/find": {
      const q = (u.searchParams.get("q") ?? "").toLowerCase();
      const hits = data.lines.filter((l) => l.text.toLowerCase().includes(q))
        .map((l) => ({ t: l.t, at: "", who: l.who, text: l.text, ref: `${id}@${l.t}` }));
      return json(res, 200, { external_id: id, query: q, count: hits.length, hits });
    }
    case "/transcript": {
      const start = Number(u.searchParams.get("start")), window = Number(u.searchParams.get("window"));
      if (api.txSlow) await new Promise((r) => setTimeout(r, api.txSlow));
      return json(res, 200, { external_id: id, start, window, lines: (c.lines ?? data.lines).filter((l) => l.t >= start && l.t < start + window) });
    }
    case "/recording/file": {
      if (!c.recording || !api.onDisk) return json(res, 404, { detail: "no stored video" });
      const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? "");
      const from = m ? Number(m[1]) : 0, to = Math.min(m && m[2] ? Number(m[2]) : CLIP.length - 1, from + CHUNK - 1, CLIP.length - 1);
      api.disk.push({ range: req.headers.range ?? null, token: req.headers["x-promythium-token"] ?? null });
      res.writeHead(206, { "content-type": "video/webm", "accept-ranges": "bytes", "content-length": String(to - from + 1),
        "content-range": `bytes ${from}-${to}/${CLIP.length}` });
      return void res.end(CLIP.subarray(from, to + 1));
    }
    case "/recording": {
      if (!c.recording) return json(res, 404, { detail: `no stored video for this content: ${id}` });
      api.asked += 1;
      if (api.down || api.asked > api.downAfter) return json(res, 503, { detail: "The store is not answering." });
      api.sig += 1;
      if (api.stale > 0) api.stale -= 1; else api.good.add(api.sig);
      if (api.onDisk) return json(res, 200, { external_id: id, url: `/api/${WS}/content/${id}/recording/file`, expires_in: 21600, content_type: "video/webm" });
      return json(res, 200, { external_id: id, url: `${MEDIA_HOST}/${WS}/clip.webm?X-Amz-Expires=21600&sig=${api.sig}`,
        expires_in: 21600, content_type: c.recordingType ?? "video/webm" });
    }
    default: return json(res, 404, { detail: "Not Found" });
  }
});
await new Promise((ok) => server.listen(PORT_API, "127.0.0.1", ok));

/* an app left on the port by a crashed run would be tested in place of this build */
try {
  await fetch(`http://localhost:${PORT_SITE}/robots.txt`, { signal: AbortSignal.timeout(1000) });
  server.close();
  console.log(`  FAIL port ${PORT_SITE} is taken: an app from an earlier run is still up; stop it first`);
  process.exit(1);
} catch { /* free, as it should be */ }

/* the rundown's database: a schema of its own on the test Postgres, dropped afterwards */
if (!process.env.SHOWDONE_TEST_DATABASE_URL) {
  console.error("SHOWDONE_TEST_DATABASE_URL is not set: name a Postgres these checks can create and drop a schema in");
  process.exit(2);
}
const DB_URL = process.env.SHOWDONE_TEST_DATABASE_URL;
const DB_SCHEMA = `app_browser_${process.pid}`;
const dbAdmin = new pg.Client({ connectionString: DB_URL });
try { await dbAdmin.connect(); } catch (e) {
  server.close(); console.log(`  FAIL no Postgres for the rundown: ${e.message}. Set SHOWDONE_TEST_DATABASE_URL.`); process.exit(1);
}
await dbAdmin.query(`CREATE SCHEMA "${DB_SCHEMA}"`);
const APP_DB = `${DB_URL}${DB_URL.includes("?") ? "&" : "?"}options=${encodeURIComponent(`-c search_path=${DB_SCHEMA}`)}`;

/* its own build, apart from the `.next` a `next dev` may be using beside it */
const DIST = ".next-test";
if (!existsSync(join(APP, DIST, "BUILD_ID"))) { server.close(); console.log("  FAIL no build: run `npm run build:test` first"); process.exit(1); }
rmSync(join(APP, DIST, "cache", "fetch-cache"), { recursive: true, force: true });
const site = spawn(process.execPath,
  [join(APP, "node_modules", "next", "dist", "bin", "next"), "start", "-p", String(PORT_SITE)],
  { cwd: APP, stdio: "ignore", detached: true,
    /* set, so nothing from .env.local (the real API and token) applies */
    env: { ...process.env, SHOWDONE_API: `http://127.0.0.1:${PORT_API}`, SHOWDONE_WORKSPACE: WS, SHOWDONE_TOKEN: TOKEN,
           SHOWDONE_WRITE_KEY: WRITE_KEY, APP_NAME: APP_NAME, SHOWDONE_DATABASE_URL: APP_DB, SHOWDONE_PASSWORD: PASSWORD,
           SHOWDONE_MEDIA_ORIGIN: MEDIA_HOST, NEXT_DIST_DIR: DIST, NEXT_TELEMETRY_DISABLED: "1" } });
const stop = () => { server.close(); try { process.kill(-site.pid, "SIGTERM"); } catch { site.kill("SIGTERM"); } };
let up = false;
for (const t0 = Date.now(); Date.now() - t0 < 60000;) {
  try { const r = await fetch(`http://localhost:${PORT_SITE}/robots.txt`); if (r.status < 500) { up = true; break; } } catch { /* not yet */ }
  await new Promise((r) => setTimeout(r, 400));
}
if (!up) { stop(); console.log("  FAIL the app did not come up"); process.exit(1); }

/* signed in once, as a teammate would be: every context and request below carries it */
const SITE = `http://localhost:${PORT_SITE}`;
const signIn = (pw, next = "/") => fetch(`${SITE}/api/login`, { method: "POST", redirect: "manual",
  headers: { origin: SITE, "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ password: pw, next }) });
const SESSION = /session=([^;]+)/.exec((await signIn(PASSWORD)).headers.get("set-cookie") ?? "")?.[1] ?? "";
if (!SESSION) { stop(); console.log("  FAIL could not sign in with the shared password"); process.exit(1); }
const SIGNED = { cookie: `session=${SESSION}` };
async function signedContext(opts) {
  const ctx = await b.newContext(opts);
  await ctx.addCookies([{ name: "session", value: SESSION, url: SITE }]);
  return ctx;
}

/* this workstation has no system NSS or ALSA; the libraries Chromium needs
   were unpacked under ~/.cache/pwlibs, and are used when they are there */
const LIBS = `${process.env.HOME}/.cache/pwlibs/root/usr/lib/x86_64-linux-gnu`;
/* SHOWDONE_CHECKS=sound,layout runs only those sections, to iterate on one
   part quickly. A section may lean on what ran before it, so a filtered run
   is never the gate: the full run is. */
const SECTIONS = ["start", "player", "sound", "document", "playback", "layout", "review", "bookmarks", "library", "traits"];
const ONLY = (process.env.SHOWDONE_CHECKS ?? "").split(",").map((x) => x.trim()).filter(Boolean);
const unknown = ONLY.filter((x) => !SECTIONS.includes(x));
if (unknown.length) { console.error(`SHOWDONE_CHECKS names no section ${unknown.join(", ")}: ${SECTIONS.join(", ")}`); process.exit(2); }
const on = (name) => !ONLY.length || ONLY.includes(name);
if (ONLY.length) console.log(`only ${ONLY.join(", ")}: not the gate, the full run is`);

const b = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined,
  env: existsSync(LIBS) ? { ...process.env, LD_LIBRARY_PATH: [LIBS, process.env.LD_LIBRARY_PATH].filter(Boolean).join(":") } : process.env,
}).catch((e) => { stop(); throw e; });

async function open(path, viewport = { width: 1400, height: 900 }) {
  const ctx = await signedContext({ viewport });
  await ctx.route(`${MEDIA_HOST}/**`, async (route) => {
    const u = new URL(route.request().url());
    /* a page closed while its media still streams leaves this fetch with nowhere to go */
    try {
      const r = await route.fetch({ url: `http://127.0.0.1:${PORT_API}/media/clip.webm${u.search}` });
      await route.fulfill({ response: r });
    } catch (err) {
      if (!/browser context|closed/i.test(String(err?.message ?? err))) throw err;
    }
  });
  await ctx.route(/youtube-nocookie\.com/, (route) =>
    route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>embed</title>" }));
  const p = await ctx.newPage();
  await p.goto(`http://localhost:${PORT_SITE}${path}`, { waitUntil: "load", timeout: 60000 });
  return p;
}
const V = (p) => p.evaluate(() => {
  const v = document.querySelector(".player video");
  return v && { t: v.currentTime, paused: v.paused, rate: v.playbackRate, muted: v.muted, ready: v.readyState, src: v.currentSrc || v.src };
});
const near = (a, b, tol = 0.35) => Math.abs(a - b) <= tol;
/* a wait that runs out is a failed check below, not a crash here */
const metadata = (p) => p.waitForFunction(() => (document.querySelector(".player video")?.readyState ?? 0) >= 1, null, { timeout: 15000 }).catch(() => {});
const pause = async (p) => { await p.evaluate(() => document.querySelector(".player video").pause()); await p.waitForTimeout(150); };
const settled = (p) => p.waitForFunction(() => { const v = document.querySelector(".player video"); return v && !v.seeking; }, null, { timeout: 10000 }).catch(() => {});
const readout = (p) => p.locator(".pbar .ptime").textContent();
const ylink = (p) => p.evaluate(() => { const a = document.querySelector(".pbar .ylink"); return a && { text: a.textContent.trim(), href: a.getAttribute("href") }; });

const T = (t) => `"${DB_SCHEMA}".${t}`;
const dbOne = async (sql) => (await dbAdmin.query(sql)).rows[0];
/* the app's traits, in its own table: read, and replaced, the way the tests change them */
const traitRows = async () => (await dbAdmin.query(
  `SELECT slug, name, short, color, definition FROM ${T("trait")} WHERE workspace = $1 ORDER BY created_at, id`, [WS])).rows;
const setTraits = async (list) => {
  await dbAdmin.query(`DELETE FROM ${T("trait")} WHERE workspace = $1`, [WS]);
  for (const t of list) {
    await dbAdmin.query(`INSERT INTO ${T("trait")} (workspace, slug, name, short, color, definition) VALUES ($1, $2, $3, $4, $5, $6)`,
      [WS, t.slug, t.name, t.short ?? t.name, t.color, t.definition ?? ""]);
  }
  await dbAdmin.query(`INSERT INTO ${T("imported")} (workspace, what) VALUES ($1, 'traits') ON CONFLICT DO NOTHING`, [WS]);
};

try {
  /* the app makes its tables on first use: every section reads them, whichever runs first */
  await fetch(`http://localhost:${PORT_SITE}/api/bookmarks?counts=1`, { headers: SIGNED }).catch(() => {});
  /* ...and brings the service's old trait list in once, which every section with traits starts from */
  await fetch(`http://localhost:${PORT_SITE}/traits`, { headers: SIGNED }).catch(() => {});
  for (let t = 0; t < 100 && !(await dbOne(`SELECT to_regclass('${DB_SCHEMA}.trait') AS t`)).t; t++) await new Promise((r) => setTimeout(r, 100));
  if (on("start")) {
  /* The name a person sees is the deployment's: none is built in. */
  {
    const p = await open("/bookmarks");
    for (let t = 0; t < 50 && !(await dbOne(`SELECT to_regclass('${DB_SCHEMA}.bookmark') AS t`)).t; t++) await new Promise((r) => setTimeout(r, 100));
    check("the top bar and the tab carry the name from APP_NAME", [(await p.locator(".top .brand").textContent()).trim(), await p.title()],
      [APP_NAME, `Bookmarks · ${APP_NAME}`]);
    await p.context().close();
  }

  {
    /* the way in: nothing without the shared password */
    const out = await b.newContext();
    const g = await out.newPage();
    await g.goto(`${SITE}/v/clipvideo01?t=20`, { waitUntil: "load" });
    check("signed out, a page sends you to sign in, remembering where you were going",
      [new URL(g.url()).pathname, new URL(g.url()).searchParams.get("next"), await g.locator("#login-password").count()], ["/login", "/v/clipvideo01?t=20", 1]);
    check("signed out, the app's routes answer nothing but that",
      [(await fetch(`${SITE}/api/bookmarks?counts=1`)).status, (await fetch(`${SITE}/api/waveform/${SOUND_ID}`)).status,
       (await fetch(`${SITE}/api/add/upload?name=x.mp3`, { method: "POST", headers: { origin: SITE }, body: "x" })).status],
      [401, 401, 401]);
    await g.fill("#login-password", "not it");
    await g.click("button:has-text('Sign in')");
    check("a wrong password says so, and lets you try again", [new URL(g.url()).pathname, (await g.locator(".login-said").textContent()).trim()],
      ["/login", "That is not the password."]);
    await g.fill("#login-password", PASSWORD);
    await g.click("button:has-text('Sign in')");
    await g.waitForURL((u) => u.pathname !== "/login" && !u.pathname.startsWith("/api/"), { timeout: 15000 }).catch(() => {});
    check("the password lets you in, where you were going", new URL(g.url()).pathname + new URL(g.url()).search, "/v/clipvideo01?t=20");
    await g.click(".signout button");
    await g.waitForURL((u) => u.pathname === "/login", { timeout: 15000 }).catch(() => {});
    await g.goto(`${SITE}/`, { waitUntil: "load" });
    check("signing out signs you out", new URL(g.url()).pathname, "/login");
    await out.close();
    const away = await signIn(PASSWORD, "//evil.example/x");
    check("signing in never sends you to another site", away.headers.get("location"), `${SITE}/`);
    const forged = await fetch(`${SITE}/api/bookmarks?counts=1`, { headers: { cookie: `session=${SESSION.replace(/.$/, (c) => (c === "0" ? "1" : "0"))}` } });
    check("a session that was not signed by the password is none", forged.status, 401);
    const tryAs = (pw) => fetch(`${SITE}/api/login`, { method: "POST", redirect: "manual",
      headers: { origin: SITE, "content-type": "application/x-www-form-urlencoded", "x-forwarded-for": "203.0.113.9" },
      body: new URLSearchParams({ password: pw, next: "/" }) });
    for (let i = 0; i < 10; i++) await tryAs("guess " + i);
    const held = await tryAs(PASSWORD);
    check("ten wrong tries from one address, and even the right password waits; another address is not held",
      [new URL(held.headers.get("location")).searchParams.get("wait"), /session=/.test(held.headers.get("set-cookie") ?? ""),
       /session=/.test((await signIn(PASSWORD)).headers.get("set-cookie") ?? "")], ["1", false, true]);
  }

  check("a write from another site is refused, and so is one that says nothing of where it comes from",
    [(await fetch(`http://localhost:${PORT_SITE}/api/bookmarks`, { method: "POST", headers: { origin: "https://evil.example", "content-type": "text/plain" },
       body: JSON.stringify({ ops: [{ op: "docket.create", key: "docket:pwned", title: "pwned" }] }) })).status,
     (await fetch(`http://localhost:${PORT_SITE}/api/add`, { method: "POST", body: "{}" })).status,
     (await dbOne(`SELECT COUNT(*)::int AS n FROM ${T("docket")} WHERE title = 'pwned'`)).n],
    [403, 403, 0]);
  }

  if (on("player")) {
  {
    const p = await open("/v/clipvideo01");
    await metadata(p);
    const what = await p.evaluate(() => ({
      video: document.querySelectorAll(".player video").length,
      iframe: document.querySelectorAll(".player iframe").length,
      own: !!document.querySelector(".player .screen.own"),
    }));
    check("with a recording, the page plays it in its own <video>, no YouTube frame", what, { video: 1, iframe: 0, own: true });
    const v = await V(p);
    check("the <video> plays the signed link the API handed out", v.src.startsWith(`${MEDIA_HOST}/${WS}/clip.webm?`), true);
    check("the API was read with the app's token, from the server", [...api.tokens], [TOKEN]);
    check("it opens on the strongest moment, paused", [v.t, v.paused], [20, true]);
    check("the readout says where and how long", await readout(p), "0:20 / 2:00");
    check("the clip's own length reached the player", await p.locator(".pbar .seekbar").getAttribute("aria-valuemax"), "120");
    await p.context().close();

    const e = await open("/v/embedonly01");
    await e.waitForSelector(".player .play-big", { timeout: 10000 }).catch(() => {});
    const before = await e.evaluate(() => ({ video: document.querySelectorAll(".player video").length, poster: !!document.querySelector(".player .play-big") }));
    if (before.poster) await e.click(".player .play-big");
    await e.waitForSelector(".player iframe", { timeout: 10000 }).catch(() => {});
    const frame = await e.evaluate(() => document.querySelector(".player iframe")?.getAttribute("src") ?? "");
    check("without one, no <video>: the YouTube poster, then its embed", [before, /^https:\/\/www\.youtube-nocookie\.com\/embed\/embedonly01\?/.test(frame)],
      [{ video: 0, poster: true }, true]);
    check("and no 'Open on YouTube' link beside the embed", await ylink(e), null);
    await e.context().close();

    const o = await open("/v/storedonly01");
    await metadata(o);
    check("a media not on YouTube plays in our <video>, and its link opens its own host at the second, by the service's pattern",
      [await o.locator(".player video").count(), await ylink(o)],
      [1, { text: "Open on Example at 0:20", href: "https://example.org/watch/storedonly01?at=20" }]);
    check("and can be skimmed", await o.locator("button.skim").isEnabled(), true);
    check("a media with a picture shows the picture, not a waveform", await o.locator(".screen.sound, .waveform").count(), 0);
    await o.context().close();
    /* a video whose picture was let go after its frames were cut is stored as sound, and is still a video */
    const k = await open(`/v/${KEPT_ID}`);
    await metadata(k);
    check("a video kept as its audio stays a video: no waveform", await k.locator(".screen.sound, .waveform").count(), 0);
    await k.context().close();
  }
  }

  if (on("sound")) {
  {
    /* sound alone: its waveform where a picture would be, the transcript beside it as with a picture */
    /* made by the app and kept: here as one it made before, since the fake store is out of ffmpeg's reach */
    await dbAdmin.query(`INSERT INTO ${T("waveform")} (workspace, external_id, per_s, peaks) VALUES ($1, $2, 10, $3)
                         ON CONFLICT (workspace, external_id) DO UPDATE SET peaks = $3`, [WS, SOUND_ID, SOUND.peaks]);
    const s = await open(`/v/${SOUND_ID}`, { width: 1600, height: 900 });
    await metadata(s);
    await s.waitForSelector('.waveform[data-made="yes"]', { timeout: 10000 }).catch(() => {});
    check("sound alone: the waveform stands where a picture would, drawn from the one the app keeps, never the service's, and the media plays unseen",
      [await s.locator(".player .screen.sound .waveform canvas").count(), await s.locator('.waveform[data-made="yes"]').count(),
       api.waveforms.length, await s.locator(".player video").evaluate((v) => getComputedStyle(v).display)],
      [1, 1, 0, "none"]);
    check("sound alone: the transcript sits beside the sound as it does beside a picture, and no picture size is offered",
      [await s.locator(".review-main.beside").count(), await s.locator(".review-main .transcript").count(), await s.locator(".vhandle:not(.tl-handle)").count()],
      [1, 1, 0]);
    const drawn = await s.locator(".waveform canvas").evaluate((c) => {
      const g = c.getContext("2d"), w = c.width, h = c.height;
      const tall = (x) => { let n = 0; for (let y = 0; y < h; y++) if (g.getImageData(x, y, 1, 1).data[3] > 0) n++; return n; };
      return tall(Math.round(w * 0.2)) > tall(Math.round(w * 0.8));
    });
    check("sound alone: the drawing follows the loudness, taller where it is loud", drawn, true);
    const wb = await s.locator(".waveform").boundingBox();
    await s.mouse.click(wb.x + wb.width / 2, wb.y + wb.height / 2);
    await s.waitForFunction(() => Math.abs(Number(document.querySelector(".waveform")?.getAttribute("aria-valuenow")) - 59) <= 2, null, { timeout: 10000 }).catch(() => {});
    check("sound alone: a click on the waveform goes there", Math.abs(Number(await s.locator(".waveform").getAttribute("aria-valuenow")) - 59) <= 2, true);
    const shown = async () => [Number(await s.locator(".waveform").getAttribute("data-from")), Number(await s.locator(".waveform").getAttribute("data-to")),
                               await s.locator(".waveform-span").textContent()];
    const zoomIn = s.locator('.waveform-zoom button[aria-label="Zoom in"]'), zoomOut = s.locator('.waveform-zoom button[aria-label="Zoom out"]');
    await zoomIn.click();
    const [inFrom, inTo, inName] = await shown();
    const now = Number(await s.locator(".waveform").getAttribute("aria-valuenow"));
    check("sound alone: zooming in shows a minute centred on the playhead", [inTo - inFrom, inName, Math.abs((inFrom + inTo) / 2 - now) <= 1], [60, "1 min", true]);
    for (let i = 0; i < 6; i++) if (await zoomOut.isEnabled()) await zoomOut.click();
    const before = (await shown())[2];
    await s.locator(".waveform").hover();
    await s.mouse.wheel(0, -120);
    check("sound alone: scrolling over the strip zooms it, without ctrl", [before, (await shown())[2]], ["Whole", "30 min"]);
    await s.mouse.wheel(0, 120);
    const whole = Number(await s.locator(".waveform").getAttribute("aria-valuemax"));
    check("sound alone: zooming out ends at the whole media", [await shown(), await zoomOut.isDisabled()], [[0, whole, "Whole"], true]);
    const sb = await s.locator(".seekbar").boundingBox();
    await s.mouse.move(sb.x + sb.width * 0.4, sb.y + sb.height / 2);
    await s.waitForTimeout(150);
    check("sound alone: hovering the bar names the time and asks for no frame, since there are none",
      [await s.locator(".seek-preview-time").count(), await s.locator(".seek-preview img").count()], [1, 0]);
    check("review: a labelled player button lays out in a row, its icon showing beside its word, and no Bookmarks button in the header",
      await s.evaluate(() => {
        const clip = document.querySelector('.pbar button[aria-label="Adjust the clip"]');
        return [getComputedStyle(clip).flexDirection, clip.querySelector("svg").getBoundingClientRect().height > 0,
                document.querySelectorAll('.head.slim a[href="/bookmarks"]').length];
      }), ["row", true, 0]);
    await shot(s, "review-sound");
    await s.context().close();
  }
  }

  if (on("document")) {
  {
    const d = await open(`/v/${DOC_ID}`);
    await d.waitForSelector(".doc-page .pbox", { timeout: 15000 }).catch(() => {});
    check("a document: its pages in a strip, the first page read with its passages over it, and no player",
      [await d.locator(".page-strip li").count(), await d.locator(".doc-page img").getAttribute("src"),
       await d.locator(".doc-page .pbox").count(), await d.locator(".player").count(),
       await d.locator('.page-strip button[aria-current="page"]').getAttribute("aria-label")],
      [3, `/api/page/${DOC_ID}/1`, 3, 0, "Page 1"]);
    check("a page's picture reaches the browser through the app, from the service's redirect",
      await d.locator(".doc-page img").evaluate((i) => i.complete && i.naturalWidth > 0), true);
    check("it reads as pages or as text", await d.locator('.seg[aria-label="Read as"] button').allTextContents(), ["Page", "Text"]);
    await shot(d, "document-page");
    const fitted = async () => d.evaluate(() => {
      const f = document.querySelector(".doc-page").getBoundingClientRect(), r = document.querySelector(".reader-pane");
      return { inWindow: f.bottom <= r.getBoundingClientRect().bottom + 1, fullWidth: Math.abs(f.width - r.clientWidth) < 2 };
    });
    /* the window is the frame: only the columns scroll, each on its own */
    const framed = async () => d.evaluate(() => ({
      page: document.scrollingElement.scrollHeight <= window.innerHeight,
      reader: (({ scrollHeight, clientHeight }) => scrollHeight > clientHeight)(document.querySelector(".reader-pane")),
      columns: [".page-strip", ".reader", ".doc-moments"].map((q) => document.querySelector(q))
        .filter(Boolean).every((e) => e.getBoundingClientRect().bottom <= window.innerHeight),
    }));
    const asPage = await fitted(), framedPage = await framed();
    await d.click('.seg[aria-label="Fit"] button:has-text("Fit width")');
    check("a page fits the window whole, or the column's width for small print",
      [asPage, await fitted()], [{ inWindow: true, fullWidth: false }, { inWindow: false, fullWidth: true }]);
    check("the page never scrolls the window; a page wider than the window scrolls in the reader alone",
      [framedPage, await framed()], [{ page: true, reader: false, columns: true }, { page: true, reader: true, columns: true }]);
    await d.click('.seg[aria-label="Fit"] button:has-text("Fit page")');
    await d.locator('.doc-page .pbox').nth(1).click();
    check("a passage picked on the page is shown in full, all of its lines marked, and the address says where it is",
      [await d.locator(".doc-page .pbox.on").count(), (await d.locator(".picked p").textContent()).trim(), new URL(d.url()).search],
      [2, "First line\ngoes on", "?p=1&at=0"]);
    await d.click('button:has-text("Next page")');
    await d.keyboard.press("ArrowRight");
    check("the next page by button, then by the arrow key; the third is turned, and says it was read from its picture",
      [await d.locator(".doc-page img").getAttribute("src"), await d.locator('.page-strip button[aria-current="page"]').getAttribute("aria-label"),
       await d.locator(".doc-page").evaluate((f) => getComputedStyle(f).aspectRatio), await d.locator(".page-bar .note").textContent()],
      [`/api/page/${DOC_ID}/3`, "Page 3", "792 / 612", "Read from the picture: the text may have errors"]);
    await d.keyboard.press("ArrowRight");
    check("there is no page after the last", await d.locator(".doc-page img").getAttribute("src"), `/api/page/${DOC_ID}/3`);
    await d.click('.page-strip button[aria-label="Page 2"]');
    await d.locator(".doc-page .pbox").first().click();
    await d.click('.seg button:has-text("Text")');
    check("the text view: each page marked, the passage picked on the page picked here too",
      [await d.locator(".page-mark").allTextContents(), (await d.locator(".dpass.on p").textContent()).trim(), new URL(d.url()).search],
      [["p. 1", "p. 2", "p. 3"], "On the second page", "?view=text&at=35"]);
    await shot(d, "document-text");
    await d.locator(".dpass p", { hasText: "A new passage" }).click();
    await d.click('.dpass.on button:has-text("See it on p. 1")');
    check("a passage picked in the text is shown on its page",
      [await d.locator(".doc-page img").getAttribute("src"), await d.locator(".doc-page .pbox.on").count(), new URL(d.url()).search],
      [`/api/page/${DOC_ID}/1`, 1, "?p=1&at=20"]);
    await d.context().close();
  }
  {
    /* moments by trait: listed, along the pages, on the strip, and on the passages */
    const d = await open(`/v/${DOC_ID}`);
    await d.waitForSelector(".doc-page .pbox", { timeout: 15000 }).catch(() => {});
    check("a document's findings, in reading order, in the panel every review has: each citing its page, with no signals row",
      await d.$$eval(".doc-moments li.moment", (els) => els.map((e) => [e.querySelector(".moment-top .mono").textContent,
        e.querySelector(".moment-top .trait").textContent, e.querySelector(".moment-why").textContent,
        e.querySelector(".pips").getAttribute("aria-label"), !!e.querySelector(".signals")])),
      [["p. 1", "Dramatic", "It opens hard.", "Heat 4 of 5", false], ["p. 3", "Wry", "A dry aside.", "Heat 3 of 5", false]]);
    check("its head and filter are the video's", [await d.locator(".doc-moments #mo-h").textContent(),
      await d.locator('.doc-moments [aria-label="Traits"] .chip').count(), await d.locator(".doc-moments .close").count()], ["Findings", 3, 0]);
    check("a lane per trait along the pages, hot where its moments are, and dots on those pages in the strip",
      [await d.locator(".doc-lane").count(), await d.locator(".doc-lane").first().locator(".doc-cell").count(),
       await d.locator('.doc-cell[aria-label="Dramatic conversation, page 1, heat 4"]').count(),
       await d.locator('.page-strip li').nth(0).locator(".strip-dots i").count(),
       await d.locator('.page-strip li').nth(1).locator(".strip-dots").count()],
      [2, 3, 1, 1, 0]);
    check("a passage carrying a moment is tinted on its page", await d.locator(".doc-page .pbox.carries").count(), 2);
    await shot(d, "document-moments");
    await d.locator(".doc-moments .moment-pick", { hasText: "A dry aside." }).click();
    check("a moment opens its page with its passage picked, and says what it is",
      [await d.locator(".doc-page img").getAttribute("src"), await d.locator(".doc-page .pbox.on").count(),
       (await d.locator(".picked .doc-why").textContent()).trim(), new URL(d.url()).search],
      [`/api/page/${DOC_ID}/3`, 1, "A dry aside.", "?p=3&at=54"]);
    check("the picked finding offers its link at its page, and Not it",
      [await d.locator(".doc-moments li.moment.on .moment-why").textContent(),
       await d.locator(".doc-moments li.moment.on .moment-actions button").allTextContents()],
      ["A dry aside.", ["Copy link at p. 3", "Not it"]]);
    await d.click('.doc-moments li.moment.on button:has-text("Not it")');
    for (let t = 0; t < 50 && await d.locator(".doc-moments li.moment").count() > 1; t++) await d.waitForTimeout(100);
    check("a finding set aside leaves the list, its lane, its page's dot and its passage's tint, and can be shown again",
      [await d.locator(".doc-moments li.moment").count(), await d.locator('.doc-cell[aria-label="Wry on screen, page 3, heat 3"]').count(),
       await d.locator('.page-strip li').nth(2).locator(".strip-dots").count(), await d.locator(".doc-page .pbox.carries").count(),
       await d.locator(".doc-moments .sortbar button").textContent()],
      [1, 0, 0, 0, "1 set aside · show"]);
    await d.click(".doc-moments .sortbar button");
    for (let t = 0; t < 50 && await d.locator(".doc-moments li.moment").count() < 2; t++) await d.waitForTimeout(100);
    check("shown again", await d.locator(".doc-moments li.moment").count(), 2);
    await d.click('.doc-moments [aria-label="Traits"] .chip:has-text("Dramatic")');
    check("one trait at a time", await d.locator(".doc-moments li.moment").count(), 1);
    await d.click('.seg[aria-label="Read as"] button:has-text("Text")');
    check("in the text, the passages carrying the findings shown are marked, and in them their quotes",
      [await d.locator(".dpass.carries p").allTextContents(), await d.locator(".dpass mark").allTextContents()],
      [["First line\ngoes on"], ["First line"]]);
    await d.context().close();
  }
  {
    const d = await open(`/v/${PLAIN_ID}`);
    check("a document not yet looked at for traits says so, and where to ask",
      [(await d.locator(".doc-moments .empty").textContent()).startsWith("Not looked at for traits yet"),
       await d.locator(".doc-lanes").count()], [true, 0]);
    await d.context().close();
  }
  {
    /* a text file's lanes run along parts of it, each a place to go */
    const d = await open(`/v/${FOUND_ID}`);
    await d.waitForSelector(".dpass", { timeout: 15000 }).catch(() => {});
    check("a text file's lane: a cell per part, cited by its passage, hot where its finding is, each one to click",
      await d.locator(".doc-cell").evaluateAll((els) => els.map((e) => [e.getAttribute("aria-label"), e.disabled])),
      [["Wry on screen, \u00b6 1", false], ["Wry on screen, \u00b6 2", false], ["Wry on screen, \u00b6 3, heat 3", false], ["Wry on screen, \u00b6 4", false]]);
    await d.locator(".doc-cell").nth(1).click();
    check("a part with no finding opens the passage it begins in",
      [(await d.locator(".dpass.on p").textContent()).trim(), new URL(d.url()).searchParams.get("at")], ["Bravo two.", "12"]);
    await d.locator(".doc-cell").nth(2).click();
    check("a part with a finding opens its finding, and is marked as the part read now",
      [(await d.locator(".dpass.on p").textContent()).trim(), await d.locator(".doc-moments li.moment.on .moment-why").textContent(),
       await d.locator(".doc-cell.here").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")))],
      ["Charlie 3!", "A dry aside.", ["Wry on screen, \u00b6 3, heat 3"]]);
    await d.context().close();
  }
  {
    /* a picture: one page, nothing to turn, nothing cited where a document says its page */
    const d = await open(`/v/${IMG_ID}`);
    await d.waitForSelector(".doc-page .pbox", { timeout: 15000 }).catch(() => {});
    check("a picture: its page with the text found on it, and none of a document's pages, page buttons or lanes",
      [await d.locator(".doc-page img").getAttribute("src"), await d.locator(".doc-page .pbox").count(), await d.locator(".page-strip").count(),
       await d.locator('button:has-text("Previous page")').count(), await d.locator(".doc-lanes").count(),
       await d.locator('.seg[aria-label="Fit"] button').count(), (await d.locator(".head .meta").textContent()).includes("18 characters of text")],
      [`/api/page/${IMG_ID}/1`, 2, 0, 0, 0, 2, true]);
    await d.locator(".doc-moments .moment-pick").first().click();
    check("its finding cites no page, and its link is just a link",
      [(await d.locator(".doc-moments li.moment.on .moment-top .mono").textContent()).trim(),
       await d.locator(".doc-moments li.moment.on .moment-actions button").allTextContents(),
       await d.locator(".picked .doc-moment-line .mono").allTextContents()],
      ["", ["Copy link", "Not it"], ["heat 3"]]);
    await d.click('.seg[aria-label="Read as"] button:has-text("Text")');
    check("in the text, no page heading, and the way back is to the picture",
      [await d.locator(".page-mark").count(), await d.locator('.picked-actions button:has-text("See it on the picture")').count()], [0, 1]);
    await d.context().close();
    const n = await open(`/v/${BLANK_ID}`);
    await n.click('.seg[aria-label="Read as"] button:has-text("Text")');
    await n.waitForSelector(".doc-text, .reader .empty", { timeout: 15000 }).catch(() => {});
    check("a picture with no text found says so, in the text and where the findings would be",
      [(await n.locator(".reader-pane .empty").textContent()).trim(), (await n.locator(".doc-moments .empty").textContent()).trim()],
      ["No text was found in this picture.", "There is no text in this picture to look for findings in."]);
    await n.context().close();
  }
  {
    /* findings that fail to load say so, on a document and on a video, in words that name no machinery */
    api.findingsDown = true;
    const d = await open(`/v/${DOC_ID}`);
    const v = await open("/v/clipvideo01");
    api.findingsDown = false;
    check("findings that could not be loaded say so in the panel, in place of saying none were looked for",
      [(await d.locator(".doc-moments .empty").textContent()).trim(), (await v.locator(".moments .empty").textContent()).trim()],
      ["The findings could not be loaded. Reload to try again.", "The findings could not be loaded. Reload to try again."]);
    await d.context().close();
    await v.context().close();
  }
  {
    /* find inside a document, and bookmarks from one */
    const d = await open(`/v/${DOC_ID}`);
    await d.waitForSelector(".doc-page .pbox", { timeout: 15000 }).catch(() => {});
    await d.keyboard.press("/");
    check("/ opens the find box", await d.evaluate(() => document.activeElement?.id), "doc-find-q");
    await d.keyboard.type("PAGE");
    check("a word is counted wherever it is, case aside", await d.locator(".find-count").textContent(), "1");
    await d.keyboard.press("Enter");
    check("Enter opens the first, its page and its passage picked, and says where it is",
      [await d.locator(".find-count").textContent(), await d.locator(".doc-page img").getAttribute("src"),
       await d.locator(".doc-page .pbox.on").count()],
      ["1 of 1 \u00b7 p. 2", `/api/page/${DOC_ID}/2`, 1]);
    await d.click('.seg[aria-label="Read as"] button:has-text("Text")');
    check("in the text the word found is marked, the one at hand apart", await d.locator(".dpass mark.hit.now").allTextContents(), ["page"]);
    await d.fill("#doc-find-q", "a");
    check("one letter finds nothing yet", await d.locator(".find-count").count(), 0);
    await d.fill("#doc-find-q", "");
    await d.click('.seg[aria-label="Read as"] button:has-text("Page")');

    const docMarks = async () => (await dbAdmin.query(
      `SELECT kind, span FROM ${T("bookmark")} WHERE workspace = $1 AND external_id = $2 ORDER BY kind`, [WS, DOC_ID])).rows
      .map((r) => [r.kind, r.span.start, r.span.end, r.span.place]);
    await d.locator(".doc-moments li.moment").first().locator(".moment-add").click();
    await d.keyboard.press("Escape");
    await d.click('.page-strip button[aria-label="Page 1"]');
    await d.locator(".doc-page .pbox").nth(2).click();
    await d.click(".picked .line-add");
    await d.keyboard.press("Escape");
    let marks = [];
    for (let t = 0; t < 50 && marks.length < 2; t++) { marks = await docMarks(); await d.waitForTimeout(100); }
    check("a finding and a passage are bookmarked from the document, each with where it is",
      marks, [["finding", 0, 10, { cite: "p. 1", page: 1 }], ["passage", 20, 33, { cite: "p. 1", page: 1 }]]);
    await d.context().close();

    const b = await open("/bookmarks");
    await b.waitForSelector(".bm-item-row", { timeout: 15000 }).catch(() => {});
    const row = b.locator(".bm-item-row", { hasText: "First line" });
    check("on Bookmarks, a document's bookmark says where it is, shows its page, and opens on its passage",
      [await row.locator(".bm-range").textContent(), await row.locator(".bm-img").getAttribute("src"),
       await row.locator(".bm-frame").getAttribute("href"), await row.locator(".clip-play").count()],
      ["p. 1", `/api/page/${DOC_ID}/1`, `/v/${DOC_ID}?at=0`, 0]);
    await shot(b, "bookmarks-document");
    await b.context().close();
    /* the later sections count the bookmarks they make from none */
    await dbAdmin.query(`DELETE FROM ${T("bookmark")} WHERE workspace = $1 AND external_id = $2`, [WS, DOC_ID]);
  }
  {
    const d = await open(`/v/${DOC_ID}?view=text&at=40`);
    await d.waitForSelector(".dpass.on", { timeout: 15000 }).catch(() => {});
    check("an address opens the view and the passage it names", [(await d.locator(".dpass.on p").textContent()).trim(),
      await d.locator('.seg[aria-label="Read as"] button[aria-pressed="true"]').textContent()], ["On the second page", "Text"]);
    await d.context().close();
  }
  {
    const d = await open(`/v/${PLAIN_ID}`);
    await d.waitForSelector(".dpass", { timeout: 15000 }).catch(() => {});
    check("a text file is text alone: no pages, no switch, its own line ends kept, its passages numbered as its findings cite them",
      [await d.locator(".page-strip").count(), await d.locator('.seg[aria-label="Read as"]').count(), await d.locator(".page-mark").count(),
       await d.locator(".dpass p").allInnerTexts(), await d.locator(".pass-no").allTextContents()],
      [0, 0, 0, ["# Notes", "- one thing\n- another"], ["\u00b6 1", "\u00b6 2"]]);
    await d.context().close();
  }
  {
    const d = await open(`/v/${UNREAD_ID}`);
    check("a document not yet processed says so, and where to process it",
      [(await d.locator(".empty").textContent()).startsWith("Nothing to read yet"), await d.locator(".empty a").getAttribute("href")],
      [true, `/media/${UNREAD_ID}`]);
    await d.context().close();
  }
  }

  if (on("playback")) {
  const p = await open("/v/clipvideo01");
  await metadata(p);

  check("Open on YouTube names the second the page opened on", await ylink(p),
    { text: "Open on YouTube at 0:20", href: "https://www.youtube.com/watch?v=clipvideo01&t=20s" });
  await p.focus(".pbar .seekbar");
  await p.keyboard.press("PageUp");                       // 20 + 60
  await p.keyboard.press("ArrowLeft");                    // 80 - 5
  await settled(p);
  await p.waitForTimeout(200);
  check("after a move, the link follows to that second", await ylink(p),
    { text: "Open on YouTube at 1:15", href: "https://www.youtube.com/watch?v=clipvideo01&t=75s" });

  const rates = await p.$$eval(".pbar .speed select option", (os) => os.map((o) => Number(o.value)));
  check("the playing speeds on offer are 0.5x to 4x", rates, [0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4]);
  const set = [];
  for (const r of rates) {
    await p.selectOption(".pbar .speed select", String(r));
    await p.waitForTimeout(60);
    set.push((await V(p)).rate);
  }
  check("each one is the rate the <video> then plays at", set, rates);
  await p.selectOption(".pbar .speed select", "1.25");

  const skimSel = ".actions .speed select";
  check("the skim speeds go from 1x to 4x", await p.$$eval(`${skimSel} option`, (os) => os.map((o) => Number(o.value))),
    [1, 1.5, 2, 3, 4]);
  check("and nothing says the sound goes, since it never does", await p.locator(".actions .speed").textContent(), "Skim speed1×1.5×2×3×4×");
  await p.selectOption(skimSel, "3");
  await p.evaluate(() => { document.querySelector(".player video").currentTime = 38; });
  await settled(p);
  await p.click(".pbar .pbtn[aria-label=Play]");
  await p.waitForFunction(() => !document.querySelector(".player video").paused);
  await p.waitForTimeout(300);
  const skimBtn = p.locator("button.skim");
  const look = () => skimBtn.evaluate((el) => ({ pressed: el.getAttribute("aria-pressed"), on: el.classList.contains("on"),
    text: el.textContent.trim(), bg: getComputedStyle(el).backgroundColor }));
  const off = await look();
  const atStart = (await V(p)).t;
  await skimBtn.click();
  await p.waitForTimeout(150);
  const during = await V(p), on = await look();
  check("skim on: the button is pressed and says how to stop", [on.pressed, on.on, on.text], ["true", true, "Skimming · Stop"]);
  check("and changes colour", on.bg !== off.bg, true);
  check("between moments it plays at the skim speed", during.rate, 3);
  const pmode = () => p.evaluate(() => document.querySelector(".pbar .pmode")?.textContent ?? null);
  check("and the bar says so", await pmode(), "Skimming 3×");
  check("and carries on from here: no restart, no jump", during.t >= atStart && during.t < atStart + 1.5 && !during.paused, true);
  await p.selectOption(skimSel, "4");
  await p.waitForTimeout(80);
  check("a new skim speed applies between moments, up to 4x", (await V(p)).rate, 4);
  await p.waitForFunction(() => document.querySelector(".player video").currentTime >= 50.5, null, { timeout: 15000 });
  const inMoment = await V(p);
  check("inside a moment it plays at the playing speed", inMoment.rate, 1.25);
  check("and the bar says it is in a moment, at that speed", await pmode(), "In a moment · 1.25×");
  check("having played on into it, not jumped", inMoment.t >= 50 && inMoment.t < 53, true);
  await p.selectOption(skimSel, "2");
  await p.waitForTimeout(80);
  check("a skim speed chosen inside a moment waits for its end", (await V(p)).rate, 1.25);
  await p.waitForFunction(() => document.querySelector(".player video").currentTime >= 58.5, null, { timeout: 15000 });
  check("past the moment's end, the skim speed again", (await V(p)).rate, 2);
  const beforeStop = (await V(p)).t;
  await skimBtn.click();
  await p.waitForTimeout(150);
  const after = await V(p), stopped = await look();
  check("skim off: the playing speed comes back", after.rate, 1.25);
  check("and the video carries on from where the skim was", after.t >= beforeStop && after.t < beforeStop + 1.5 && !after.paused, true);
  check("and the button is itself again", [stopped.pressed, stopped.on, stopped.bg], ["false", false, off.bg]);
  check("and the bar's skim readout goes", await pmode(), null);
  /* A fresh page, so none of the clip is held yet: the store gives 16 KB every
     2.5 s, about 6 KB/s, where 4x of this clip needs about 12. */
  {
    api.slow = 2500;
    const z = await open("/v/clipvideo01");
    await metadata(z);
    await z.selectOption(".actions .speed select", "4");
    await z.evaluate(() => { document.querySelector(".player video").currentTime = 35; });
    await settled(z);
    await z.waitForTimeout(300);
    await z.click("button.skim");
    await z.waitForTimeout(7000);
    const text = await z.evaluate(() => document.querySelector(".pbar .pmode")?.textContent ?? null);
    api.slow = 0;
    /* slow requests are still in flight: let them go before the page closes */
    await z.context().unrouteAll({ behavior: "ignoreErrors" });
    check("a store too slow for 4x: the readout shows the speed actually managed",
      /^Skimming 4× · actual [0-9.]+×( · loading)?$/.test(text ?? "") && Number(/actual ([0-9.]+)/.exec(text)[1]) < 3, true);
    await z.context().close();
  }
  await pause(p);

  /* overshooting a start is tested in test/playback.mjs: at 4x a frame overshoots too little to see here */
  await p.selectOption(skimSel, "4");
  await p.evaluate(() => { document.querySelector(".player video").currentTime = 14; });
  await settled(p);
  const firstSeen = await p.evaluate(() => new Promise((done) => {
    const v = document.querySelector(".player video");
    const seen = [];
    const tick = () => {
      if (v.playbackRate === 1.25) seen.push(v.currentTime);
      if (seen.length >= 3 || v.currentTime > 24) return done(seen.length ? Math.min(...seen) : null);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    document.querySelector("button.skim").click();
  }));
  check("skimming into a moment, the playing speed starts at its start", firstSeen !== null && firstSeen >= 20 && firstSeen < 20.6, true);
  await skimBtn.click();
  await pause(p);

  const marks = await p.evaluate(() => {
    const track = document.querySelector(".seekbar .seek-track").getBoundingClientRect();
    return [...document.querySelectorAll(".seekbar .seek-ranges i")].map((i) => {
      const r = i.getBoundingClientRect();
      return { left: i.style.left, row: i.style.bottom, from: r.left - track.left, to: r.right - track.left, width: track.width };
    });
  });
  /* the fixture's moments: 0:20-0:30 and 1:20-1:30 Dramatic, 0:50-0:58 Wry, of 2:00 */
  check("each moment's range starts at its share of the video, a row per trait", marks.map((m) => [m.left, m.row]),
    [["16.667%", "0px"], ["41.667%", "4px"], ["66.667%", "0px"]]);
  check("and is drawn from its start to its end, to the pixel",
    marks.map((m, i) => Math.abs(m.from - m.width * [20, 50, 80][i] / 120) < 1 && Math.abs(m.to - m.width * [30, 58, 90][i] / 120) < 1),
    [true, true, true]);
  const box = await p.locator(".pbar .seekbar").boundingBox();
  await p.mouse.click(box.x + box.width * (50 / 120), box.y + box.height / 2);
  await settled(p);
  check("pressing the bar at a marker seeks there", near((await V(p)).t, 50, 0.4), true);
  await p.click(`.moments li[data-key="clipvideo01@80#dramatic"] .moment-pick`);
  await settled(p);
  check("choosing a moment's card seeks the video to its start", near((await V(p)).t, 80, 0.25), true);
  await p.click(`.lanes button.mark[aria-label="Jump to Wry at 0:50"]`);
  await settled(p);
  check("choosing a marker in the lanes seeks there", near((await V(p)).t, 50, 0.25), true);
  await pause(p);
  /* the marker's description in the app's own tooltip, readable, not the browser's */
  await p.mouse.move(2, 2);                                   // the click left the pointer on it: enter it afresh
  await p.hover(`.lanes button.mark[aria-label="Jump to Wry at 0:50"]`);
  await p.waitForSelector(".app-tip", { timeout: 3000 }).catch(() => {});
  const tip = await p.evaluate(() => {
    const t = document.querySelector(".app-tip"), m = document.querySelector('.lanes button.mark[aria-label="Jump to Wry at 0:50"]');
    return t && { head: t.querySelector("b")?.textContent, why: t.querySelector("span")?.textContent === m.getAttribute("data-tip"),
      size: parseFloat(getComputedStyle(t).fontSize), title: m.hasAttribute("title"), described: m.getAttribute("aria-describedby") };
  });
  await shot(p, "tooltip");
  check("a marker's tooltip is the app's: its trait and span in bold, then why, at a readable size, and no browser title",
    tip && [/^Wry\b.*, 0:50 to \d+:\d\d$/.test(tip.head), tip.why, tip.size >= 13, tip.title, tip.described], [true, true, true, false, "tip"]);
  await p.mouse.move(2, 2);
  await p.waitForTimeout(100);
  check("...and it goes when the pointer leaves", await p.locator(".app-tip").count(), 0);
  /* lanes have no stored order: by name, then as this browser drags them */
  const laneNames = () => p.locator(".lanes .lane-name.movable").allTextContents();
  const chipNames = () => p.locator('.moments [aria-label="Traits"] .chip[aria-pressed]').allTextContents();
  check("lanes and trait chips are by name until moved", [await laneNames(), (await chipNames()).slice(1)],
    [["Dramatic", "Wry"], ["Dramatic conversation", "Wry on screen"]]);
  await p.locator(".lanes .lane-name.movable", { hasText: "Wry" }).dragTo(p.locator(".lanes .lane", { hasText: "Dramatic" }).first());
  await p.waitForTimeout(150);
  check("dragging a lane onto another puts it there, and the chips follow", [await laneNames(), (await chipNames()).slice(1)],
    [["Wry", "Dramatic"], ["Wry on screen", "Dramatic conversation"]]);
  await p.reload({ waitUntil: "load" });
  await metadata(p);
  check("...remembered in this browser", await laneNames(), ["Wry", "Dramatic"]);
  await p.locator(".lanes .lane-name.movable", { hasText: "Wry" }).focus();
  await p.keyboard.press("Alt+ArrowDown");
  await p.waitForTimeout(150);
  check("Alt and an arrow move a lane from the keyboard, and the focus stays on it",
    [await laneNames(), await p.evaluate(() => document.activeElement?.textContent)], [["Dramatic", "Wry"], "Wry"]);

  check("the moments are in the order they happen, with no other order offered",
    [await p.$$eval(".moments .moment-top .mono", (els) => els.map((e) => e.textContent)), await p.locator(".moments .seg").count()],
    [["0:20–0:30", "0:50–0:58", "1:20–1:30"], 0]);
  {
    const sb = await p.locator(".pbar .seekbar").boundingBox();
    await p.mouse.move(sb.x + sb.width * (52 / 120), sb.y + sb.height / 2);
    await p.waitForFunction(() => { const i = document.querySelector(".seek-preview img"); return i && i.complete && i.naturalWidth > 0; }, null, { timeout: 10000 }).catch(() => {});
    const pv = await p.evaluate(() => {
      const box = document.querySelector(".seek-preview");
      const img = box?.querySelector("img");
      return box && { src: new URL(img.src).pathname, loaded: img.naturalWidth, time: box.querySelector(".seek-preview-time").textContent,
        moment: box.querySelector(".seek-preview-moment")?.textContent ?? null };
    });
    check("hovering the bar shows the frame at that second, to the keyframe step the service gives (4 s here), the time and the moment there",
      pv, { src: "/api/frame/clipvideo01/52", loaded: 160, time: "0:52", moment: "Wry on screen" });
    check("the frame was fetched without the token", api.frames.at(-1), { s: 52, token: null });
    if (SHOT) await p.screenshot({ path: SHOT.replace(/\.png$/, "-preview.png") });
    await p.mouse.move(sb.x + sb.width * (41 / 120), sb.y + sb.height / 2);
    await p.waitForTimeout(100);
    check("between moments it names none", await p.evaluate(() => [document.querySelector(".seek-preview-time")?.textContent, document.querySelector(".seek-preview-moment")]), ["0:41", null]);
    await p.mouse.move(sb.x + sb.width / 2, sb.y - 200);
    await p.waitForTimeout(100);
    check("and it goes when the pointer leaves the bar", await p.locator(".seek-preview").count(), 0);
  }

  {
    await pause(p);
    await p.evaluate(() => { document.querySelector(".player video").currentTime = 30; });
    await settled(p);
    const tl = () => p.evaluate(() => ({
      range: document.querySelector(".tl-head .note.mono").textContent,
      overview: getComputedStyle(document.querySelector(".tl-overview")).visibility === "visible",
      height: Math.round(document.querySelector(".timeline").getBoundingClientRect().height),
      video: Math.round(document.querySelector(".player > .screen").getBoundingClientRect().height),
      ticks: [...document.querySelectorAll(".tl-axis span")].map((s) => s.textContent),
      gaps: [...document.querySelectorAll(".tl-axis span")].map((s) => s.getBoundingClientRect().left + s.getBoundingClientRect().width / 2)
        .map((x, i, a) => (i ? x - a[i - 1] : null)).slice(1),
      marks: [...document.querySelectorAll(".lanes button.mark")].map((b) => [b.getAttribute("aria-label"), b.style.left]),
    }));
    const t0 = await tl();
    /* the page reads the API's rounded length, 1:58 */
    const step = (ticks) => { const [a, b] = ticks.slice(0, 2).map((x) => { const [m, s] = x.split(":").map(Number); return m * 60 + s; }); return b - a; };
    check("the timeline shows the whole video, each moment a range from its start, ticks on a round step with room for their labels",
      [t0.range, t0.overview, t0.ticks[0], [5, 10, 15, 30, 60].includes(step(t0.ticks)), Math.min(...t0.gaps) >= 72, t0.marks.map((m) => m[1])],
      ["0:00–1:58", false, "0:00", true, true, ["16.949%", "67.797%", "42.373%"]]);
    const mw = await p.$eval('.lanes button.mark[aria-label="Jump to Dramatic at 0:20"]', (b) => b.style.width);
    check("as wide as it lasts", mw, "max(3px, 8.475%)");
    await p.click('.tl-zoom button[aria-label="Zoom in"]');
    const t1 = await tl();
    check("+ shows half, around the playhead, with an overview and closer ticks, still with room",
      [t1.range, t1.overview, step(t1.ticks) < step(t0.ticks), Math.min(...t1.gaps) >= 72], ["0:15–1:14", true, true, true]);
    check("zooming changes neither the timeline's height nor the video's: nothing above moves", [t1.height, t1.video], [t0.height, t0.video]);
    const lanesBox = await p.locator(".timeline .lane-track").first().boundingBox();
    const y = lanesBox.y + lanesBox.height / 2;
    await p.mouse.move(lanesBox.x + lanesBox.width * 0.5, y);
    await p.mouse.down();
    await p.mouse.move(lanesBox.x + lanesBox.width * 0.25, y, { steps: 5 });
    await p.mouse.up();
    const t2 = await tl();
    check("a drag moves the view, and does not seek", [t2.range !== t1.range, near((await V(p)).t, 30, 0.4)], [true, true]);
    await p.mouse.move(lanesBox.x + lanesBox.width * 0.5, y);
    await p.keyboard.down("Control");
    await p.mouse.wheel(0, -100);
    await p.keyboard.up("Control");
    await p.waitForTimeout(100);
    const t3 = await tl();
    const sp = (r) => r.split("–").map((x) => { const [m, s] = x.split(":").map(Number); return m * 60 + s; });
    const [a3, b3] = sp(t3.range), [a2, b2] = sp(t2.range);
    check("Ctrl+scroll zooms in around the pointer", b3 - a3 < b2 - a2, true);
    await p.click(".tl-zoom button:text-is('Fit')");
    const t4 = await tl();
    check("Fit shows the whole video again, without the overview", [t4.range, t4.overview], ["0:00–1:58", false]);
    await p.mouse.click(lanesBox.x + lanesBox.width * (100 / 118), y);
    await settled(p);
    const c1 = await V(p);
    check("a click on the timeline seeks there, and a paused video stays paused", [near(c1.t, 100, 1), c1.paused], [true, true]);
    await p.click('.lanes button.mark[aria-label="Jump to Wry at 0:50"]');
    await settled(p);
    check("a click on a moment selects it and goes to its start",
      [Math.round((await V(p)).t), await p.$eval('.lanes button.mark[aria-current="true"]', (b) => b.getAttribute("aria-label"))],
      [50, "Jump to Wry at 0:50"]);
    await pause(p);
    await p.mouse.move(lanesBox.x + lanesBox.width * (85.5 / 118), y);       // the middle of 1:25, not its edge
    await p.waitForTimeout(150);
    const pv = await p.evaluate(() => ({ time: document.querySelector(".seek-preview-time")?.textContent ?? null,
      moments: [...document.querySelectorAll(".seek-preview-moment")].map((e) => e.textContent),
      cursor: document.querySelector(".tl-cursor span")?.textContent ?? null }));
    check("hovering the timeline shows the player's preview there, and its own cursor", pv,
      { time: "1:25", moments: ["Dramatic conversation"], cursor: "1:25" });
    await p.mouse.move(lanesBox.x + lanesBox.width / 2, 8, { steps: 8 });
    await p.waitForTimeout(100);
    await p.mouse.move(lanesBox.x + lanesBox.width - 2, y);
    await p.waitForTimeout(150);
    const edge = await p.evaluate(() => {
      const tl = document.querySelector(".timeline").getBoundingClientRect(), lab = document.querySelector(".tl-cursor span").getBoundingClientRect();
      const m = document.querySelector(".review-main");
      return { inside: lab.right <= tl.right && lab.left >= tl.left, sideways: m.scrollWidth > m.clientWidth || document.documentElement.scrollWidth > window.innerWidth };
    });
    check("hovering the right end keeps the cursor's time inside the timeline, with no sideways scroll", edge, { inside: true, sideways: false });
    await p.mouse.move(lanesBox.x + lanesBox.width - 2, 8, { steps: 8 });
    await p.waitForTimeout(150);
    check("leaving from the right end clears the cursor and the preview",
      [await p.locator(".seek-preview").count(), await p.locator(".tl-cursor").count()], [0, 0]);
    {
      const nameBox = await p.locator(".timeline .lane-name").first().boundingBox();
      const before = await V(p);
      await p.mouse.move(nameBox.x + 10, nameBox.y + nameBox.height / 2);
      await p.waitForTimeout(150);
      const names = await p.evaluate(() => ({ preview: !!document.querySelector(".seek-preview"), cursor: !!document.querySelector(".tl-cursor"),
        arrow: getComputedStyle(document.querySelector(".timeline .lane-name")).cursor }));
      await p.mouse.click(nameBox.x + 10, nameBox.y + nameBox.height / 2);
      await settled(p);
      check("over the trait names: no preview, no time cursor, the grab hand (a name is what drags its lane), and a click goes nowhere",
        [names, near((await V(p)).t, before.t, 0.3)], [{ preview: false, cursor: false, arrow: "grab" }, true]);
    }
    check("and both go when the pointer leaves", [await p.locator(".seek-preview").count(), await p.locator(".tl-cursor").count()], [0, 0]);
    await p.evaluate(() => { document.querySelector(".player video").currentTime = 10; });
    await settled(p);
    await p.click('.tl-zoom button[aria-label="Zoom in"]');
    await p.click('.tl-zoom button[aria-label="Zoom in"]');
    const z = await tl();
    await p.waitForTimeout(5200);
    await p.evaluate(() => { const v = document.querySelector(".player video"); v.currentTime = 70; v.play(); });
    await p.waitForFunction((r) => document.querySelector(".tl-head .note.mono").textContent !== r, z.range, { timeout: 3000 }).catch(() => {});
    const [fa] = sp((await tl()).range);
    check("zoomed in and left alone, the view pages to the playhead", [z.range.startsWith("0:0"), fa > 55 && fa <= 70], [true, true]);
    await pause(p);
    await p.click(".tl-zoom button:text-is('Fit')");
  }

  await p.selectOption(".pbar .speed select", "1");
  await p.click("h1.title");                                  // nothing focused that takes keys
  const at = async (t) => { await p.evaluate((x) => { document.querySelector(".player video").currentTime = x; }, t); await settled(p); };
  const key = async (k) => { await p.keyboard.press(k); await settled(p); await p.waitForTimeout(60); return V(p); };
  await at(60);
  const seeks = [];
  for (const k of ["l", "j", "ArrowRight", "ArrowLeft"]) seeks.push((await key(k)).t);
  check("l and j move 10 s, the arrows 5 s", seeks, [70, 60, 65, 60]);
  check("Space plays", (await key(" ")).paused, false);
  check("k pauses", (await key("k")).paused, true);
  check("> and < step the playing speed", [(await key(">")).rate, (await key(">")).rate, (await key("<")).rate], [1.25, 1.5, 1.25]);
  check("the speed menu follows the keys", await p.$eval(".pbar .speed select", (s) => s.value), "1.25");
  check("m mutes and unmutes", [(await key("m")).muted, (await key("m")).muted], [true, false]);
  await p.keyboard.press("f");
  await p.waitForTimeout(300);
  check("f puts the player full screen", await p.evaluate(() => document.fullscreenElement?.getAttribute("aria-label") ?? null), "Player");
  const full = await p.evaluate(() => {
    const scr = document.querySelector(".player > .screen").getBoundingClientRect();
    const shown = (q) => { const e = document.querySelector(q); return !!e && getComputedStyle(e).display !== "none"; };
    return { width: Math.round(scr.width) === window.innerWidth, bar: shown(".player .pbar"), rows: shown(".player > .controls") };
  });
  check("full screen: the picture fills the width, the player's bar stays, the app's rows do not",
    full, { width: true, bar: true, rows: false });
  const over = await p.evaluate(() => {
    const scr = document.querySelector(".player > .screen").getBoundingClientRect();
    const bar = document.querySelector(".player > .pbar").getBoundingClientRect();
    return Math.round(scr.bottom) === window.innerHeight && Math.round(bar.bottom) === window.innerHeight;
  });
  check("in full screen the picture takes the whole height and the bar lies over it", over, true);
  await p.evaluate(() => document.querySelector(".player video").play());
  await p.mouse.move(300, 200);
  await p.waitForTimeout(400);
  if (SHOT) await p.screenshot({ path: SHOT.replace(/\.png$/, "-fullscreen.png") });
  const awake = await p.evaluate(() => [document.querySelector(".player").classList.contains("idle"), getComputedStyle(document.querySelector(".player > .pbar")).opacity]);
  await p.waitForTimeout(2900);
  const still = await p.evaluate(() => [document.querySelector(".player").classList.contains("idle"), getComputedStyle(document.querySelector(".player > .pbar")).opacity]);
  await p.mouse.move(320, 220);
  await p.waitForTimeout(400);
  const moved = await p.evaluate(() => document.querySelector(".player").classList.contains("idle"));
  check("the bar shows while the mouse moves, hides when it is still, and comes back", [awake, still, moved], [[false, "1"], [true, "0"], false]);
  await p.evaluate(() => { document.querySelector(".player video").currentTime = 82; });
  await p.waitForTimeout(400);
  check("in full screen the moment playing is named at the top",
    await p.evaluate(() => document.querySelector(".player > .pnow")?.textContent ?? null), "Dramatic conversation 1:20–1:30: The late one.");
  await pause(p);
  await p.keyboard.press("f");
  await p.waitForFunction(() => document.fullscreenElement === null, null, { timeout: 10000 }).catch(() => {});
  check("and f again takes it back", await p.evaluate(() => document.fullscreenElement === null), true);
  await at(60);
  await p.focus(".pbar .seekbar");
  const bar = [];
  for (const k of ["ArrowRight", "ArrowUp", "ArrowDown", "PageDown", "End", "Home"]) bar.push((await key(k)).t);
  check("on the bar: arrows 5 s once, Page Down a minute, End and Home the ends", bar, [65, 70, 65, 5, 120, 0]);
  await at(30);
  await p.fill("#find-q", "");
  await p.focus("#find-q");
  await p.keyboard.type("jkl m");
  const typed = await V(p);
  check("keys typed into Find do nothing to the video", [typed.t, typed.paused, typed.muted, await p.inputValue("#find-q")], [30, true, false, "jkl m"]);
  await p.fill("#find-q", "");
  await p.click("h1.title");

  await p.click("h1.title");
  await p.keyboard.press("/");
  await p.waitForFunction(() => document.activeElement?.id === "find-q", null, { timeout: 2000 }).catch(() => {});
  check("/ goes to Find", await p.evaluate(() => document.activeElement?.id ?? null), "find-q");
  await p.keyboard.type("said at 0:");
  await p.keyboard.press("Enter");
  await p.waitForFunction(() => /match/.test(document.querySelector(".tx-head h2")?.textContent ?? ""));
  await settled(p);
  const f1 = await V(p);
  const head = () => p.evaluate(() => document.querySelector(".tx-head h2 .around").textContent);
  check("Enter on a word goes to its first match, and the paused video stays paused", [f1.t >= 0 && f1.t < 1.5, f1.paused, await head()],
    [true, true, ": match 1 of 12 for “said at 0:”"]);
  await p.keyboard.press("Enter");
  await settled(p);
  const f2 = await V(p);
  check("Enter again: the next match", [f2.t >= 5 && f2.t < 6.5, await head()], [true, ": match 2 of 12 for “said at 0:”"]);
  await p.keyboard.press("Shift+Enter");
  await p.keyboard.press("Shift+Enter");
  await settled(p);
  const f3 = await V(p);
  check("Shift+Enter steps back, round the start to the last", [f3.t >= 55 && f3.t < 56.5, await head()], [true, ": match 12 of 12 for “said at 0:”"]);
  check("the match played is the one lit", await p.evaluate(() => document.querySelector(".transcript li.line[aria-current=true] .line-text")?.textContent), "Line said at 0:55.");
  await p.keyboard.press("Escape");
  check("Escape clears Find and leaves it", [await p.inputValue("#find-q"), await p.evaluate(() => document.activeElement?.id === "find-q")], ["", false]);
  await pause(p);
  await at(52);
  await p.click("h1.title");
  await p.keyboard.press("]");
  await settled(p);
  check("] goes to the next moment", Math.round((await V(p)).t), 80);
  await p.keyboard.press("[");
  await settled(p);
  check("[ to the one before", Math.round((await V(p)).t), 50);
  await p.click('.pbar button[aria-label="Next moment"]');
  await settled(p);
  check("and the bar's own Next moment button does the same", Math.round((await V(p)).t), 80);
  await pause(p);

  await p.evaluate(() => { const v = document.querySelector(".player video"); v.currentTime = 50; v.play(); });
  await p.waitForTimeout(1600);
  const panes = () => p.evaluate(() => ({
    line: document.querySelector(".transcript li.line[aria-current=true] .line-text")?.textContent ?? null,
    moment: document.querySelector(".moments li.moment.on")?.getAttribute("data-key") ?? null,
    lane: document.querySelector(".lanes button.mark[aria-current=true]")?.getAttribute("aria-label") ?? null,
  }));
  check("while it plays at 0:51, the transcript lights 0:50's line and the panel its moment", await panes(),
    { line: "Line said at 0:50.", moment: "clipvideo01@50#wry", lane: "Jump to Wry at 0:50" });
  await p.evaluate(() => { document.querySelector(".player video").currentTime = 81; });
  await p.waitForTimeout(1400);
  check("moved on to 1:22, they move with it", await panes(),
    { line: "Line said at 1:20.", moment: "clipvideo01@80#dramatic", lane: "Jump to Dramatic at 1:20" });
  await pause(p);

  if (SHOT) {
    await p.evaluate(() => { const v = document.querySelector(".player video"); v.currentTime = 83; v.play(); });
    await p.waitForTimeout(1500);
    await p.screenshot({ path: SHOT });
    await pause(p);
  }
  await p.context().close();

  /* Shorter than about 600 px the wide layout cannot fit the controls: the
     header takes 248 px and the video keeps a 240 px floor, so the column scrolls. */
  for (const vp of [{ width: 1024, height: 600 }, { width: 1280, height: 620 }, { width: 1600, height: 760 }]) {
    const s = await open("/v/clipvideo01", vp);
    await metadata(s);
    await s.waitForTimeout(400);
    const seen = await s.evaluate(() => {
      const r = (q) => document.querySelector(q)?.getBoundingClientRect();
      const bar = r(".pbar"), play = r(".pbar .pbtn"), speed = r(".pbar .speed select"), next = r('.pbar button[aria-label="Next moment"]');
      const lanes = r("section[aria-labelledby=heat-h]");
      const inside = (x) => !!x && x.height > 0 && x.top >= 0 && x.bottom <= window.innerHeight && x.right <= window.innerWidth;
      return { bar: inside(bar), play: inside(play), speed: inside(speed), next: inside(next), lanes: inside(lanes), scrolled: window.scrollY };
    });
    check(`at ${vp.width}x${vp.height}, the player's bar and the traits timeline under it are on screen`, seen,
      { bar: true, play: true, speed: true, next: true, lanes: true, scrolled: 0 });
    await s.context().close();
  }
  }

  if (on("layout")) {
  {
    const w = await open("/v/clipvideo01", { width: 2000, height: 820 });
    await w.evaluate(() => localStorage.setItem("layout.v1", JSON.stringify({ side: 380, video: 100 })));
    await w.reload({ waitUntil: "load" });
    await metadata(w);
    await w.waitForTimeout(400);
    const lay = await w.evaluate(() => {
      const col = document.querySelector(".review-main").getBoundingClientRect();
      const vid = document.querySelector(".player > .screen").getBoundingClientRect();
      const tx = document.querySelector(".review-main > .transcript").getBoundingClientRect();
      return { held: vid.width < col.width - 300, beside: (tx.left >= vid.right || tx.right <= vid.left) && tx.top < vid.bottom, onScreen: tx.top < window.innerHeight };
    });
    check("a video held down by the height has the transcript beside it, on screen", lay, { held: true, beside: true, onScreen: true });
    await w.context().close();
  }

  {
    const g = await open("/v/clipvideo01", { width: 1600, height: 900 });
    await metadata(g);
    const where = () => g.evaluate(() => {
      const x = (q) => Math.round(document.querySelector(q).getBoundingClientRect().left);
      const order = [["video", ".player"], ["transcript", ".review-main > .transcript"], ["moments", ".moments"]]
        .sort((a, b) => x(a[1]) - x(b[1])).map((a) => a[0]);
      const d = x(".body > .divider"), m = x(".moments"), r = x(".review-main");
      return { order, dividerBetween: (d > Math.min(m, r)) && (d < Math.max(m, r)) };
    });
    check("by default: transcript, video, moments", await where(), { order: ["transcript", "video", "moments"], dividerBetween: true });
    await g.click(".layout-menu > button");
    const offered = await g.$$eval(".layout-choice", (bs) => bs.map((b) => [b.getAttribute("aria-label"), b.getAttribute("aria-checked")]));
    if (SHOT) await g.screenshot({ path: SHOT.replace(/\.png$/, "-layout-menu.png") });
    check("the menu offers four, the default checked", offered, [["Transcript · Player · Findings", "true"], ["Player · Transcript · Findings", "false"],
      ["Findings · Player · Transcript", "false"], ["Findings · Transcript · Player", "false"]]);
    await g.click('.layout-choice[aria-label="Player · Transcript · Findings"]');
    await g.waitForTimeout(150);
    if (SHOT) await g.screenshot({ path: SHOT.replace(/\.png$/, "-player-first.png") });
    check("player first", await where(), { order: ["video", "transcript", "moments"], dividerBetween: true });
    check("choosing closes the menu", await g.locator(".layout-choices").count(), 0);
    await g.click(".layout-menu > button");
    await g.click('.layout-choice[aria-label="Findings · Player · Transcript"]');
    await g.waitForTimeout(150);
    check("moments first", await where(), { order: ["moments", "video", "transcript"], dividerBetween: true });
    await g.click(".layout-menu > button");
    await g.click('.layout-choice[aria-label="Findings · Transcript · Player"]');
    await g.waitForTimeout(150);
    check("moments, then transcript, then video", await where(), { order: ["moments", "transcript", "video"], dividerBetween: true });
    await g.reload({ waitUntil: "load" });
    await metadata(g);
    await g.waitForTimeout(300);
    check("remembered after a reload", await where(), { order: ["moments", "transcript", "video"], dividerBetween: true });
    const w0 = await g.$eval(".moments", (m) => Math.round(m.getBoundingClientRect().width));
    await g.focus(".body > .divider");
    await g.keyboard.press("ArrowRight");
    await g.waitForTimeout(100);
    const w1 = await g.$eval(".moments", (m) => Math.round(m.getBoundingClientRect().width));
    check("with the panel on the left, ArrowRight on the divider widens it", w1 - w0, 20);
    await g.click(".layout-menu > button");
    await g.keyboard.press("Escape");
    check("Escape closes the menu", await g.locator(".layout-choices").count(), 0);
    await g.context().close();
  }

  /* A tall window, so the width limits the picture and a closed panel visibly grows it. */
  {
    const k = await open("/v/clipvideo01", { width: 1600, height: 1400 });
    await k.evaluate(() => localStorage.setItem("arrangement.v1", "vtm"));
    await k.reload({ waitUntil: "load" });
    await metadata(k);
    await k.waitForTimeout(300);
    const sz = () => k.evaluate(() => {
      const w = (q) => { const e = document.querySelector(q); return e ? Math.round(e.getBoundingClientRect().width) : null; };
      const pressed = (name) => [...document.querySelectorAll(".toggles button")].find((b) => b.getAttribute("aria-label") === name)?.getAttribute("aria-pressed");
      const m = document.querySelector(".review-main");
      return { tx: w(".review-main > .transcript"), picture: w(".player > .screen"), player: w(".player"), main: w(".review-main") - (m.offsetWidth - m.clientWidth), moments: w(".moments"),
               txOn: pressed("Transcript"), momentsOn: pressed("Findings") };
    });
    const a0 = await sz();
    check("the transcript starts 360 px wide, beside the video", [a0.tx, a0.txOn, a0.momentsOn], [360, "true", "true"]);
    check("and the picture fills the video's side, the window being tall enough", Math.abs(a0.picture - a0.player) <= 2, true);
    await k.focus(".tx-divider");
    await k.keyboard.press("ArrowLeft");
    await k.waitForTimeout(150);
    const a1 = await sz();
    check("ArrowLeft on its divider widens it by a step, and the picture gives way", [a1.tx, a1.picture < a0.picture], [380, true]);
    const dv = await k.$eval(".tx-divider", (d) => { const r = d.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + 200 }; });
    await k.mouse.move(dv.x, dv.y);
    await k.mouse.down();
    await k.mouse.move(dv.x + 60, dv.y, { steps: 4 });
    await k.mouse.up();
    await k.waitForTimeout(150);
    check("dragging it towards the transcript narrows it", (await sz()).tx, 320);
    const before = await sz();
    await k.click('.toggles button[aria-label="Transcript"]');
    await k.waitForTimeout(250);
    const c1 = await sz();
    check("the Transcript toggle closes it, and says so", [c1.tx, c1.txOn], [null, "false"]);
    check("and the picture grows into the room, the whole column wide", [c1.picture > before.picture, Math.abs(c1.picture - c1.player) <= 2, c1.main - c1.player <= 6], [true, true, true]);
    await k.click('.moments .close');
    await k.waitForTimeout(250);
    const c2 = await sz();
    check("the moments panel's close button closes it, and its toggle says so", [c2.moments, c2.momentsOn, await k.locator(".body > .divider").count()], [null, "false", 0]);
    check("and the main column takes the whole width", c2.main > c1.main + 300, true);
    await k.reload({ waitUntil: "load" });
    await metadata(k);
    await k.waitForTimeout(300);
    const c3 = await sz();
    check("both stay closed after a reload", [c3.tx, c3.moments], [null, null]);
    await k.click('.toggles button[aria-label="Transcript"]');
    await k.click('.toggles button[aria-label="Findings"]');
    await k.waitForTimeout(250);
    const c4 = await sz();
    {
      const d = await k.$eval(".tx-divider", (e) => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + 200 }; });
      await k.mouse.move(d.x, d.y);
      await k.mouse.down();
      await k.mouse.move(d.x - 340, d.y, { steps: 6 });
      await k.mouse.up();
      await k.waitForTimeout(200);
      const row = await k.evaluate(() => {
        const li = document.querySelector(".transcript li.line");
        const x = (q) => { const b = li.querySelector(q).getBoundingClientRect(); return { left: Math.round(b.left), width: Math.round(b.width), top: Math.round(b.top) }; };
        const parts = { time: x(".line-time"), who: x(".who"), text: x(".line-text"), add: x(".line-add") };
        return { pane: Math.round(document.querySelector(".tx-pane").getBoundingClientRect().width),
                 order: Object.entries(parts).sort((a, b) => a[1].left - b[1].left).map((e) => e[0]),
                 oneRow: Math.max(...Object.values(parts).map((p) => p.top)) - Math.min(...Object.values(parts).map((p) => p.top)) < 16,
                 widest: parts.text.width > parts.time.width + parts.who.width + parts.add.width };
      });
      check("a wide transcript lays each line out time, name, words, + on one row", [row.pane >= 600, row.order, row.oneRow, row.widest],
        [true, ["time", "who", "text", "add"], true, true]);
      await k.focus(".tx-divider");
      for (let n = 0; n < 40 && (await sz()).tx > 320; n += 1) await k.keyboard.press("ArrowRight");
    }
    check("the toggles open them again, the transcript at the width it had", [c4.tx, c4.moments !== null, c4.txOn, c4.momentsOn], [320, true, "true", "true"]);
    await k.click(".transcript .close");
    await k.waitForTimeout(150);
    check("the transcript's own close button closes it too", (await sz()).tx, null);
    {
      const tip = await k.$eval('.toggles button[aria-label="Timeline"]', (b) => [b.getAttribute("aria-pressed"), b.dataset.tip]);
      await k.click(".timeline .close");
      await k.waitForTimeout(250);
      const shut = await k.evaluate(() => ({ timeline: !!document.querySelector(".timeline"),
        pressed: document.querySelector('.toggles button[aria-label="Timeline"]').getAttribute("aria-pressed") }));
      await k.click('.toggles button[aria-label="Timeline"]');
      await k.waitForTimeout(250);
      const back = await k.evaluate(() => !!document.querySelector(".timeline"));
      check("the timeline's toggle says what it does, its × closes it, the toggle brings it back",
        [tip, shut, back], [["true", "Hide the timeline"], { timeline: false, pressed: "false" }, true]);
    }
    await k.click('.toggles button[aria-label="Transcript"]');
    await k.click(".layout-menu > button");
    await k.click('.layout-choice[aria-label="Transcript · Player · Findings"]');
    await k.waitForTimeout(150);
    await k.focus(".tx-divider");
    await k.keyboard.press("ArrowRight");
    await k.waitForTimeout(150);
    check("with the transcript first, ArrowRight widens it", (await sz()).tx, 340);
    await k.context().close();
  }

  if (SHOT) {
    const big = await open("/v/clipvideo01", { width: 1920, height: 1000 });
    await metadata(big);
    await big.evaluate(() => { document.querySelector(".player video").currentTime = 36; });
    await big.click("button.skim");
    await big.waitForTimeout(1200);
    await big.screenshot({ path: SHOT.replace(/\.png$/, "-1920.png") });
    await big.context().close();
  }

  {
    const w = await open("/v/clipvideo01", { width: 1920, height: 720 });
    await metadata(w);
    await w.waitForTimeout(300);
    const h = () => w.evaluate(() => Math.round(document.querySelector(".player > .screen").getBoundingClientRect().height));
    const before = await h();
    await w.click(".timeline .close");
    await w.waitForTimeout(300);
    const after = await h();
    check("closing the timeline makes the picture taller, by about the timeline's height", after - before > 100, true);
    await w.click('.toggles button[aria-label="Timeline"]');
    await w.context().close();
  }

  {
    /* readon01 has thirty minutes of lines, so there are stretches beyond the
       first five minutes; the slow archive lets the reader take the panel
       before they arrive. */
    api.txSlow = 2500;
    /* a video no earlier check opened: the app caches the archive's answers a minute */
    const q = await open("/v/readon01?t=100", { width: 1400, height: 540 });
    const said = () => q.$$eval(".transcript li.line .line-text", (els) => els.map((e) => e.textContent));
    await q.waitForFunction(() => document.querySelectorAll(".transcript li.line").length > 0, null, { timeout: 10000 }).catch(() => {});
    const opened = await said();
    const foot = await q.evaluate(() => [...document.querySelectorAll(".transcript button")].map((b) => b.textContent).filter((t) => /Earlier|Later/.test(t)));
    check("the page opens on one five-minute stretch, with no Earlier or Later", [opened[0], opened.at(-1), foot],
      ["Line said at 0:40.", "Line said at 5:35.", []]);
    const pb = await q.locator(".tx-pane").boundingBox();
    await q.mouse.move(pb.x + pb.width / 2, pb.y + pb.height / 2);
    await q.mouse.wheel(0, 30);
    await q.waitForTimeout(100);
    const watched = await q.$eval(".tx-pane", (p) => {
      const top = p.getBoundingClientRect().top;
      const li = [...p.querySelectorAll("li.line")].find((l) => l.getBoundingClientRect().top >= top);
      return { text: li.querySelector(".line-text").textContent, y: Math.round(li.getBoundingClientRect().top - top) };
    });
    await q.waitForFunction(() => document.querySelector(".tx-pane .line-text")?.textContent === "Line said at 0:00.", null, { timeout: 9000 }).catch(() => {});
    await q.waitForTimeout(150);
    const still = await q.$eval(".tx-pane", (p, text) => {
      const li = [...p.querySelectorAll("li.line")].find((l) => l.querySelector(".line-text").textContent === text);
      return Math.round(li.getBoundingClientRect().top - p.getBoundingClientRect().top);
    }, watched.text);
    const withBefore = await said();
    check("the stretch before joins on above, and the line being read stays where it was",
      [withBefore[0], withBefore.includes("Line said at 5:35."), Math.abs(still - watched.y) <= 4], ["Line said at 0:00.", true, true]);
    await q.mouse.wheel(0, 2400);
    await q.waitForFunction(() => [...document.querySelectorAll(".tx-pane .line-text")].some((e) => e.textContent === "Line said at 6:00."), null, { timeout: 9000 }).catch(() => {});
    const read = await said();
    const sec = (t) => t.replace("Line said at ", "").replace(".", "").split(":").reduce((m, n) => m * 60 + Number(n), 0);
    check("reading down, the stretch after joins on: in order, each line once, none dropped",
      [read.includes("Line said at 6:00."), new Set(read).size === read.length, read.every((t, i) => !i || sec(t) - sec(read[i - 1]) === 5)],
      [true, true, true]);
    api.txSlow = 0;
    api.txWindow = 0;
    const box = await q.evaluate(() => {
      const f = document.querySelector("form.find");
      return { icon: !!f.querySelector("svg"), placeholder: f.querySelector("input").placeholder, label: f.querySelector("label").textContent,
               labelShown: f.querySelector("label").getBoundingClientRect().width > 1 };
    });
    check("search is an icon and the word Search, its name kept for screen readers",
      box, { icon: true, placeholder: "Search", label: "Search the transcript", labelShown: false });
    for (const [pane, panel] of [[".tx-pane", ".transcript"], [".mlist", ".moments"]]) {
      const pb = await q.locator(pane).boundingBox();
      await q.mouse.move(pb.x + pb.width / 2, pb.y + pb.height / 2);
      await q.mouse.wheel(0, 200);
      await q.waitForSelector(`${panel} .back-to`, { timeout: 3000 }).catch(() => {});
      const clear = await q.evaluate(([pane, panel]) => {
        const el = document.querySelector(pane), b = document.querySelector(`${panel} .back-to`)?.getBoundingClientRect();
        const r = el.getBoundingClientRect();
        /* headless Chromium draws no scrollbar; a classic one is about 14 px */
        return !!b && r.right - b.right >= 14;
      }, [pane, panel]);
      check(`the ${panel.slice(1)} panel's Back to stays off its scrollbar`, clear, true);
    }
    const fills = await q.evaluate(() => {
      const m = document.querySelector(".review-main").getBoundingClientRect(), t = document.querySelector(".timeline").getBoundingClientRect();
      return Math.abs(m.bottom - t.bottom) <= 12;
    });
    check("with the video held by its width, the timeline fills the column to its bottom", fills, true);
    const hh = () => q.evaluate(() => [Math.round(document.querySelector(".timeline").getBoundingClientRect().height),
      Math.round(document.querySelector(".player > .screen").getBoundingClientRect().height)]);
    await q.setViewportSize({ width: 1920, height: 820 });
    await q.waitForTimeout(400);
    const [t0, v0] = await hh();
    const hb = await q.locator(".tl-handle").boundingBox();
    await q.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
    await q.mouse.down();
    await q.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2 - 80, { steps: 5 });
    await q.mouse.up();
    await q.waitForTimeout(300);
    const [t1, v1] = await hh();
    check("dragging the handle up makes the timeline taller and the video shorter, by the drag",
      [Math.abs((t1 - t0) - 80) <= 4, Math.abs((v0 - v1) - 80) <= 4], [true, true]);
    await q.focus(".tl-handle");
    await q.keyboard.press("ArrowDown");
    await q.waitForTimeout(300);
    check("ArrowDown on the handle gives a step back", Math.abs(((await hh())[0] - t1) + 20) <= 2, true);
    await q.context().close();
  }

  {
    const o = await open("/v/clipvideo01", { width: 1920, height: 960 });
    await metadata(o);
    const fits = () => o.evaluate(() => { const m = document.querySelector(".review-main"); return m.scrollHeight - m.clientHeight; });
    const set = async (name, on) => {
      const b = o.locator(`.toggles button[aria-label="${name}"]`);
      if ((await b.getAttribute("aria-pressed")) !== String(on)) await b.click();
      await o.waitForTimeout(300);
    };
    const seen = {};
    for (const [tx, mo, tl] of [[true, true, true], [false, true, true], [false, false, true], [true, false, true], [false, false, false], [true, true, false]]) {
      await set("Transcript", tx); await set("Findings", mo); await set("Timeline", tl);
      seen[`${tx ? "T" : "-"}${mo ? "M" : "-"}${tl ? "L" : "-"}`] = await fits();
    }
    check("whatever panels are open, the video's column does not scroll", seen,
      { TML: 0, "-ML": 0, "--L": 0, "T-L": 0, "---": 0, "TM-": 0 });
    for (const n of ["Transcript", "Findings", "Timeline"]) await set(n, true);
    await o.context().close();
  }

  {
    const g = await open("/v/clipvideo01", { width: 1920, height: 1000 });
    await metadata(g);
    const grips = await g.evaluate(() => [".body > .divider", ".tx-divider", ".tl-handle span"].map((q) => {
      const el = document.querySelector(q);
      if (!el) return null;
      const st = q.endsWith("span") ? getComputedStyle(el) : getComputedStyle(el, "::after");
      return `${st.width}x${st.height}`;
    }));
    check("every resize handle shows the same short grip: upright on the dividers, flat under the video",
      grips, ["4px x48px".replace(" ", ""), "4pxx48px", "48pxx4px"]);
    await g.context().close();
  }

  {
    const q = await open("/v/clipvideo01", { width: 1920, height: 900 });
    await metadata(q);
    const hb = await q.locator(".tl-handle").boundingBox();
    await q.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
    await q.mouse.down();
    await q.mouse.move(hb.x + hb.width / 2, 5, { steps: 8 });
    await q.mouse.up();
    await q.waitForTimeout(400);
    const tall = await q.evaluate(() => {
      const m = document.querySelector(".review-main");
      return { over: m.scrollHeight - m.clientHeight, picture: Math.round(document.querySelector(".player > .screen").getBoundingClientRect().width) };
    });
    check("a timeline dragged to its tallest leaves the video its smallest size and no scrollbar",
      [tall.over, tall.picture >= 240], [0, true]);
    await q.context().close();
  }

  /* The column fits the window and holds still: with the transcript
     under the video, the video took the transcript's height too, and the
     scrollbar that made narrowed the column, which shrank the video, which
     took the scrollbar away, every frame. Real scrollbars, which the
     headless default hides. */
  {
    const ctx = await signedContext({ viewport: { width: 1200, height: 800 } });
    const q = await ctx.newPage();
    await q.goto(`http://localhost:${PORT_SITE}/v/clipvideo01`, { waitUntil: "load" });
    await metadata(q);
    await q.addStyleTag({ content: "::-webkit-scrollbar { width: 15px; display: block; } ::-webkit-scrollbar-thumb { background: #888; }" });
    const wrong = [];
    for (let w = 1000; w <= 1300; w += 20) for (let h = 720; h <= 1000; h += 40) {
      await q.setViewportSize({ width: w, height: h });
      await q.waitForTimeout(250);                             // settled, then watched: a flicker never settles
      const seen = await q.evaluate(async () => {
        const m = document.querySelector(".review-main"); const s = new Set();
        for (let i = 0; i < 8; i++) { s.add(`${m.clientWidth}|${m.scrollHeight - m.clientHeight}`); await new Promise((r) => requestAnimationFrame(r)); }
        return [...s];
      });
      if (seen.length > 1 || seen[0].split("|")[1] !== "0") wrong.push(`${w}x${h} ${seen.join(" ")}`);
    }
    check("review: from 1000x720 up, the column fits the window and holds still", wrong.slice(0, 3), []);
    /* the moments panel sits one divider away from the column, with no empty stripe for a scrollbar between */
    await q.setViewportSize({ width: 1600, height: 900 });
    await q.waitForTimeout(300);
    const gap = await q.evaluate(() => {
      const m = document.querySelector(".review-main"), side = document.querySelector(".moments");
      const right = Math.max(...[...m.children].map((c) => c.getBoundingClientRect().right).filter((r) => r > 0));
      return Math.round(side.getBoundingClientRect().left - right);
    });
    check("review: the moments panel is no further from the column than one divider", gap <= 21 ? "close" : `${gap}px`, "close");
    /* and the divider sits in the middle of that gap: the column kept 4 px of its own on that side */
    const sides = await q.evaluate(() => {
      const m = document.querySelector(".review-main"), side = document.querySelector(".moments");
      const div = [...document.querySelectorAll(".body > *")].find((el) => el.getAttribute("role") === "separator" || el.classList.contains("divider"));
      const right = Math.max(...[...m.children].map((c) => c.getBoundingClientRect().right).filter((r) => r > 0));
      const d = div.getBoundingClientRect(), mid = (d.left + d.right) / 2;
      return Math.round((mid - right) - (side.getBoundingClientRect().left - mid));
    });
    check("review: the divider is as far from the column as from the moments panel", Math.abs(sides) <= 1 ? "even" : `${sides}px off`, "even");
    await ctx.close();
  }
  }

  if (on("review")) {
  /* Review draws the traits this media was analysed for: not one added
     since, which was never asked of it; past four they are one menu; a lane
     can be hidden in this browser, and brought back. */
  {
    const before = await traitRows();
    const answer = data.contents.clipvideo01.moments;
    const extra = ["Late one", "Fifth", "Sixth"].map((name, i) => ({ slug: `x${i}`, name, short: name, color: "#C792EA", definition: "d" }));
    await setTraits([...before, extra[0]]);
    const r = await open("/v/clipvideo01");
    await metadata(r);
    const lanesOf = () => r.locator(".lanes .lane-name.movable").allTextContents();
    check("review: a trait declared since, never asked of this media, has no lane and no chip; and no New trait chip",
      [await lanesOf(), (await r.locator('.moments [aria-label="Traits"] .chip').allTextContents()).slice(1), await r.locator(".moments .chip.new").count()],
      [["Dramatic", "Wry"], ["Dramatic conversation", "Wry on screen"], 0]);
    /* the service now says which it asked, five here: lanes for all five, and the chips become one menu */
    await setTraits([...before, ...extra]);
    answer.traits = ["dramatic", "wry", "x0", "x1", "x2"];
    await r.reload({ waitUntil: "load" });
    await metadata(r);
    check("review: the traits the service says it asked get lanes, by name; past four the chips are one menu",
      [await lanesOf(), await r.locator(".moments .chip").count(), await r.locator('.moments select[aria-label="Traits"] option').allTextContents()],
      [["Dramatic", "Fifth", "Late one", "Sixth", "Wry"], 0,
       ["All 5 traits", "Dramatic conversation", "Fifth", "Late one", "Sixth", "Wry on screen"]]);
    await r.selectOption('.moments select[aria-label="Traits"]', "wry");
    check("review: choosing in the menu filters the moments", (await r.locator(".moments .moment-top").allTextContents()).every((x) => x.includes("Wry")), true);
    await r.selectOption('.moments select[aria-label="Traits"]', "all");
    await r.locator(".lanes .lane", { hasText: "Wry" }).hover();
    await r.click('button[aria-label="Hide the Wry on screen lane"]');
    check("review: a lane hides from its ×, and the header says how many are hidden",
      [await lanesOf(), (await r.locator(".tl-hidden").textContent()).trim()], [["Dramatic", "Fifth", "Late one", "Sixth"], "1 hidden · show"]);
    await r.reload({ waitUntil: "load" });
    await metadata(r);
    check("review: ...still hidden after a reload, in this browser", await lanesOf(), ["Dramatic", "Fifth", "Late one", "Sixth"]);
    await r.click(".tl-hidden");
    check("review: show brings every hidden lane back", [await lanesOf(), await r.locator(".tl-hidden").count()],
      [["Dramatic", "Fifth", "Late one", "Sixth", "Wry"], 0]);
    /* the service serves every moment it found: one of a trait the app deleted is not shown */
    delete answer.traits;
    await setTraits(before.filter((t) => t.slug !== "wry"));
    await r.reload({ waitUntil: "load" });
    await metadata(r);
    check("review: a trait deleted in the app takes its lane and its moments with it, though the service still has them",
      [await lanesOf(), await r.locator('.moments li[data-key$="#wry"]').count(), await r.locator('.moments li[data-key$="#dramatic"]').count() > 0],
      [["Dramatic"], 0, true]);
    await r.context().close();
    await setTraits(before);
  }

  {
    const r = await open("/v/clipvideo01");
    await metadata(r);
    const card = 'li[data-key="clipvideo01@80#dramatic"]';
    const before = await r.evaluate(() => document.querySelector(".moments li.moment.on")?.getAttribute("data-key"));
    const asked = [];
    r.on("request", (q) => { if (q.url().includes("/api/bookmarks") && q.method() === "GET") asked.push(new URL(q.url()).search); });
    await r.click(`${card} .moment-add`);
    await r.waitForTimeout(200);
    const after = await r.evaluate((c) => ({
      on: document.querySelector(".moments li.moment.on")?.getAttribute("data-key"),
      kept: document.querySelector(`${c} .moment-add`).getAttribute("data-on"),
      label: document.querySelector(`${c} .moment-add`).getAttribute("aria-label"),
      keepButtons: [...document.querySelectorAll(".moments button")].filter((b) => /Keep for the rundown/.test(b.textContent)).length,
      picker: document.activeElement?.classList.contains("bm-find") }), card);
    check("a card's + bookmarks its moment without selecting it, opens its dockets ready to type, and there is no Keep button",
      [after.on === before, after.kept, after.label, after.keepButtons, after.picker],
      [true, "true", "Bookmarked: Dramatic at 1:20. Open its dockets", 0, true]);
    await r.keyboard.press("Escape");
    /* the review page is a column of boxes that may shrink: the bar must not be one of them */
    check("review: the top bar keeps its height, the tabs inside it",
      await r.evaluate(() => [document.querySelector(".top").getBoundingClientRect().height, document.querySelector(".tabs").getBoundingClientRect().height]), [52, 51]);
    check("review reads only this recording's bookmarks, never the whole workspace",
      [asked.length > 0, asked.filter((q) => q !== "?recording=clipvideo01").length], [true, 0]);
    await r.hover(`${card} .moment-pick`);
    await r.waitForTimeout(150);
    const hov = await r.$eval(`${card} .moment-add`, (b) => { const st = getComputedStyle(b); return [b.getAttribute("data-on"), st.color !== st.backgroundColor]; });
    check("a ✓ under the pointer stays visible: its colour is not its background", hov, ["true", true]);
    await r.click(`${card} .moment-add`);
    await r.click(`.bm-menu button:has-text("Remove bookmark")`);
    await r.waitForTimeout(200);
    check("its ✓ opens a menu whose Remove bookmark takes it out", await r.$eval(`${card} .moment-add`, (b) => b.getAttribute("data-on")), "false");
    await r.click(`${card} .moment-pick`);
    await settled(r);
    const p1 = await V(r);
    await r.click('.transcript li.line:has-text("Line said at 0:50.") .line-time');
    await settled(r);
    const p2 = await V(r);
    check("paused, a moment or a line moves the video there and it stays paused",
      [Math.round(p1.t), p1.paused, Math.round(p2.t), p2.paused], [80, true, 50, true]);
    await r.click(".pbar .pbtn[aria-label=Play]");
    await r.waitForFunction(() => !document.querySelector(".player video").paused);
    await r.click('li[data-key="clipvideo01@20#dramatic"] .moment-pick');
    await settled(r);
    const p3 = await V(r);
    check("playing, it carries on playing from there", [p3.t >= 20 && p3.t < 22, p3.paused], [true, false]);
    await r.context().close();
  }

  {
    const r = await open("/v/clipvideo01");
    await metadata(r);
    api.slow = 300;
    await r.evaluate(() => { const v = document.querySelector(".player video"); v.currentTime = 30; v.play(); });
    await r.waitForTimeout(800);
    const first = (await V(r)).src;
    const asked = api.asked, refused = api.media403;
    api.expire();
    const unbuffered = await r.evaluate(() => {
      const v = document.querySelector(".player video"), b = v.buffered;
      for (let i = 0; i < b.length; i += 1) if (b.start(i) <= 105 && b.end(i) > 105) return false;
      return true;
    });
    check("(the place it is sent to is not buffered, so the element must ask)", unbuffered, true);
    await r.evaluate(() => { document.querySelector(".player video").currentTime = 105; });
    await r.waitForFunction((s) => document.querySelector(".player video").currentSrc !== s, first, { timeout: 15000 }).catch(() => {});
    await r.waitForFunction(() => { const v = document.querySelector(".player video"); return v.readyState >= 2 && !v.paused && !v.seeking; }, null, { timeout: 15000 }).catch(() => {});
    await r.waitForTimeout(300);
    const v = await V(r);
    check("the expired link was refused by the store", api.media403 > refused, true);
    check("the player asked the app for one fresh link, which asked the API", api.asked - asked, 1);
    check("and plays the fresh one", [v.src !== first, v.src.startsWith(`${MEDIA_HOST}/${WS}/clip.webm?`)], [true, true]);
    check("from the same second, still playing", [v.t >= 105 && v.t < 107, v.paused], [true, false]);
    check("with nothing said about it", await r.locator(".player .broken").count(), 0);
    api.slow = 0;
    await r.context().close();

    api.onDisk = true;
    const k = await open("/v/clipvideo01");
    await metadata(k);
    await k.waitForTimeout(300);
    const kv = await V(k);
    check("a recording on the service's own disk plays through the app, from its moment",
      [new URL(kv.src).pathname, kv.t, await k.locator(".player .broken").count()], ["/api/recording/clipvideo01/file", 20, 0]);
    check("every read of it asked for a range and carried the app's token",
      [api.disk.length > 0, api.disk.every((d) => d.range?.startsWith("bytes=") && d.token === TOKEN)], [true, true]);
    const out = await k.context().newPage();
    await k.context().clearCookies();
    const unsigned = await out.request.get(kv.src, { maxRedirects: 0 });
    check("and is refused to who has not signed in", unsigned.status(), 401);
    api.onDisk = false;
    await k.context().close();

    api.stale = 1;
    const s = await open("/v/clipvideo01");
    await metadata(s);
    await s.waitForTimeout(300);
    const w = await V(s);
    check("a page whose first link was stale gets a fresh one and opens on its moment", [w.t, w.paused, api.good.has(Number(new URL(w.src).searchParams.get("sig")))], [20, true, true]);
    check("and the readout agrees", await readout(s), "0:20 / 2:00");
    await s.context().close();

    api.stale = 1;
    const askedBefore = api.asked;
    api.downAfter = api.asked + 1;
    const d = await open("/v/clipvideo01");
    await d.waitForSelector(".player .broken", { timeout: 15000 }).catch(() => {});
    check("no fresh link: the player says so", await d.locator(".player .broken").textContent().catch(() => null),
      "The link to the media ran out and a fresh one could not be had. Reload the page to try again.");
    check("after asking once, not in a loop", api.asked - askedBefore, 2);
    api.downAfter = Infinity;
    await d.context().close();

    api.stale = 50;
    const askedThen = api.asked;
    const f = await open("/v/clipvideo01");
    await f.waitForSelector(".player .broken", { timeout: 15000 }).catch(() => {});
    await f.waitForTimeout(1500);
    check("a fresh link that fails too: the player says so",
      await f.locator(".player .broken").textContent().catch(() => null),
      "The media stopped loading, and a fresh link did not help. Reload the page to try again.");
    check("having asked for one fresh link, not one after another", api.asked - askedThen, 2);
    api.stale = 0;
    await f.context().close();
  }
  }

  if (on("bookmarks")) {
  /* Saved moments are the team's: a browser that never held them opens them,
     grouped by recording, and a teammate's save arrives. */
  {
    const add = (page, ext, title, start, quote) => page.evaluate(([ext, title, start, quote]) => fetch("/api/bookmarks", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ ops: [{ op: "save", bookmark: { key: `${ext}@${start}`, external_id: ext, title, start, end: start + 10,
        kind: "line", quote, who: null, note: "", trait: null, href: null } }] }) }), [ext, title, start, quote]);
    await dbAdmin.query(`DELETE FROM ${T("bookmark")}`);
    const seed = await open("/bookmarks");
    await add(seed, "clipvideo01", "A stored recording", 80, "late in one");
    await add(seed, "embedonly01", "Only on YouTube", 30, "in two");
    await add(seed, "clipvideo01", "A stored recording", 20, "early in one");
    await seed.context().close();
    const one = await open("/bookmarks");
    await one.waitForSelector(".saved-group", { timeout: 15000 }).catch(() => {});
    const groups = () => one.locator(".saved-group").evaluateAll((els) => els.map((g) =>
      [g.querySelector("h2").textContent, [...g.querySelectorAll(".bm-quote")].map((q) => q.textContent.replace(/[“”]/g, ""))]));
    check("saved: another browser, holding nothing, opens them by recording, most recently saved to first, each in playing order",
      await groups(), [["A stored recording", ["early in one", "late in one"]], ["Only on YouTube", ["in two"]]]);
    const two = await open("/bookmarks");
    await two.waitForSelector(".saved-group", { timeout: 15000 }).catch(() => {});
    await add(one, "embedonly01", "Only on YouTube", 50, "a teammate's");
    await two.evaluate(() => window.dispatchEvent(new Event("focus")));
    await two.waitForFunction(() => document.body.textContent.includes("a teammate's"), null, { timeout: 10000 }).catch(() => {});
    check("saved: a teammate's save arrives in an open list", await two.locator(".bm-quote").count(), 4);
    await shot(one, "saved");
    check("bookmarks: no boxes to tick until Select is pressed", await one.locator(".bm-item-row input[type=checkbox]").count(), 0);
    await one.click("button[aria-label='Actions for the bookmark at 0:30']");
    await one.click(".menu-item:has-text('Remove bookmark')");
    for (let t = 0; t < 50 && (await dbOne(`SELECT COUNT(*)::int AS n FROM ${T("bookmark")}`)).n !== 3; t++) await new Promise((r) => setTimeout(r, 100));
    check("saved: removing one removes it for everyone", (await dbOne(`SELECT COUNT(*)::int AS n FROM ${T("bookmark")}`)).n, 3);
    check("bookmarks: read-only: nothing to type into, only boxes to tick", await one.locator(".bm-main input:not([type=checkbox]), .bm-main textarea").count(), 0);
    await one.goto(`http://localhost:${PORT_SITE}/rundown`, { waitUntil: "load" });
    check("bookmarks: the old rundown address leads here, and the tab says Bookmarks",
      [new URL(one.url()).pathname, await one.locator(".tabs a[aria-current=page]").textContent()], ["/bookmarks", "Bookmarks"]);
    await one.context().close();
    await two.context().close();
  }

  /* Bookmark first, organise deliberately: the + only bookmarks; its ✓
     opens the item's own menu of dockets; the Bookmarks page adds several at
     once; a docket adds from bookmarks. */
  {
    await dbAdmin.query(`DELETE FROM ${T("bookmark")}; DELETE FROM ${T("docket")}`);
    const n = async (table, where = "") => (await dbOne(`SELECT COUNT(*)::int AS n FROM ${T(table)} ${where}`)).n;
    const until = async (fn, want) => { for (let t = 0; t < 50 && JSON.stringify(await fn()) !== JSON.stringify(want); t++) await new Promise((x) => setTimeout(x, 100)); return fn(); };
    const counts = async () => [await n("bookmark"), await n("docket_entry")];
    const r = await open("/v/clipvideo01");
    await metadata(r);
    check("review: no docket setting anywhere",
      [await r.locator('select[aria-label="Where the + adds"]').count(), await r.locator(".context-bar").count()], [0, 0]);
    const card = 'li[data-key="clipvideo01@80#dramatic"]';
    await r.click(`${card} .moment-add`);
    check("review: one click bookmarks it, puts it in no docket, and opens the picker",
      [await until(counts, [1, 0]), await r.locator(".bm-menu .bm-find").count()], [[1, 0], 1]);
    await r.keyboard.type("Thursday");
    await r.click(`.bm-menu button:has-text('New docket “Thursday”')`);
    check("review: a name typed in the picker makes that docket with it inside", await until(counts, [1, 1]), [1, 1]);
    const dk = await dbOne(`SELECT key, title FROM ${T("docket")}`);
    const box = `.bm-menu label:has-text("Thursday") input`;
    check("review: the picker shows the dockets it is in, ticked", await r.isChecked(box), true);
    await r.uncheck(box);
    check("review: unticking takes it out of the docket and keeps the bookmark", await until(counts, [1, 0]), [1, 0]);
    await r.check(box);
    await until(counts, [1, 1]);
    await r.keyboard.press("Escape");
    check("review: Escape closes the picker", await r.locator(".bm-menu").count(), 0);
    const line = '.transcript li.line:has-text("Line said at 0:50.")';
    await r.click(`${line} .line-add`);
    await r.check(`.bm-menu label:has-text("Thursday") input`);
    check("review: a transcript line goes into a docket in the same click's picker", await until(counts, [2, 2]), [2, 2]);
    await shot(r, "review-docket");
    await r.keyboard.press("Escape");
    await r.click(`${card} .moment-add`);
    check("review: its ✓ opens the picker again, whose remove says which dockets it leaves",
      await r.locator(`.bm-menu button.danger`).textContent(), "Remove bookmark (and from Thursday)");
    await r.keyboard.press("Escape");
    await r.click('.transcript li.line:has-text("Line said at 0:10.") .line-add');
    await until(counts, [3, 2]);
    await r.keyboard.press("Escape");
    await r.click('.transcript li.line:has-text("Line said at 0:05.") .line-add');
    await until(counts, [4, 2]);
    await r.keyboard.press("Escape");

    /* A team makes a docket a show: with forty more, the picker still
       draws a handful and finds the rest by name. */
    await dbAdmin.query(`INSERT INTO ${T("docket")} (workspace, key, title, updated_at)
      SELECT '${WS}', 'docket:many' || i, 'Show ' || i, now() - make_interval(days => i) FROM generate_series(1, 40) i`);
    await r.click('.transcript li.line:has-text("Line said at 0:05.") .line-add');
    await r.waitForFunction(() => document.querySelector(".bm-menu .bm-none")?.textContent.includes("more"), null, { timeout: 10000 }).catch(() => {});
    check("review: of 41 dockets the picker draws six, the most recently changed first, and says how many more",
      [await r.locator(".bm-menu .bm-rows label").allTextContents(), (await r.locator(".bm-menu .bm-none").allTextContents()).join(" ")],
      [["Thursday", "Show 1", "Show 2", "Show 3", "Show 4", "Show 5"], "35 more: type to find one."]);
    await shot(r, "picker-many");
    await r.keyboard.type("Show 17");
    await r.waitForFunction(() => document.querySelectorAll(".bm-menu .bm-rows label").length === 1, null, { timeout: 10000 }).catch(() => {});
    await r.keyboard.press("Enter");
    check("review: typing finds any docket, and Enter puts it there",
      await until(async () => n("docket_entry", `WHERE docket_id = (SELECT id FROM ${T("docket")} WHERE title = 'Show 17')`), 1), 1);
    await r.keyboard.press("Escape");
    await r.context().close();

    const all = await open("/dockets");
    await all.waitForSelector(".bm-item-row", { timeout: 15000 });
    check("dockets: a grid by default, a page of 30, the one just used first, and the rest behind Show more",
      [await all.locator(".bm-grid").count(), await all.locator(".bm-item-row").count(), await all.locator(".bm-item-row .dk-title").first().textContent(),
       (await all.locator("button.show-more").allTextContents()).join(" ")], [1, 30, "Show 17", "Show 11 more (11 not shown)"]);
    /* laid out like the bookmarks: an order, a cover, a menu each, select to delete several */
    await shot(all, "dockets");
    await all.click(".rail-item:has-text('Name')");
    await all.waitForFunction(() => document.querySelector(".bm-item-row .dk-title")?.textContent === "Show 1", null, { timeout: 10000 }).catch(() => {});
    check("dockets: ordered by name", (await all.locator(".bm-item-row .dk-title").allTextContents()).slice(0, 3), ["Show 1", "Show 10", "Show 11"]);
    check("dockets: an empty one says so instead of a cover", await all.locator(".bm-item-row").first().locator(".bm-empty").count(), 1);
    await all.click("button[aria-label='Actions for Show 1']");
    await all.click(".menu-item:has-text('Rename')");
    await all.fill(".dialog input", "Show one");
    await all.click(".dialog button:has-text('Rename')");
    check("dockets: renamed from its menu", await until(async () => (await dbOne(`SELECT title FROM ${T("docket")} WHERE key = 'docket:many1'`)).title, "Show one"), "Show one");
    const dy0 = Math.round((await all.locator(".bm-item-row").first().boundingBox()).y);
    await all.click("button[aria-label='Select']");
    check("dockets: Select turns the header row into the selection's controls, and nothing below moves",
      [await all.locator(".bm-head .pick-count").textContent(), Math.round((await all.locator(".bm-item-row").first().boundingBox()).y) - dy0], ["0 selected", 0]);
    await shot(all, "dockets-select");
    await all.check("input[aria-label='Select Show 10']");
    await all.check("input[aria-label='Select Show 11']");
    await all.click(".bm-head button:has-text('Delete')");
    await all.click(".dialog button:has-text('Delete dockets')");
    check("dockets: several deleted at once", await until(async () => n("docket", "WHERE key IN ('docket:many10', 'docket:many11')"), 0), 0);
    await all.click("button[aria-label='Done']");
    await all.fill(".find input", "show 3");
    await all.waitForFunction(() => document.querySelectorAll(".bm-item-row").length === 11, null, { timeout: 10000 }).catch(() => {});
    check("dockets: a search finds them by name", await all.locator(".bm-item-row").count(), 11);
    await all.fill(".find input", "thursday");
    await all.waitForFunction(() => document.querySelectorAll(".bm-item-row").length === 1, null, { timeout: 10000 }).catch(() => {});
    check("dockets: the cover is its first clip's frame",
      (await all.locator(".bm-item-row .bm-img").evaluateAll((els) => els.map((e) => e.getAttribute("src"))))[0] ?? null, "/api/frame/clipvideo01/80");
    await all.context().close();
    await dbAdmin.query(`DELETE FROM ${T("docket")} WHERE key LIKE 'docket:many%'`);

    const bm = await open("/bookmarks");
    await bm.waitForSelector(".saved-group", { timeout: 15000 });
    check("bookmarks: each shows the dockets it is in", (await bm.locator(".bm-item-row .dtag").allTextContents()).sort(), ["Thursday", "Thursday"]);
    const by0 = Math.round((await bm.locator(".bm-item-row").first().boundingBox()).y);
    await bm.click("button[aria-label='Select']");
    check("bookmarks: Select turns the header row into the selection's controls, and nothing below moves",
      [await bm.locator(".bm-head .pick-count").textContent(), Math.round((await bm.locator(".bm-item-row").first().boundingBox()).y) - by0], ["0 selected", 0]);
    await bm.check("input[aria-label='Select the bookmark at 0:10']");
    await bm.check("input[aria-label='Select the bookmark at 1:20']");
    await bm.click("button:has-text('Add to docket…')");
    await bm.keyboard.type("Friday");
    await bm.click(`.bm-menu button:has-text('New docket “Friday”')`);
    const friday = async () => (await dbAdmin.query(`SELECT b.key FROM ${T("docket_entry")} e JOIN ${T("bookmark")} b ON b.id = e.bookmark_id
      JOIN ${T("docket")} d ON d.id = e.docket_id WHERE d.title = 'Friday' ORDER BY b.key`)).rows.map((x) => x.key);
    check("bookmarks: several ticked go into a new docket at once, from the same picker",
      await until(friday, ["clipvideo01@10", "clipvideo01@80#dramatic"]), ["clipvideo01@10", "clipvideo01@80#dramatic"]);
    await bm.click("button[aria-label='Done']");
    check("bookmarks: Done puts the boxes away", await bm.locator(".bm-item-row input[type=checkbox]").count(), 0);
    /* frames, filters, a menu per bookmark, two layouts */
    check("bookmarks: each shows the frame at its start, on the keyframe step",
      (await bm.locator(".bm-item-row .bm-img").evaluateAll((els) => els.map((e) => e.getAttribute("src"))))[0] ?? null, "/api/frame/clipvideo01/5");
    const rail = async () => bm.locator(".bm-rail .rail-item").evaluateAll((els) => els.map((e) => [e.querySelector(".rail-name").textContent, e.querySelector(".rail-n").textContent]));
    check("bookmarks: the filters count each trait, lines under their own name, and those in no docket",
      await rail(), [["No trait", "3"], ["Dramatic", "1"], ["Not in a docket yet", "1"]]);
    const shown = () => bm.locator(".bm-item-row .bm-range").allTextContents();
    await bm.click(".rail-item:has-text('Dramatic')");
    await bm.waitForFunction(() => document.querySelectorAll(".bm-item-row").length === 1, null, { timeout: 10000 }).catch(() => {});
    check("bookmarks: a trait filter shows that trait only, its time range beside the trait", await shown(), ["1:20–1:30"]);
    await bm.click(".rail-item:has-text('Dramatic')");
    await bm.click(".rail-item:has-text('Not in a docket yet')");
    await bm.waitForFunction(() => document.querySelectorAll(".bm-item-row").length === 1, null, { timeout: 10000 }).catch(() => {});
    check("bookmarks: not in a docket yet shows what still needs a home", await shown(), ["0:05–0:10"]);
    await bm.click("button[aria-label='Actions for the bookmark at 0:05']");
    await bm.click(".menu-item:has-text('Add to docket…')");
    await bm.check(`.bm-menu label:has-text("Friday") input`);
    check("bookmarks: its own menu adds it to a docket",
      await until(async () => n("docket_entry", `WHERE bookmark_id = (SELECT id FROM ${T("bookmark")} WHERE key = 'clipvideo01@5')`), 1), 1);
    await bm.keyboard.press("Escape");
    await bm.click(".rail-item:has-text('Not in a docket yet')");
    /* copying turns the menu's place into a tick: no line appears, nothing moves */
    await bm.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    const top = async () => Math.round((await bm.locator(".bm-item-row").first().boundingBox()).y);
    const y0 = await top();
    await bm.click("button[aria-label='Actions for the bookmark at 0:05']");
    await bm.click(".menu-item:has-text('Copy link at 0:05')");
    await bm.waitForSelector(".bm-copied", { timeout: 3000 }).catch(() => {});
    check("bookmarks: Copy link turns its button to a tick, and nothing moves",
      [await bm.locator(".bm-copied").count(), await top() - y0, await bm.evaluate(() => navigator.clipboard.readText())],
      [1, 0, "https://www.youtube.com/watch?v=clipvideo01&t=5s"]);
    check("bookmarks: the header says how many, from how many media, and nothing else",
      await bm.locator(".bm-head .meta span").allTextContents(), ["4 bookmarks", "from 1 media"]);
    check("bookmarks: a grid by default", [await bm.locator(".bm-grid").count() > 0, await bm.locator(".bm-list").count()], [true, 0]);
    await shot(bm, "bookmarks-grid");
    await bm.click(".seg button[aria-label='List']");
    await bm.reload({ waitUntil: "load" });
    await bm.waitForSelector(".bm-item-row", { timeout: 15000 }).catch(() => {});
    check("bookmarks: the list, once chosen, remembered on reload", [await bm.locator(".bm-list").count() > 0, await bm.locator(".bm-grid").count()], [true, 0]);
    await shot(bm, "bookmarks");
    await bm.context().close();

    const d = await open(`/dockets/${encodeURIComponent(dk.key)}`);
    await d.waitForSelector("ol.clips li.clip", { timeout: 15000 });
    await d.click("button:has-text('Add from bookmarks')");
    await d.waitForSelector(".dialog .add-item", { timeout: 10000 }).catch(() => {});
    check("docket: Add from bookmarks offers only those not in it yet",
      (await d.locator(".dialog .add-item .mono").allTextContents()).sort(), ["0:05", "0:10"]);
    await d.check(".dialog label:has-text('0:10') input");
    await d.click(".dialog button:has-text('Add 1')");
    check("docket: adds from bookmarks", await until(async () => n("docket_entry", `WHERE docket_id = (SELECT id FROM ${T("docket")} WHERE title = 'Thursday')`), 3), 3);
    await d.waitForFunction(() => document.querySelectorAll("ol.clips li.clip").length === 3, null, { timeout: 10000 }).catch(() => {});
    await d.click("button[aria-label='Move clip 2 up']");
    const order = async () => (await dbAdmin.query(`SELECT b.key FROM ${T("docket_entry")} e JOIN ${T("bookmark")} b ON b.id = e.bookmark_id
      JOIN ${T("docket")} k ON k.id = e.docket_id WHERE k.title = 'Thursday' ORDER BY e.position`)).rows.map((x) => x.key);
    check("docket: its clips reorder", (await until(order, ["clipvideo01@50", "clipvideo01@80#dramatic", "clipvideo01@10"]))[0], "clipvideo01@50");
    await d.locator("ol.clips li.clip").nth(0).locator(".note-field input").fill("cold open");
    check("docket: a note for this show lands on the entry, not on the bookmark",
      [await until(async () => (await dbOne(`SELECT note FROM ${T("docket_entry")} WHERE note <> ''`))?.note, "cold open"), await n("bookmark", "WHERE note <> ''")],
      ["cold open", 0]);
    await shot(d, "docket");
    await d.context().close();

    /* sixty more bookmarks: a page shows the newest fifty, a search finds any */
    await dbAdmin.query(`INSERT INTO ${T("bookmark")} (workspace, key, external_id, title, kind, span, quote, created_at)
      SELECT '${WS}', 'embedonly01@' || i, 'embedonly01', 'Only on YouTube', 'line', jsonb_build_object('start', i, 'end', i + 5),
             CASE WHEN i = 7 THEN 'the needle' ELSE 'hay ' || i END, now() - make_interval(days => i) FROM generate_series(1, 60) i`);
    const many = await open("/bookmarks");
    await many.waitForSelector(".saved-group", { timeout: 15000 });
    check("bookmarks: of 64, the newest 50, saying how many there are, the rest behind Show more",
      [await many.locator(".bm-item-row").count(), (await many.locator(".bm-head .meta span").first().textContent()),
       (await many.locator("button.show-more").allTextContents()).join(" ")], [50, "64 bookmarks", "Show 14 more (14 not shown)"]);
    await many.click("button.show-more");
    await many.waitForFunction(() => document.querySelectorAll(".bm-item-row").length === 64, null, { timeout: 10000 }).catch(() => {});
    check("bookmarks: Show more draws the rest", [await many.locator(".bm-item-row").count(), await many.locator("button.show-more").count()], [64, 0]);
    await many.fill(".find input", "needle");
    await many.waitForFunction(() => document.querySelectorAll(".bm-item-row").length === 1, null, { timeout: 10000 }).catch(() => {});
    check("bookmarks: a search finds an old one by its words", [await many.locator(".bm-quote").allTextContents(),
      await many.locator(".bm-head .meta span").first().textContent()], [["“the needle”"], "1 of 64 bookmarks"]);
    await many.context().close();
    /* the search box's timer held until after the click, as on a slow machine */
    const quick = await open("/bookmarks");
    await quick.addInitScript(() => {
      const real = window.setTimeout;
      window.held = [];
      window.setTimeout = (f, ms, ...rest) => (ms === 200 ? (window.held.push(f), 0) : real(f, ms, ...rest));
    });
    await quick.reload();
    await quick.click("button.show-more", { timeout: 15000 });
    await quick.waitForFunction(() => document.querySelectorAll(".bm-item-row").length === 64, null, { timeout: 10000 }).catch(() => {});
    await quick.evaluate(() => window.held.forEach((f) => f()));
    await quick.waitForTimeout(500);
    check("bookmarks: Show more pressed as the page opens is not undone", await quick.locator(".bm-item-row").count(), 64);
    await quick.context().close();
    await dbAdmin.query(`DELETE FROM ${T("bookmark")} WHERE key LIKE 'embedonly01@%'`);
  }
  }

  if (on("library")) {
  const cards = async (pg) => (await pg.locator(".ccard").evaluateAll((els) =>
    els.map((el) => [el.querySelector(".ctitle").textContent, el.querySelector(".csub").textContent])));
  /* Adding media: links and files in, named while importing, the traits and
     options chosen, the cost seen, then processing started; all through the
     write key. */
  {
    const mine = await traitRows();
    await setTraits([{ ...mine[0], short: "Custom short" }, ...mine.slice(1)]);
    const lib = await open("/");
    check("library: the top bar has its tabs and nothing else: no Add media, no privacy pill",
      [await lib.locator(".tabs a").allTextContents(), await lib.locator(".top a.btn-primary").count(), await lib.locator(".top .pill").count()],
      [["Library", "Bookmarks", "Dockets", "Traits"], 0, 0]);
    check("library: no add box, no side panel, no trait list",
      [await lib.locator("textarea#links").count(), await lib.locator(".side").count(), await lib.locator(".side-trait").count()], [0, 0, 0]);
    check("library: a grid of All media, each collection, and the unfiled, each with its count",
      await cards(lib), [["All media", "4 media"], ["Archive", "3 media"], ["Unfiled", "1 media"]]);
    check("library: a collection's cover shows its newest, with a picture only where the service gives one",
      await lib.locator(".ccard", { hasText: "Archive" }).locator(".cover span").evaluateAll((els) => els.map((el) => el.style.backgroundImage.includes("/api/cover/"))),
      [false, true, true]);
    check("library: a cover comes from this app's own address, fetched from where the service says; none where it gives none, or gives a page",
      await lib.evaluate(async () => Promise.all(["clipvideo01", "storedonly01", "embedonly01"].map(async (id) => {
        const r = await fetch(`/api/cover/${id}`);
        return [r.status, r.headers.get("content-type")?.startsWith("image/") ?? false];
      }))).then((got) => [got, api.covers.includes("clipvideo01")]),
      [[[200, true], [404, false], [404, false]], true]);
    await shot(lib, "library");
    await lib.click("button:has-text('New collection')");
    await lib.fill(".dialog input", "  Pitch ideas ");
    await lib.click(".dialog button:has-text('Create')");
    await lib.waitForURL(/\/c\/2$/, { timeout: 15000 });
    check("library: a new collection is made, and opens empty",
      [add.collectionCalls.map((c) => [c.what, c.title]), await lib.locator("h1").textContent(), await lib.locator(".empty").textContent()],
      [[["create", "Pitch ideas"]], "Pitch ideas", "This collection is empty. Add media to it."]);
    check("library: adding from a collection adds into it",
      await lib.locator(".bm-head a.btn-primary").getAttribute("href"), "/add?collection=2");
    await lib.click(".bm-head a.btn-primary");
    await lib.waitForSelector("#collection", { timeout: 15000 });
    check("library: ...and the add page opens with that collection chosen", await lib.locator("#collection").inputValue(), "2");
    await lib.context().close();

    /* a title far longer than a card, to see that nothing leaves its card */
    const LONG = "The Occult's Secret World (Black Magic, Human Sacrifice, and Nazi Rituals) and a great deal more besides";
    add.titles.set("clipvideo01", LONG);
    const wide = await open("/c/1");
    await wide.waitForSelector(".bm-grid .media-item", { timeout: 15000 });
    const spill = await wide.locator(".bm-grid > li").evaluateAll((cards) => cards.flatMap((card) => {
      const box = card.getBoundingClientRect();
      return [...card.querySelectorAll("*")].filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && !el.closest(".menu-pop") && (r.right > box.right + 1 || r.left < box.left - 1);
      }).map((el) => el.className || el.tagName);
    }));
    check("collection: a long title shortens inside its card, and nothing else leaves a card either",
      [spill, await wide.locator(".media-item .mtitle", { hasText: "great deal" }).evaluate((el) => el.scrollWidth > el.clientWidth)], [[], true]);
    await wide.context().close();
    add.titles.delete("clipvideo01");
    add.momentReads.length = 0;
    const col = await open("/c/1");
    const titles = () => col.locator(".media-item .mtitle").allTextContents();
    check("collection: lists only its media, newest first, as a grid, with no Review button on an item",
      [await titles(), await col.locator(".bm-grid").count(), await col.locator(".media-item .btn-small").count()],
      [["Stored, not on YouTube", "Only on YouTube", "A stored recording"], 1, 0]);
    /* what a media is heavy in, instead of bars that said nothing */
    const rows = await traitRows();
    const short = (slug) => rows.find((t) => t.slug === slug).short;
    check("collection: a processed media counts its moments by trait, the most first",
      await col.locator(".media-item", { hasText: "A stored recording" }).locator(".tally").allTextContents(),
      [`${short("dramatic")} 2`, `${short("wry")} 1`]);
    check("collection: a page of media is counted in one call to the service, not one per media",
      add.momentReads, ["counts:3"]);
    check("collection: a title opens the player",
      await col.locator(".media-item a.mtitle").first().getAttribute("href"), "/v/storedonly01");
    await col.click(".bm-rail .rail-item:has-text('Name')");
    await col.waitForURL(/sort=name/, { timeout: 10000 });
    await col.waitForFunction(() => document.querySelector(".media-item .mtitle")?.textContent === "A stored recording", null, { timeout: 10000 });
    check("collection: sorted by name", await titles(), ["A stored recording", "Only on YouTube", "Stored, not on YouTube"]);
    await col.fill(".bm-rail .find input", "only");
    await col.waitForURL(/q=only/, { timeout: 10000 });
    await col.waitForFunction(() => document.querySelectorAll(".media-item").length === 1, null, { timeout: 10000 });
    check("collection: found by name", await titles(), ["Only on YouTube"]);
    await col.fill(".bm-rail .find input", "");
    await col.waitForFunction(() => document.querySelectorAll(".media-item").length === 3, null, { timeout: 10000 });
    await col.click(".bm-rail .rail-item:has-text('Not processed')");
    await col.waitForURL(/state=unprocessed/, { timeout: 10000 });
    await col.waitForSelector(".empty", { timeout: 10000 });
    check("collection: a state filter narrows it, and each says how many it holds",
      [await col.locator(".empty").textContent(), await col.locator(".bm-rail .rail-n").allTextContents()],
      ["Nothing here matches.", ["3", "0", "0", "3", "0"]]);
    await col.click(".bm-rail .rail-item:has-text('All')");
    await col.waitForFunction(() => document.querySelectorAll(".media-item").length === 3, null, { timeout: 10000 });
    await col.click("button[aria-label='Actions for Stored, not on YouTube']");
    check("collection: a row's menu holds Review, Edit and Delete",
      await col.locator(".menu-pop .menu-item").allTextContents(), ["Review", "Edit", "Delete"]);
    await shot(col, "collection");
    await col.click(".menu-pop .menu-item:has-text('Delete')");
    await col.waitForSelector(".dialog", { timeout: 5000 });
    await col.click(".dialog button:has-text('Delete')");
    await col.waitForFunction(() => document.querySelectorAll(".media-item").length === 2, null, { timeout: 15000 });
    check("collection: deleting from the menu asks, then deletes on the service",
      [add.deletes.filter((d) => d.id === "storedonly01").map((d) => d.what), await titles()],
      [["media"], ["A stored recording", "Only on YouTube"]]);
    const cy0 = Math.round((await col.locator(".media-item").first().boundingBox()).y);
    await col.click("button[aria-label='Select']");
    check("collection: Select turns the header row into the selection's controls, and nothing below moves",
      [await col.locator(".bm-head .pick-count").textContent(), Math.round((await col.locator(".media-item").first().boundingBox()).y) - cy0], ["0 selected", 0]);
    await col.check("input[aria-label='Select Only on YouTube']");
    await col.click(".bm-head button:has-text('Move to…')");
    await col.click(".dialog button:has-text('Pitch ideas')");
    await col.waitForFunction(() => document.querySelectorAll(".media-item").length === 1, null, { timeout: 15000 }).catch(() => {});
    check("collection: several moved to another collection at once",
      [add.filings.map((f) => [f.id, f.to]), await titles()], [[["embedonly01", 2]], ["A stored recording"]]);
    add.filings.length = 0;
    await col.context().close();

    const a = await open("/add");
    const deletedBefore = add.deletes.length;
    const had = await traitRows();
    const slugs = had.map((t) => t.slug);
    const before = had.map((t) => [t.slug, t.short]);
    check("add: the sections are not numbered", await a.locator(".step-n").count(), 0);
    check("add: nothing starts until a collection is chosen",
      [await a.locator(".cost-total").textContent(), await a.locator(".bottom-bar button.btn-primary").isDisabled()],
      ["Choose a collection first.", true]);
    await a.fill("#links", "https://www.youtube.com/watch?v=newvideo001\nhttps://www.youtube.com/@somechannel");
    await a.click("text=Add links");
    await a.waitForSelector(".refused li", { timeout: 10000 });
    check("add: each link is asked for as one media, catalogue-only; one naming many is refused with the service's own reason",
      [await a.locator(".refused li").textContent(), add.calls.filter((c) => c.path === "/admin/content").map((c) => c.body)],
      ["https://www.youtube.com/@somechannel: this link names many media (a channel or a list), not one",
       [{ uri: "https://www.youtube.com/watch?v=newvideo001", capabilities: [], kind: "work" },
        { uri: "https://www.youtube.com/@somechannel", capabilities: [], kind: "work" }]]);
    await a.waitForSelector(".item.ready", { timeout: 20000 });
    check("add: once read, the media shows its name, editable, and its length",
      [await a.locator(".item.ready .title-field input").inputValue(), await a.locator(".item.ready .item-state").textContent()],
      ["Video newvideo001", "10:00"]);
    await a.fill(".item.ready .title-field input", "Renamed by the team");
    await a.press(".item.ready .title-field input", "Enter");
    await a.waitForFunction(() => document.querySelector(".field-note")?.textContent === "Saved", null, { timeout: 10000 });
    check("add: a name changed while importing is saved on the service",
      add.renames.map((r) => [r.id, r.title]), [["newvideo001", "Renamed by the team"]]);
    check("add: nothing is filed, and nothing can start, before a collection is chosen",
      [add.filings.length, await a.locator(".bottom-bar button.btn-primary").isDisabled()], [0, true]);
    await a.selectOption("#collection", "new");
    await a.fill("#collection-name", "Session 288");
    await a.click("button:has-text('Create')");
    await a.waitForFunction(() => document.querySelector("#collection")?.selectedOptions[0]?.textContent === "Session 288", null, { timeout: 10000 });
    for (let t = 0; t < 50 && !add.filings.length; t++) await new Promise((r) => setTimeout(r, 100));
    check("add: a collection made here is chosen, and the media read so far is filed in it",
      [add.collectionCalls.at(-1).title, add.filings.map((f) => [f.id, f.to])], ["Session 288", [["newvideo001", 3]]]);
    await a.waitForFunction(() => document.querySelector(".cost-total")?.textContent?.includes("$"), null, { timeout: 15000 });
    const first = add.estimates.at(-1).body;
    check("add: the estimate asks for the moment finder with every trait ticked, each sent as its words",
      [first.capabilities, first.params.trait_findings.traits.map((t) => t.slug), first.params.trait_findings.traits[0]],
      [["trait_findings"], slugs, { slug: had[0].slug, name: had[0].name, definition: had[0].definition }]);
    await a.locator(".check", { hasText: had[0].name }).locator("input").uncheck();
    await a.waitForTimeout(1200);
    check("add: unticking a trait asks for an estimate without it",
      add.estimates.at(-1).body.params.trait_findings.traits.map((t) => t.slug), slugs.slice(1));
    check("add: what runs is an advanced option, folded away", await a.locator("details.fold").getAttribute("open"), null);
    await a.click("details.fold summary");
    const tr = a.locator(".cap", { hasText: "Transcript" });
    check("add: what the moment finder needs is ticked and locked, and says why",
      [await tr.locator("input").isChecked(), await tr.locator("input").isDisabled(), await tr.locator(".cap-note").getAttribute("data-tip")],
      [true, true, "Needed by Findings by trait"]);
    await a.click("text=New trait");
    await a.fill(".new-trait input", "Awkward silence");
    await a.fill(".new-trait textarea", "Nobody speaks for several seconds after something lands badly.");
    await a.click("text=Add trait");
    await a.waitForSelector(".check:has-text('Awkward silence') input:checked", { timeout: 10000 });
    check("add: a new trait is kept in the app beside the others, every one as it was, and nothing is written to the service",
      [(await traitRows()).map((t) => [t.slug, t.short]), add.traitPuts.length], [[...before, ["awkward-silence", "Awkward silence"]], 0]);
    await a.setInputFiles("input[type=file]", { name: "Session 288 raw.webm", mimeType: "video/webm", buffer: CLIP });
    await a.waitForFunction(() => document.querySelectorAll(".item.ready").length === 2, null, { timeout: 30000 });
    const up = add.calls.find((c) => c.path === "/admin/content/upload");
    check("add: a file is streamed whole to the service, named from its file, its type left to the service",
      [up.bytes, up.q.suffix, up.q.type ?? null, up.q.title, /^session-288-raw-[a-f0-9]{8}$/.test(up.q.external_id)],
      [CLIP.length, "webm", null, "Session 288 raw", true]);
    /* a long recording is bigger than the 10 MB a body that passes through middleware is held to */
    const BIG = 12 * 1024 * 1024;
    const bigStatus = await a.evaluate(async (n) => (await fetch("/api/add/upload?name=long%20call.mp3", { method: "POST",
      headers: { "content-type": "application/octet-stream" }, body: new Uint8Array(n) })).status, BIG);
    const big = add.calls.filter((c) => c.path === "/admin/content/upload").at(-1);
    check("add: a file over 10 MB reaches the service whole, not cut at the framework's limit",
      [bigStatus, big.q.suffix, big.bytes], [200, "mp3", BIG]);
    /* not one of this flow's media: forgotten, so the checks after count what the page added */
    add.pending.delete(big.q.external_id);
    add.extent.delete(big.q.external_id);
    const foreign = await fetch(`http://localhost:${PORT_SITE}/api/add/upload?name=x.mp3`, { method: "POST",
      headers: { origin: "https://elsewhere.example", "content-type": "application/octet-stream" }, body: new Uint8Array(16) });
    check("add: an upload from another site is still refused, by the route itself", foreign.status, 403);
    for (let t = 0; t < 50 && add.filings.length < 2; t++) await new Promise((r) => setTimeout(r, 100));
    check("add: a media that arrives later is filed as soon as it is one",
      add.filings.map((f) => [f.id, f.to]), [["newvideo001", 3], [up.q.external_id, 3]]);
    await shot(a, "add");
    await a.setInputFiles("input[type=file]", { name: "unreadable.mp4", mimeType: "video/mp4", buffer: Buffer.from("not a video") });
    await a.waitForFunction(() => document.querySelectorAll(".item.ready").length === 3, null, { timeout: 30000 });
    await a.waitForTimeout(1200);
    check("add: a media of unknown length says so, and the cost is unknown, never free",
      [await a.locator(".item.ready .item-state").nth(2).textContent(), (await a.locator(".cost-total").textContent()).startsWith("Not known")],
      ["length unknown", true]);
    const unreadable = add.calls.filter((c) => c.path === "/admin/content/upload").at(-1).q.external_id;
    await a.locator(".item").nth(2).locator("button.btn-text").click();
    await a.waitForFunction(() => document.querySelectorAll(".item").length === 2, null, { timeout: 10000 });
    for (let t = 0; t < 50 && add.deletes.length === deletedBefore; t++) await new Promise((r) => setTimeout(r, 100));
    check("add: removing a media from the import deletes it on the service",
      add.deletes.slice(deletedBefore).filter((d) => d.what === "media").map((d) => d.id), [unreadable]);
    await a.waitForTimeout(1200);
    await a.click(".bottom-bar button.btn-primary");
    await a.waitForURL(/\/c\/3\?state=processing$/, { timeout: 15000 });
    await a.waitForSelector(".chip-state.processing", { timeout: 10000 });
    await shot(a, "library-processing");
    const made = add.requests.at(-1).body;
    check("add: processing starts with exactly what was chosen, and the library shows it",
      [made.capabilities, made.content_ids.length, made.params.trait_findings.traits.map((t) => t.slug),
       await a.locator(".chip-state.processing").count()],
      [["trait_findings"], 2, [...slugs.slice(1), "awkward-silence"], 2]);
    check("library: an upload never asks YouTube for a thumbnail, whatever its id",
      [await a.locator(".media-item").evaluateAll((els) => els.map((el) => !!el.querySelector(".bm-frame img[src*='ytimg']"))),
       [...add.pending.keys()].some((id) => /^[\w-]{11}$/.test(id))], [[false, false], true]);
    await a.context().close();
  }

  /* Back from an import asks first; discarding deletes what was added. */
  {
    const d = await open("/add");
    await d.fill("#links", "https://www.youtube.com/watch?v=discardme01");
    await d.click("text=Add links");
    await d.waitForSelector(".item.ready", { timeout: 20000 });
    await d.click(".bottom-bar button:has-text('Back')");
    await d.waitForSelector(".dialog", { timeout: 5000 });
    await shot(d, "discard");
    check("discard: Back asks before discarding",
      await d.locator(".dialog h2").textContent(), "Discard this import?");
    await d.click(".dialog button:has-text('Keep editing')");
    check("discard: keeping goes on editing", [await d.locator(".dialog").count(), new URL(d.url()).pathname], [0, "/add"]);
    await d.click(".bottom-bar button:has-text('Back')");
    await d.click(".dialog button:has-text('Discard')");
    await d.waitForURL((u) => new URL(u).pathname === "/", { timeout: 15000 });
    check("discard: confirming deletes the import on the service",
      add.deletes.filter((x) => x.id === "discardme01").map((x) => x.what), ["media"]);
    await d.context().close();
  }

  /* Edit: what has run, run again, delete. */
  {
    const e = await open("/media/clipvideo01");
    check("edit: the media's collection is shown", await e.locator("#collection").inputValue(), "1");
    await e.selectOption("#collection", { label: "Session 288" });
    for (let t = 0; t < 50 && add.filings.at(-1)?.id !== "clipvideo01"; t++) await new Promise((r) => setTimeout(r, 100));
    check("edit: moving it to another collection is saved at once", [add.filings.at(-1).id, add.filings.at(-1).to], ["clipvideo01", 3]);
    const state = (name) => e.locator(".cap", { hasText: name }).locator(".run-state").textContent();
    check("edit: each step says whether it ran", [await state("Transcript"), await state("Faces")], ["Done", "Not run"]);
    await e.locator(".cap", { hasText: "Transcript" }).locator("input").check();
    await e.locator(".cap", { hasText: "Faces" }).locator("input").check();
    check("edit: a done step ticked says it runs again", await state("Transcript"), "Runs again");
    await e.waitForTimeout(1200);
    await shot(e, "edit");
    check("edit: the estimate counts what runs again",
      [add.estimates.at(-1).body.params?.rerun, await e.locator(".cost-total").textContent()],
      [["transcription"], "Free: nothing chosen is paid, or it is already done."]);
    await e.click(".bottom-bar button.btn-primary");
    await e.waitForURL(/\/c\/3\?state=processing$/, { timeout: 15000 });
    const run = add.requests.at(-1).body;
    check("edit: running again asks for it explicitly, beside what never ran",
      [run.capabilities, run.params.rerun], [["transcription", "faces"], ["transcription"]]);
    await e.context().close();
    const x = await open("/media/clipvideo01");
    await x.click(".bottom-bar button:has-text('Delete')");
    await x.waitForSelector(".dialog", { timeout: 5000 });
    await x.click(".dialog button:has-text('Delete')");
    await x.waitForURL((u) => new URL(u).pathname === "/", { timeout: 15000 });
    check("edit: delete asks, then deletes on the service",
      add.deletes.filter((d) => d.id === "clipvideo01").map((d) => d.what), ["media"]);
    await x.context().close();
  }
  /* A collection renamed, then deleted: its media stay, unfiled. */
  {
    const r = await open("/c/3");
    await r.click("button[aria-label='Actions for Session 288']");
    await r.click(".menu-pop .menu-item:has-text('Rename')");
    await r.fill(".dialog input", "Session 288 (raw)");
    await r.click(".dialog button:has-text('Rename')");
    await r.waitForFunction(() => document.querySelector("h1")?.textContent?.startsWith("Session 288 (raw)"), null, { timeout: 10000 });
    check("collections: renamed from its menu", add.collectionCalls.at(-1), { what: "rename", id: 3, title: "Session 288 (raw)", key: WRITE_KEY });
    await r.click("button[aria-label='Actions for Session 288 (raw)']");
    await r.click(".menu-pop .menu-item:has-text('Delete collection')");
    await r.waitForSelector(".dialog", { timeout: 5000 });
    check("collections: deleting one says its media stay",
      await r.locator(".dialog-body").textContent(), "Only the collection goes. Its 2 media stay in the library, unfiled.");
    await r.click(".dialog button:has-text('Delete collection')");
    await r.waitForURL((u) => new URL(u).pathname === "/", { timeout: 15000 });
    await r.waitForSelector(".ccard", { timeout: 10000 });
    check("collections: once deleted, its media are unfiled, not gone",
      [add.collectionCalls.at(-1).what, (await cards(r)).find((c) => c[0] === "Unfiled")], ["delete", ["Unfiled", "3 media"]]);
    await r.context().close();
  }
  }
  if (on("traits")) {
  /* The traits page writes traits, the app's own: one change at a
     time, against the list as it is, saying what each costs. */
  {
    await setTraits([
      { slug: "disputed", name: "Disputed speech", short: "Disputed", color: "#FF7A3D", definition: "Said to provoke." },
      { slug: "dramatic", name: "Dramatic conversation", short: "Dramatic", color: "#5AA9FF", definition: "Talking themselves deeper." },
      { slug: "wry", name: "Wry on screen", short: "Wry", color: "#EBCB62", definition: "Something odd in the picture." }]);
    const t = await open("/traits");
    const names = () => t.locator(".trait-item .trait-name").allTextContents();
    const put = async () => (await traitRows()).map((x) => [x.slug, x.name, x.color]);
    check("traits: the workspace's traits, in lane order, as a grid by default",
      [await names(), await t.locator(".bm-grid").count()], [["Disputed speech", "Dramatic conversation", "Wry on screen"], 1]);
    await t.click('button[aria-label="Actions for Wry on screen"]');
    await t.click('.menu-item:has-text("Edit")');
    await t.click('label.swatch[data-tip="#C792EA"]');
    check("traits: a new colour alone is said to cost nothing",
      [await t.locator(".trait-form .cost").textContent(), await t.locator(".trait-form .cost.warn").count()],
      ["Only the colour or the short label changes: the analysis never uses them, so this costs nothing.", 0]);
    await t.fill(".trait-form textarea", "Something odd in the picture, or a sign held up.");
    check("traits: new words for the judge are said to be a new version, paid only on a re-read someone asks for",
      [(await t.locator(".trait-form .cost.warn").textContent()).includes("paid, and happens only when someone asks"), await t.locator(".trait-form .cost.warn").count()], [true, 1]);
    /* meanwhile a teammate adds one: the edit must not erase it */
    await dbAdmin.query(`INSERT INTO ${T("trait")} (workspace, slug, name, short, color, definition) VALUES ($1, 'teammate', 'A teammate''s trait', 'Teammate', '#89DDFF', 'Theirs.')`, [WS]);
    await t.click('.trait-form button:has-text("Save")');
    await t.waitForSelector(".trait-form", { state: "detached", timeout: 10000 }).catch(() => {});
    check("traits: shown by name, and its menu has no Move: traits have no order to keep",
      [await names(), await t.locator('button[aria-label="Actions for Wry on screen"]').count(), await t.locator(".trait-item .mono").count()],
      [["A teammate's trait", "Disputed speech", "Dramatic conversation", "Wry on screen"], 1, 0]);
    await t.click('button[aria-label="Actions for Wry on screen"]');
    check("traits: Edit and Delete only", await t.locator(".menu-item").allTextContents(), ["Edit", "Delete"]);
    await t.keyboard.press("Escape");
    check("traits: an edit keeps the slug the moments name, and a teammate's trait added meanwhile",
      (await put()), [["disputed", "Disputed speech", "#FF7A3D"], ["dramatic", "Dramatic conversation", "#5AA9FF"],
              ["wry", "Wry on screen", "#C792EA"], ["teammate", "A teammate's trait", "#89DDFF"]]);
    await t.click('button:has-text("New trait")');
    await t.fill('.trait-form input[placeholder="Product shown"]', "Awkward silence");
    await shot(t, "trait-form");
    await t.fill(".trait-form textarea", "Nobody speaks for several seconds after something lands badly.");
    await t.click('.trait-form button:has-text("Add trait")');
    await t.waitForFunction(() => [...document.querySelectorAll(".trait-item .trait-name")].some((h) => h.textContent === "Awkward silence"), null, { timeout: 10000 }).catch(() => {});
    check("traits: a new one goes at the end, with a slug from its name", (await put()).at(-1).slice(0, 2), ["awkward-silence", "Awkward silence"]);
    await t.click('button[aria-label="Actions for A teammate\'s trait"]');
    await t.click('.menu-item:has-text("Delete")');
    check("traits: deleting says its moments are hidden, not erased",
      (await t.locator(".dialog-body").textContent()).includes("hidden, not erased"), true);
    await t.click('.dialog button:has-text("Delete trait")');
    await t.waitForFunction(() => document.querySelectorAll(".trait-item").length === 4, null, { timeout: 10000 }).catch(() => {});
    check("traits: deleted", await names(), ["Awkward silence", "Disputed speech", "Dramatic conversation", "Wry on screen"]);
    await shot(t, "traits");
    await t.click("button[aria-label='Select']");
    await t.check("input[aria-label='Select Wry on screen']");
    await t.check("input[aria-label='Select Awkward silence']");
    await t.click(".bm-head button:has-text('Delete')");
    await t.click('.dialog button:has-text("Delete traits")');
    await t.waitForFunction(() => document.querySelectorAll(".trait-item").length === 2, null, { timeout: 10000 }).catch(() => {});
    check("traits: several deleted at once, one change each against the list as it is",
      [await names(), (await put()).map((x) => x[0])], [["Disputed speech", "Dramatic conversation"], ["disputed", "dramatic"]]);
    await t.context().close();
  }
  }
  check("the app never wrote a trait to the service: they are its own", add.traitPuts, []);
  /* across the whole run, so only a whole run can say it */
  if (!ONLY.length) check("every write to the service carried the write key, never the read token",
    [...new Set([...add.calls, ...add.estimates, ...add.requests, ...add.renames, ...add.deletes,
      ...add.filings, ...add.collectionCalls].map((c) => c.key))],
    [WRITE_KEY]);
} catch (err) {
  FAILED.push(`  FAIL the run stopped: ${String(err?.message ?? err).split("\n")[0]}`);
} finally {
  await b.close();
  stop();
  await dbAdmin.query(`DROP SCHEMA IF EXISTS "${DB_SCHEMA}" CASCADE`).catch(() => {});
  await dbAdmin.end().catch(() => {});
}
for (const f of FAILED) console.log(f);
console.log(`\n${PASS} passed, ${FAILED.length} failed`);
process.exit(FAILED.length ? 1 : 0);
