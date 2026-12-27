import { apply, bookmarkUrl, docketText, entries, docketsOf, isText, linkAt, parseBookmark, parseScope, reviewAt, scopeQuery, whereAt, EMPTY } from "../lib/bookmarks.ts";

let PASS = 0;
const FAILED = [];
const check = (name, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) PASS += 1;
  else FAILED.push(`  FAIL ${name}\n        got  ${g}\n        want ${w}`);
};

const B = (t, extra = {}) => ({ key: `vid00000001@${t}#dramatic`, external_id: "vid00000001", title: "Session 288", start: t, end: t + 10,
  kind: "moment", trait: { short: "Dramatic", color: "#5AA9FF" }, quote: `at ${t}`, who: "Elena", note: "", href: null, ...extra });
const run = (...ops) => ops.reduce(apply, EMPTY);

check("saving twice keeps one bookmark", run({ op: "save", bookmark: B(10) }, { op: "save", bookmark: B(10) }).bookmarks.length, 1);
check("a bookmark that ends before it starts is not saved", run({ op: "save", bookmark: B(10, { end: 5 }) }).bookmarks, []);
check("an older saved moment reads back: no kind, a trait, so a moment",
  parseBookmark({ key: "x@1", external_id: "x", start: 1, end: 2, trait: { short: "D", color: "#fff" } }).kind, "moment");

const s1 = run({ op: "docket.create", key: "docket:a", title: "Thursday" }, { op: "docket.create", key: "docket:b", title: "Friday" },
  { op: "docket.add", docket: "docket:a", bookmark: B(10) }, { op: "docket.add", docket: "docket:b", bookmark: B(10) },
  { op: "docket.add", docket: "docket:a", bookmark: B(30) });
check("adding to a docket saves the bookmark once, and two dockets can point at it",
  [s1.bookmarks.length, docketsOf(s1, B(10).key).map((d) => d.title)], [2, ["Thursday", "Friday"]]);
const s2 = apply(s1, { op: "docket.remove", docket: "docket:a", key: B(10).key });
check("taking it out of one docket keeps the bookmark and the other docket",
  [s2.bookmarks.length, docketsOf(s2, B(10).key).map((d) => d.title)], [2, ["Friday"]]);
const s3 = apply(s1, { op: "unsave", key: B(10).key });
check("unsaving it takes it out of every docket", [s3.bookmarks.length, s3.dockets.map((d) => d.entries.length)], [1, [1, 0]]);

const s4 = [{ op: "entry.span", docket: "docket:a", key: B(10).key, start: 12, end: 18 },
            { op: "entry.note", docket: "docket:a", key: B(10).key, note: "cold open" }].reduce(apply, s1);
check("a show's trim and note change that show only, not the bookmark",
  [entries(s4, s4.dockets[0])[0].start, entries(s4, s4.dockets[1])[0].start, s4.bookmarks[0].start, s4.bookmarks[0].note],
  [12, 10, 10, ""]);
const s5 = apply(s1, { op: "docket.order", docket: "docket:a", keys: [B(30).key] });
check("an order names what it moves; the rest follows", s5.dockets[0].entries.map((e) => e.key), [B(30).key, B(10).key]);

check("a docket as text: title, media, then each clip with its time, quote, link and note; a clip with no link of its own leads to its review here",
  docketText(s4, s4.dockets[0]),
  ["THURSDAY", "Session 288", "", '1  0:12  "at 10"', "   /v/vid00000001?t=12", "   Note: cold open",
   '2  0:30  "at 30"', "   /v/vid00000001?t=30"].join("\n"));
check("a bookmark's own link wins; without one it is this app's review, at its time, from wherever the app runs",
  [bookmarkUrl({ href: "https://host.example/m?at=5", external_id: "x", start: 5 }, "https://app.example"),
   bookmarkUrl({ href: null, external_id: "a b", start: 12.9 }, "https://app.example")],
  ["https://host.example/m?at=5", "https://app.example/v/a%20b?t=12"]);
check("a media's link pattern takes the second, never a negative one",
  [linkAt("https://host.example/w?v=x&t={t}", 61.7), linkAt("https://host.example/w#t={t}s", -3)],
  ["https://host.example/w?v=x&t=61", "https://host.example/w#t=0s"]);

/* a slice holds only some dockets: adding to one it did not hold shows it at once, named */
const slice = { ...EMPTY, total: 7 };
const s6 = apply(slice, { op: "docket.add", docket: "docket:z", title: "Show 300", bookmark: B(10) });
check("adding to a docket the slice did not hold shows it, with its title, and counts the new bookmark",
  [s6.dockets.map((d) => [d.title, d.entries.map((e) => e.key)]), s6.total], [[["Show 300", [B(10).key]]], 8]);
check("removing a bookmark the slice holds counts it gone; one it did not hold changes no count",
  [apply(s6, { op: "unsave", key: B(10).key }).total, apply(slice, { op: "unsave", key: B(10).key }).total], [7, 7]);

const back = (sc) => parseScope(new URLSearchParams(scopeQuery(sc)));
check("a slice's address reads back as the same slice, whatever the characters",
  [back({ recording: "a&b=c" }), back({ docket: "docket:1#x" }), back({ q: "100% & more", limit: 50 })],
  [{ recording: "a&b=c" }, { docket: "docket:1#x" }, { q: "100% & more", limit: 50 }]);
check("a filtered search reads back with its traits, the empty one included, and not-in-a-docket",
  back({ q: "", limit: 50, traits: ["Wry & odd", ""], loose: true }), { q: "", limit: 50, traits: ["Wry & odd", ""], loose: true });
check("a page is 1 to 500, 50 when not a number or none",
  ["-3", "9999", "x", "0", "20"].map((l) => parseScope(new URLSearchParams(`q=&limit=${l}`)).limit), [1, 500, 50, 50, 20]);
check("an address naming nothing is no slice", parseScope(new URLSearchParams("counts=1")), null);

/* a document's bookmarks: placed in characters, with where they are */
const F = (extra = {}) => ({ key: "doc01@120.00#bold", external_id: "doc01", title: "A paper", start: 120, end: 160, kind: "finding",
  trait: { short: "Bold", color: "#5AA9FF" }, quote: "a daring line", who: null, note: "", href: null, place: { cite: "p. 3", page: 3 }, ...extra });
const P = (extra = {}) => ({ ...F({ key: "doc01#p40", kind: "passage", trait: null, start: 40, end: 400, quote: "a whole passage", place: { cite: "\u00b6 2", page: null } }), ...extra });
check("a document's finding and passage read back with where they are; a page that is not one is none",
  [parseBookmark(F()).place, parseBookmark(P()).place, parseBookmark(F({ place: { cite: "p. 3", page: 0.5 } })).place],
  [{ cite: "p. 3", page: 3 }, { cite: "\u00b6 2", page: null }, { cite: "p. 3", page: null }]);
check("a document's bookmark without where it is is not one",
  [parseBookmark(F({ place: null })), parseBookmark(P({ place: { page: 2 } }))], [null, null]);
check("only a document's kinds are placed in characters", [isText(F()), isText(P()), isText(B(10)), isText(B(10, { kind: "line" }))],
  [true, true, false, false]);
check("a document's bookmark is shown by its citation, a timed one by its time",
  [whereAt(F()), whereAt(P()), whereAt(B(75))], ["p. 3", "\u00b6 2", "1:15"]);
check("a document's bookmark opens on its passage, never at a time or the source's own link",
  [reviewAt(F()), bookmarkUrl(F({ href: "https://elsewhere.example/x" }), "https://app.example"), reviewAt(B(75))],
  ["/v/doc01?at=120", "https://app.example/v/doc01?at=120", "/v/vid00000001?t=75"]);
const doc = run({ op: "save", bookmark: F() }, { op: "docket.create", key: "docket:d", title: "Reading" },
  { op: "docket.add", docket: "docket:d", bookmark: F() }, { op: "docket.add", docket: "docket:d", bookmark: B(75) },
  { op: "span", key: F().key, start: 1, end: 2 }, { op: "entry.span", docket: "docket:d", key: F().key, start: 1, end: 2 });
check("a document's bookmark is a passage, not a range to trim, in the library or in a docket",
  [[doc.bookmarks[0].start, doc.bookmarks[0].end], [doc.dockets[0].entries[0].start, doc.dockets[0].entries[0].end]], [[120, 160], [null, null]]);
check("a docket as text cites a document's clip by its page",
  docketText(doc, doc.dockets[0]).split("\n").filter((l) => /^\d/.test(l)), ['1  p. 3  "a daring line"', '2  1:15  "at 75"']);

console.log(`bookmarks: ${PASS} passed, ${FAILED.length} failed`);
if (FAILED.length) { console.log(FAILED.join("\n")); process.exit(1); }
