/* Against a real Postgres, in a schema of its own that is dropped afterwards:
   SHOWDONE_TEST_DATABASE_URL, or the local one CI also runs. */
import pg from "pg";
import { mkdtempSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate, apply, slice, docketList, counts, fillLinks, MIGRATIONS } from "../lib/bookmarksdb.ts";
import { importTraits, traitApply, traitList } from "../lib/traitsdb.ts";
import { keepWaveform, keptWaveform } from "../lib/waveformsdb.ts";

let PASS = 0;
const FAILED = [];
const check = (name, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) PASS += 1;
  else FAILED.push(`  FAIL ${name}\n        got  ${g}\n        want ${w}`);
};

if (!process.env.SHOWDONE_TEST_DATABASE_URL) {
  console.error("SHOWDONE_TEST_DATABASE_URL is not set: name a Postgres these checks can create and drop a schema in");
  process.exit(2);
}
const URL_ = process.env.SHOWDONE_TEST_DATABASE_URL;
const SCHEMA = `app_test_${process.pid}`;
const admin = new pg.Client({ connectionString: URL_ });
try { await admin.connect(); } catch (e) {
  console.log(`  FAIL no Postgres at ${URL_.replace(/:[^:@/]+@/, ":***@")}: ${e.message}. Set SHOWDONE_TEST_DATABASE_URL.`);
  process.exit(1);
}
await admin.query(`CREATE SCHEMA "${SCHEMA}"`);
const pool = new pg.Pool({ connectionString: URL_, options: `-c search_path=${SCHEMA}` });

const B = (t, extra = {}) => ({ key: `vid00000001@${t}#dramatic`, external_id: "vid00000001", title: "Show 1", start: t, end: t + 10,
  kind: "moment", trait: { short: "Dramatic", color: "#5AA9FF" }, quote: `at ${t}`, who: "Elena", note: "", href: null, ...extra });
const keys = (s) => s.bookmarks.map((b) => b.key);
const rec = (ws = "w", ext = "vid00000001") => slice(pool, ws, { recording: ext });
const dk = (key) => slice(pool, "w", { docket: key });
const byTitle = (ds) => ds.map((d) => [d.title, d.entries.map((e) => e.key)]).sort((a, b) => a[0].localeCompare(b[0]));

try {
  /* The first rundown, as a database had it, with one moment saved twice: under
     an older key without the trait, and under today's, carrying a note. */
  const first = mkdtempSync(join(tmpdir(), "app-mig-"));
  copyFileSync(join(MIGRATIONS, "0001_rundown.sql"), join(first, "0001_rundown.sql"));
  await migrate(pool, first);
  await pool.query(`INSERT INTO rundown (id, workspace, title) VALUES (1, 'w', '')`);
  await pool.query(`INSERT INTO clip (rundown_id, ref, external_id, title, start_s, end_s, quote, note, trait, position) VALUES
    (1, 'vid00000001@214.20', 'vid00000001', 'Show 1', 214.2, 259.2, 'q', '', '{"short":"Dramatic","color":"#5AA9FF"}', 0),
    (1, 'vid00000001@416.33', 'vid00000001', 'Show 1', 416.33, 442.01, 'a line', '', NULL, 1),
    (1, 'vid00000001@214.20#dramatic', 'vid00000001', 'Show 1', 214.2, 259.2, 'q', 'fffff', '{"short":"Dramatic","color":"#5AA9FF"}', 2)`);

  const twice = await Promise.all([migrate(pool), migrate(pool)]);
  check("two instances starting at once: the new migrations run once, the other finds them done",
    twice.map((a) => a.length).sort(), [0, 5]);
  const moved = await rec();
  check("the rundown's clips become bookmarks; a moment saved twice is one, under today's key, keeping its note",
    moved.bookmarks.map((b) => [b.key, b.kind, b.note]).sort(),
    [["vid00000001@214.20#dramatic", "moment", "fffff"], ["vid00000001@416.33", "line", ""]]);
  check("...and the rundown's tables are gone",
    (await pool.query(`SELECT to_regclass('${SCHEMA}.clip') AS c, to_regclass('${SCHEMA}.rundown') AS r`)).rows[0], { c: null, r: null });
  await pool.query("DELETE FROM bookmark");

  await apply(pool, "w", [{ op: "save", bookmark: B(10) }, { op: "save", bookmark: B(10) }]);
  check("saving the same thing twice is one bookmark", (await rec()).bookmarks.length, 1);

  await apply(pool, "w", [{ op: "docket.create", key: "docket:a", title: "Thursday" },
    { op: "docket.create", key: "docket:b", title: "Friday" }, { op: "docket.add", docket: "docket:a", bookmark: B(10) },
    { op: "docket.add", docket: "docket:a", bookmark: B(30) }, { op: "docket.add", docket: "docket:b", bookmark: B(10) }]);
  let s = await rec();
  check("adding to dockets saves once; a bookmark can be in two dockets",
    [keys(s), byTitle(s.dockets)], [[B(10).key, B(30).key], [["Friday", [B(10).key]], ["Thursday", [B(10).key, B(30).key]]]]);

  await apply(pool, "w", [{ op: "entry.span", docket: "docket:a", key: B(10).key, start: 12, end: 18 },
    { op: "entry.note", docket: "docket:a", key: B(10).key, note: "cold open" }]);
  s = await dk("docket:a");
  check("a show's trim and note stay on that docket's entry; the bookmark keeps its own",
    [s.dockets[0].entries[0], (await dk("docket:b")).dockets[0].entries[0], s.bookmarks[0].start, s.bookmarks[0].note],
    [{ key: B(10).key, note: "cold open", start: 12, end: 18 }, { key: B(10).key, note: "", start: null, end: null }, 10, ""]);

  /* this browser knows 10 and 30; a teammate added 50 meanwhile */
  await apply(pool, "w", [{ op: "docket.add", docket: "docket:a", bookmark: B(50) }]);
  await apply(pool, "w", [{ op: "docket.order", docket: "docket:a", keys: [B(30).key, B(10).key] }]);
  s = await dk("docket:a");
  check("an order names what it moves; one it did not know of goes after; the docket's slice follows its order",
    [s.dockets[0].entries.map((e) => e.key), keys(s)], [[B(30).key, B(10).key, B(50).key], [B(30).key, B(10).key, B(50).key]]);

  await apply(pool, "w", [{ op: "docket.remove", docket: "docket:a", key: B(30).key }]);
  check("taking a clip out of a docket keeps the bookmark",
    [keys(await rec()).includes(B(30).key), (await dk("docket:a")).dockets[0].entries.length], [true, 2]);
  await apply(pool, "w", [{ op: "unsave", key: B(10).key }]);
  check("unsaving takes it out of every docket",
    [(await dk("docket:a")).dockets[0].entries.map((e) => e.key), (await dk("docket:b")).dockets[0].entries], [[B(50).key], []]);
  await apply(pool, "w", [{ op: "docket.delete", key: "docket:a" }]);
  check("deleting a docket keeps its bookmarks; its slice is then empty",
    [(await dk("docket:a")).dockets, keys(await rec())], [[], [B(30).key, B(50).key]]);

  let refused = null;
  try { await apply(pool, "w", [{ op: "note", key: B(50).key, note: "lands" }, { op: "span", key: B(50).key, start: 9, end: 3 }]); }
  catch (e) { refused = e.message; }
  check("a bookmark ending before it starts is refused, and nothing else in that batch lands",
    [refused, (await rec()).bookmarks.find((b) => b.key === B(50).key).note], ["a bookmark ends after it starts", ""]);

  check("another workspace sees none of it", await rec("other"), { bookmarks: [], dockets: [], aside: {}, total: 0 });

  await apply(pool, "w", [{ op: "aside", external_id: "vid00000001", ref: "m1" }]);
  check("set-aside moments are kept per recording, and come with that recording only",
    [(await rec()).aside, (await rec("w", "vid00000002")).aside], [{ vid00000001: ["m1"] }, {}]);

  await Promise.all([0, 1, 2, 3].map((i) => apply(pool, "race", [{ op: "save", bookmark: B(100 + i) }, { op: "docket.create", key: "docket:same", title: "One" }])));
  check("four people at once: every bookmark, one docket",
    [(await rec("race")).bookmarks.length, (await docketList(pool, "race", "", 50)).dockets.length], [4, 1]);

  /* Slices: a page reads its part of the workspace, never the whole. */
  const C = (t, extra = {}) => B(t, { key: `vid00000002@${t}`, external_id: "vid00000002", title: "Show 2", kind: "line", trait: null,
    quote: `line ${t}`, ...extra });
  await apply(pool, "s", [{ op: "docket.create", key: "docket:mix", title: "Mixed" },
    { op: "docket.add", docket: "docket:mix", bookmark: B(10) }, { op: "docket.add", docket: "docket:mix", bookmark: C(20) },
    { op: "save", bookmark: C(40, { note: "100% the best" }) }, { op: "save", bookmark: C(60, { quote: "100 percent" }) }]);
  s = await rec("s", "vid00000002");
  check("a recording's slice: its bookmarks only, and of a docket mixing recordings only its own entries, while counting the workspace",
    [keys(s), s.dockets.map((d) => d.entries.map((e) => e.key)), s.total], [[C(20).key, C(40).key, C(60).key], [[C(20).key]], 4]);
  const page = await slice(pool, "s", { q: "", limit: 2 });
  check("the newest page: newest first, cut at the limit, saying how many there are and from how many recordings",
    [keys(page), page.matched, page.recordings], [[C(60).key, C(40).key], 4, 2]);
  check("a search reads % as a character, not as anything",
    keys(await slice(pool, "s", { q: "100%", limit: 50 })), [C(40).key]);
  check("a search finds the words said, and a recording by its id",
    [keys(await slice(pool, "s", { q: "LINE 2", limit: 50 })), (await slice(pool, "s", { q: "vid00000001", limit: 50 })).matched],
    [[C(20).key], 1]);

  await apply(pool, "s", [{ op: "entry.span", docket: "docket:mix", key: B(10).key, start: 10, end: 13 }]);
  for (const [key, title] of [["docket:old", "Show 101"], ["docket:new", "Show 102"], ["docket:x", "Not Show 1"]]) {
    await apply(pool, "s", [{ op: "docket.create", key, title }]);
  }
  /* touching the oldest moves it up: the picker offers the docket being worked on */
  await apply(pool, "s", [{ op: "docket.add", docket: "docket:mix", bookmark: C(60) }]);
  const recent = await docketList(pool, "s", "", 3);
  check("dockets: most recently changed first, cut at the limit, saying how many there are",
    [recent.dockets.map((d) => d.title), recent.matched], [["Mixed", "Not Show 1", "Show 102"], 4]);
  check("dockets: a docket's clips and their length, using the show's own trim",
    (({ key, title, clips, seconds, media, first }) => ({ key, title, clips, seconds, media, first }))(recent.dockets[0]),
    { key: "docket:mix", title: "Mixed", clips: 3, seconds: 23, media: 2,
      first: { external_id: "vid00000001", start: 10, href: null, kind: "moment", page: null } });
  check("dockets: sorted by name, or newest made, when asked",
    [(await docketList(pool, "s", "", 50, "name")).dockets.map((d) => d.title), (await docketList(pool, "s", "", 50, "created")).dockets.map((d) => d.title)],
    [["Mixed", "Not Show 1", "Show 101", "Show 102"], ["Not Show 1", "Show 102", "Show 101", "Mixed"]]);
  check("dockets: an empty one has no cover", (await docketList(pool, "s", "Show 101", 5)).dockets[0].first, null);
  check("dockets: a title starting with the search comes before one only containing it",
    (await docketList(pool, "s", "show 1", 50)).dockets.map((d) => d.title), ["Show 102", "Show 101", "Not Show 1"]);
  /* filters: s holds B(10) (Dramatic, in Mixed), C(20), C(40), C(60) (lines; 20 and 60 in Mixed) */
  const f = await slice(pool, "s", { q: "", limit: 50 });
  check("facets: each trait label with its colour and count, lines under none, and how many are in no docket",
    [f.facets.traits, f.facets.loose], [[{ short: "", color: null, n: 3 }, { short: "Dramatic", color: "#5AA9FF", n: 1 }], 1]);
  check("a trait filter keeps that label only; \"\" keeps those with none",
    [keys(await slice(pool, "s", { q: "", limit: 50, traits: ["Dramatic"] })), (await slice(pool, "s", { q: "", limit: 50, traits: [""] })).matched],
    [[B(10).key], 3]);
  check("not in a docket yet: only those no docket holds",
    keys(await slice(pool, "s", { q: "", limit: 50, loose: true })), [C(40).key]);
  check("facets follow the search, not the filters",
    (await slice(pool, "s", { q: "line", limit: 50, traits: ["Dramatic"] })).facets, { traits: [{ short: "", color: null, n: 2 }], loose: 1 });
  /* a bookmark kept with no link had one built from its id: once, each media's pattern fills it */
  await apply(pool, "l", [{ op: "save", bookmark: B(61.7, { key: "tube@61#x", external_id: "tube" }) },
                          { op: "save", bookmark: B(5, { key: "up@5#x", external_id: "up" }) },
                          { op: "save", bookmark: B(9, { key: "own@9#x", external_id: "tube", href: "https://kept.example/9" }) }]);
  const hrefs = async () => Object.fromEntries((await pool.query("SELECT key, href FROM bookmark WHERE workspace = 'l' ORDER BY key")).rows.map((r) => [r.key, r.href]));
  const asked = [];
  const pattern = async (id) => { asked.push(id); return id === "tube" ? "https://host.example/w?v=tube&t={t}" : null; };
  check("links: while the service cannot answer, nothing is filled and the pass is tried again",
    [await fillLinks(pool, "l", async () => { throw new Error("down"); }), (await hrefs())["tube@61#x"]], [false, null]);
  check("links: each media's own address at the bookmark's second; one with no outside link keeps none; a link already kept stays",
    [await fillLinks(pool, "l", pattern), await hrefs()],
    [true, { "own@9#x": "https://kept.example/9", "tube@61#x": "https://host.example/w?v=tube&t=61", "up@5#x": null }]);
  asked.length = 0;
  check("links: and only once, so a media with none is not asked about on every read",
    [await fillLinks(pool, "l", pattern), asked], [false, []]);
  /* traits are the app's: the archive's list is brought in once, then changed here only */
  const old = { traits: [{ slug: "dramatic", name: "Dramatic conversation", short: "Dramatic", color: "#5AA9FF", definition: "Unhinged." }] };
  check("traits: nothing to import while the archive cannot say; it tries again later",
    [await importTraits(pool, "t", async () => null), await traitList(pool, "t")], [false, []]);
  check("traits: the archive's list is brought in once",
    [await importTraits(pool, "t", async () => old), (await traitList(pool, "t")).map((t) => [t.slug, t.short])], [true, [["dramatic", "Dramatic"]]]);
  await traitApply(pool, "t", { op: "delete", slug: "dramatic" });
  check("traits: and never again, so deleting every one does not bring them back",
    [await importTraits(pool, "t", async () => old), await traitList(pool, "t")], [false, []]);
  await traitApply(pool, "t", { op: "add", name: "Loud", definition: "Two voices." });
  await traitApply(pool, "t", { op: "add", name: "Quiet", definition: "None." });
  await traitApply(pool, "t", { op: "edit", slug: "loud", name: "Loud", short: "L", definition: "Two voices." });
  check("traits: an edit keeps the slug and changes the words; an add comes after",
    (await traitList(pool, "t")).map((t) => [t.slug, t.short]), [["loud", "L"], ["quiet", "Quiet"]]);
  let bad = null;
  try { await traitApply(pool, "t", { op: "add", name: "loud", definition: "x" }); } catch (e) { bad = e.message; }
  check("traits: a change that cannot be made is refused and changes nothing",
    [bad, (await traitList(pool, "t")).length], ["There is already a trait called loud.", 2]);
  check("traits: per workspace", await traitList(pool, "other"), []);

  check("library counts: bookmarks per recording", Object.entries(await counts(pool, "s")).sort(), [["vid00000001", 1], ["vid00000002", 3]]);

  /* a document's bookmarks: saved with where they are, never trimmed, and taking no time in a docket */
  const F = { key: "doc01@120.00#bold", external_id: "doc01", title: "A paper", start: 120, end: 160, kind: "finding",
    trait: { short: "Bold", color: "#5AA9FF" }, quote: "a daring line", who: null, note: "", href: null, place: { cite: "p. 3", page: 3 } };
  const P = { ...F, key: "doc01#p40", kind: "passage", trait: null, start: 40, end: 400, quote: "a whole passage", place: { cite: "p. 1", page: 1 } };
  await apply(pool, "d", [{ op: "save", bookmark: F }, { op: "save", bookmark: P },
    { op: "docket.create", key: "docket:read", title: "Reading" },
    { op: "docket.add", docket: "docket:read", bookmark: P }, { op: "docket.add", docket: "docket:read", bookmark: F },
    { op: "docket.add", docket: "docket:read", bookmark: B(10) },
    { op: "span", key: F.key, start: 1, end: 2 }, { op: "entry.span", docket: "docket:read", key: P.key, start: 1, end: 2 }]);
  const docs = (await slice(pool, "d", { recording: "doc01" })).bookmarks.sort((a, b) => a.start - b.start);
  check("documents: a finding and a passage are saved, each read back with where it is",
    docs.map((b) => [b.kind, b.start, b.end, b.place]), [["passage", 40, 400, { cite: "p. 1", page: 1 }], ["finding", 120, 160, { cite: "p. 3", page: 3 }]]);
  const read = await slice(pool, "d", { docket: "docket:read" });
  check("documents: neither is trimmed, in the library or in a docket",
    read.dockets[0].entries.map((e) => [e.key, e.start, e.end]), [[P.key, null, null], [F.key, null, null], [B(10).key, null, null]]);
  const listed = (await docketList(pool, "d", "", 5)).dockets[0];
  check("documents: a docket counts their clips, its time only the timed ones, and its cover is a document's page",
    [listed.clips, listed.seconds, listed.first], [3, 10, { external_id: "doc01", start: 40, href: null, kind: "passage", page: 1 }]);

  /* a recording's waveform, kept by the app */
  const none = await keptWaveform(pool, "w", "rec01");
  await keepWaveform(pool, "w", "rec01", { perS: 10, peaks: Uint8Array.from([0, 128, 255]) });
  const firstKept = await keptWaveform(pool, "w", "rec01");
  await keepWaveform(pool, "w", "rec01", { perS: 10, peaks: Uint8Array.from([7]) });
  check("waveforms: none until kept, kept byte for byte, made again in place, and one workspace's not another's",
    [none, firstKept && [firstKept.perS, [...firstKept.peaks]], [...(await keptWaveform(pool, "w", "rec01")).peaks], await keptWaveform(pool, "other", "rec01")],
    [null, [10, [0, 128, 255]], [7], null]);
} finally {
  await pool.end();
  await admin.query(`DROP SCHEMA "${SCHEMA}" CASCADE`);
  await admin.end();
}

console.log(`db: ${PASS} passed, ${FAILED.length} failed`);
if (FAILED.length) { console.log(FAILED.join("\n")); process.exit(1); }
