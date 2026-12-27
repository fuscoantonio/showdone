/* The app's traits: read from what it imported, changed one at a time,
   and sent to the archive as the words they are judged by. */
import { asked, parseTraits, traitFor, applyTraitOp, judged, byName, laneOrder, moveLane } from "../lib/traits.ts";
import { analysedTraits, knownMoments } from "../lib/moments.ts";

let PASS = 0;
const FAILED = [];
const check = (name, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) PASS += 1;
  else FAILED.push(`  FAIL ${name}\n        got  ${g}\n        want ${w}`);
};

const slugs = (ts) => ts.map((t) => t.slug);
const declared = [{ slug: "loud", name: "Shouting match", short: "Loud", color: "#FF7A3D", definition: "Two voices over each other." }];

check("a request carries a trait's words, not its look", asked(declared[0]),
  { slug: "loud", name: "Shouting match", definition: "Two voices over each other." });

check("the answer's traits", parseTraits({ traits: declared }), declared);
check("an empty answer is an empty list", parseTraits({ traits: [] }), []);
check("the old lenses field is not read", parseTraits({ lenses: declared }), []);
check("a trait without a colour is dropped",
  parseTraits({ traits: [{ slug: "x", name: "X" }, ...declared] }).map((t) => t.slug), ["loud"]);
check("a missing short name is the name",
  parseTraits({ traits: [{ slug: "x", name: "Long name", color: "#5AA9FF" }] })[0].short, "Long name");
check("a trait a moment names but the list lacks draws grey under its slug",
  [traitFor(declared, "gone").name, traitFor(declared, "gone").color], ["gone", "#A9AEB6"]);

/* One change at a time, against the list as the server has it. */
const L = [
  { slug: "disputed", name: "Disputed speech", short: "Disputed", color: "#FF7A3D", definition: "about disputed" },
  { slug: "dramatic", name: "Dramatic conversation", short: "Dramatic", color: "#5AA9FF", definition: "about dramatic" },
  { slug: "wry", name: "Wry on screen", short: "Wry on screen", color: "#EBCB62", definition: "about wry" },
];
const raises = (fn) => { try { fn(); return null; } catch (e) { return e.message; } };
const added = applyTraitOp(L, { op: "add", name: "Awkward silence", definition: "Nobody speaks." });
check("adding: a slug from the name, the name as short label, a colour not in use, at the end",
  added.at(-1), { slug: "awkward-silence", name: "Awkward silence", short: "Awkward silence", definition: "Nobody speaks.", color: "#8BD17C" });
check("adding a name already there is refused, whatever its case",
  raises(() => applyTraitOp(L, { op: "add", name: "dramatic CONVERSATION", definition: "x" })), "There is already a trait called dramatic CONVERSATION.");
check("a trait needs a name and a description",
  raises(() => applyTraitOp(L, { op: "add", name: "  ", definition: "x" })), "A trait needs a name and a description.");
const edited = applyTraitOp(L, { op: "edit", slug: "dramatic", name: "Unhinged", short: "", color: "#c792ea", definition: "New words." });
check("editing keeps the slug the moments name, its place, and takes the new words and colour",
  [edited.map((t) => t.slug), edited[1]], [["disputed", "dramatic", "wry"],
   { slug: "dramatic", name: "Unhinged", short: "Unhinged", color: "#C792EA", definition: "New words." }]);
check("editing one a teammate deleted says so, and changes nothing",
  raises(() => applyTraitOp(L, { op: "edit", slug: "gone", name: "x", definition: "y" })), "That trait is gone: someone may have deleted it.");
check("a colour is #RRGGBB", raises(() => applyTraitOp(L, { op: "edit", slug: "wry", name: "W", definition: "d", color: "red" })), "A colour is #RRGGBB.");
check("deleting takes it out; deleting one already gone is nothing",
  [applyTraitOp(L, { op: "delete", slug: "wry" }).map((t) => t.slug), applyTraitOp(L, { op: "delete", slug: "gone" }).length],
  [["disputed", "dramatic"], 3]);
check("traits have no order to change: a move is not a change", raises(() => applyTraitOp(L, { op: "move", slug: "wry", by: -1 })), "Not a change to the traits.");
const T3 = [{ ...L[2], name: "wry on screen" }, L[0], L[1]];
check("a list shows them by name, whatever their case and wherever they were declared",
  byName(T3).map((t) => t.slug), ["disputed", "dramatic", "wry"]);
check("lanes: dragged first, in that order; the rest by name; a slug no longer declared is dropped",
  laneOrder(T3, ["wry", "gone"]).map((t) => t.slug), ["wry", "disputed", "dramatic"]);
check("lanes: dropping one onto another puts it in that one's place",
  [moveLane(["a", "b", "c", "d"], "d", "b"), moveLane(["a", "b", "c", "d"], "a", "c")], [["a", "d", "b", "c"], ["b", "c", "a", "d"]]);
check("the judge reads the name and the description, never the colour or the short label",
  [judged(L[1], { ...L[1], color: "#000000", short: "D" }), judged(L[1], { ...L[1], name: "Other" }), judged(L[1], { ...L[1], definition: "Other" })],
  [false, true, true]);

/* the archive serves every moment of every trait it was asked: the app keeps its own */
const M = (trait) => ({ key: `v@1#${trait}`, trait, start: 1, end: 2, heat: 3, why: "", quote: "", who: null, signals: [], learned: false, version: null, ref: "v@1.00" });
const served = { external_id: "v", status: "ready", moments: [M("dramatic"), M("gone"), M("wry")], traits: ["dramatic", "gone", "wry"] };
check("only the moments and analysed traits of traits the app has now",
  [knownMoments(served, L.slice(0, 2)).moments.map((m) => m.trait), [...analysedTraits(knownMoments(served, L.slice(0, 2)))]],
  [["dramatic"], ["dramatic"]]);

console.log(`traits: ${PASS} passed, ${FAILED.length} failed`);
if (FAILED.length) { console.log(FAILED.join("\n")); process.exit(1); }
