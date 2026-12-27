/* A browser can refuse storage outright (private windows, blocked site data,
   a full quota): each must read as nothing to import, and never throw. */
import { browserStorage, readRaw, writeRaw, parseJson } from "../lib/store.ts";
import { parseBookmark } from "../lib/bookmarks.ts";
import { marks, youtubeId, joinWin } from "../lib/text.ts";

let PASS = 0;
const FAILED = [];
const check = (name, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) PASS += 1;
  else FAILED.push(`  FAIL ${name}\n        got  ${g}\n        want ${w}`);
};

const refusing = {
  getItem() { throw new Error("SecurityError"); },
  setItem() { throw new Error("QuotaExceededError"); },
};
const memory = () => {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); } };
};

check("no window, no storage", browserStorage(), null);
check("a refusing read is null, not a throw", readRaw(refusing, "k"), null);
check("no storage at all reads null", readRaw(null, "k"), null);
check("a refusing write reports false", writeRaw(refusing, "k", "v"), false);
check("no storage writes nothing", writeRaw(null, "k", "v"), false);
const ok = memory();
check("a working write reports true", writeRaw(ok, "k", "v"), true);
check("and reads back", readRaw(ok, "k"), "v");
check("half-written JSON reads as null", parseJson('{"title":'), null);
check("nothing stored reads as null", parseJson(null), null);
// what a refusing browser holds reads as no bookmark, never a throw
check("a refusing browser reads as no bookmark",
  parseBookmark(parseJson(readRaw(refusing, "any.key"))), null);

const show = (ps) => ps.map((p) => (p.hit ? `[${p.text}]` : p.text)).join("");
check("every occurrence is marked", show(marks("Hand job, handjob, HAND", "hand")), "[Hand] job, [hand]job, [HAND]");
check("a regex character is literal", show(marks("a.b axb", ".")), "a[.]b axb");
check("an empty query marks nothing", show(marks("words", "  ")), "words");
check("no match is one plain piece", marks("words", "zzz"), [{ text: "words", hit: false }]);

check("a youtu.be link", youtubeId("https://youtu.be/P6pis9anjcY?t=0"), "P6pis9anjcY");
check("a watch link", youtubeId("https://www.youtube.com/watch?v=samplevid01&t=5"), "samplevid01");
check("v= after another parameter", youtubeId("https://www.youtube.com/watch?feature=x&v=samplevid01"), "samplevid01");
check("any other source has no id", youtubeId("https://media.example/v/9"), null);
check("no link, no id", youtubeId(null), null);


const L = (t) => ({ t, text: `line ${t}` });
const a = { start: 300, window: 300, lines: [L(300), L(450), L(590)] };
const later = { start: 590, window: 300, lines: [L(590), L(700)] };
const earlier = { start: 0, window: 300, lines: [L(10), L(290)] };
check("a later stretch joins on after: the lines in order, the shared one once",
  joinWin(a, later), { start: 300, window: 590, lines: [L(300), L(450), L(590), L(700)] });
check("an earlier one joins on before", joinWin(a, earlier), { start: 0, window: 600, lines: [L(10), L(290), L(300), L(450), L(590)] });
check("every stretch read stays, however long the read", joinWin(joinWin(a, later), earlier).lines.length, 6);

console.log(`store: ${PASS} passed, ${FAILED.length} failed`);
if (FAILED.length) { console.log(FAILED.join("\n")); process.exit(1); }
