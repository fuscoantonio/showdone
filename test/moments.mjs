/* The fixture is read here and nowhere else, so no page can ever show it. */
import { readFileSync } from "node:fs";
import {
  sortMoments, visibleMoments, neighbour, momentAt, follow,
  heatBins, SPREAD, parseMomentTraits,
} from "../lib/moments.ts";

let PASS = 0;
const FAILED = [];
const check = (name, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) PASS += 1;
  else FAILED.push(`  FAIL ${name}\n        got  ${g}\n        want ${w}`);
};

const raw = JSON.parse(readFileSync(new URL("./fixtures/moments.json", import.meta.url), "utf8"));
const answer = parseMomentTraits(raw);
const list = answer.moments;
const at = (ms) => ms.map((m) => m.start);

// the fixture's sixth moment ends before it starts: dropped, never drawn
check("the parser keeps the five well-formed moments", at(list), [410, 555, 800, 1000, 2050]);
check("status comes through", answer.status, "ready");
check("an unknown status reads as not asked", parseMomentTraits({ status: "maybe", moments: [] }).status, "not_asked");
// "finding" left the contract: an old answer carrying it is not ready
check("the retired finding status reads as not asked", parseMomentTraits({ status: "finding", moments: [] }).status, "not_asked");
check("the trait version comes through", list.map((m) => m.version), [3, 3, 3, 3, 3]);
check("no version is null, not 0", parseMomentTraits({ moments: [{ ref: "r", trait: "l", start: 0, end: 1, heat: 2 }] }).moments[0].version, null);
// the field is `trait`; a moment still naming a `lens` has no trait and is dropped
check("a moment under the old lens field is dropped",
  parseMomentTraits({ moments: [{ ref: "r", lens: "l", start: 0, end: 1, heat: 2 }] }).moments, []);
// one place, two traits: each is its own moment, keyed by ref and trait
const pair = parseMomentTraits({ moments: [
  { ref: "v@10", trait: "dramatic", start: 10, end: 20, heat: 5 },
  { ref: "v@10", trait: "wry", start: 10, end: 20, heat: 4 },
  { ref: "v@10", trait: "wry", start: 10, end: 20, heat: 4 },
] }).moments;
check("two traits on one ref are two moments, a repeat is dropped", pair.map((m) => m.key), ["v@10#dramatic", "v@10#wry"]);
check("setting one aside leaves the other", visibleMoments(pair, "all", new Set(["v@10#wry"])).map((m) => m.trait), ["dramatic"]);
check("the trait is read from trait", parseMomentTraits({ moments: [{ ref: "r", trait: "wry", start: 0, end: 1, heat: 2 }] }).moments[0].trait, "wry");
check("not an answer at all is null", parseMomentTraits("404"), null);
check("heat is held to 1..5", parseMomentTraits({ moments: [{ ref: "r", trait: "l", start: 0, end: 1, heat: 9 }] }).moments[0].heat, 5);
check("an unknown signal is dropped", parseMomentTraits({ moments: [{ ref: "r", trait: "l", start: 0, end: 1, heat: 2, signals: ["said", "smell"] }] }).moments[0].signals, ["said"]);
check("learned only when literally true", list.map((m) => m.learned), [false, false, false, false, true]);

// the fixture has two ties (heat 4 at 410 and 1000, heat 3 at 555 and 800)
check("strongest first, ties by time", at(sortMoments(list, "heat")), [2050, 410, 1000, 555, 800]);
// the same tie the other way round in the input must sort the same
check("a tie does not depend on input order", at(sortMoments(list.slice().reverse(), "heat")), [2050, 410, 1000, 555, 800]);
check("in order is by start", at(sortMoments(list.slice().reverse(), "time")), [410, 555, 800, 1000, 2050]);
check("sorting leaves the input alone", (sortMoments(list, "heat"), at(list)), [410, 555, 800, 1000, 2050]);

const none = new Set();
check("all traits shows every moment", visibleMoments(list, "all", none).length, 5);
check("one trait shows only its own", at(visibleMoments(list, "wry", none)), [1000]);
check("a set-aside moment is not listed", at(visibleMoments(list, "dramatic", new Set(["samplevid01@555#dramatic"]))), [410, 800, 2050]);

const strong = sortMoments(list, "heat");
check("next after 410 is 555, not the next-strongest", neighbour(strong, "samplevid01@410#dramatic", 1)?.start, 555);
check("previous before 1000 is 800", neighbour(strong, "samplevid01@1000#wry", -1)?.start, 800);
check("nothing after the last", neighbour(strong, "samplevid01@2050#dramatic", 1), null);
check("nothing before the first", neighbour(strong, "samplevid01@410#dramatic", -1), null);
check("with nothing chosen, next is the earliest", neighbour(strong, null, 1)?.start, 410);
check("with nothing chosen, previous is nothing", neighbour(strong, null, -1), null);

check("a time inside a moment finds it", momentAt(list, 1020)?.start, 1000);
check("a moment's end is outside it", momentAt(list, 1050), null);

// 720 s in 72 bins is 10 s a bin, so a moment from 100 to 110 is centred exactly on bin 10 (centre 105)
const M = (start, end, heat) => ({ key: `x@${start}#l`, ref: `x@${start}`, trait: "l", start, end, heat, why: "", quote: "", who: null, signals: [], learned: false });
const bins = heatBins([M(100, 110, 3)], 720, 72);
const r4 = (x) => Math.round(x * 10000) / 10000;
check("72 bins", bins.length, 72);
check("the bin under the middle is the heat over five", r4(bins[10]), 0.6);
// one bin away is 10 s, sigma is 10 * 4/3, so d = 0.75
check("the next bin falls off as a gaussian", r4(bins[9]), r4(0.6 * Math.exp(-0.75 * 0.75)));
check("the bump is symmetric", r4(bins[11]), r4(bins[9]));
check("far away is nothing", bins[50] < 1e-6, true);
check("the spread is a bin and a third", SPREAD, 4 / 3);
check("two full-heat moments together cap at a full bar", heatBins([M(100, 110, 5), M(100, 110, 5)], 720, 72)[10], 1);
check("no moments, a flat lane", heatBins([], 720, 4), [0, 0, 0, 0]);

const ordered = sortMoments(list, "time");
const K = (start) => list.find((m) => m.start === start).key;
check("entering a moment selects it", follow(ordered, 420, null), K(410));
check("still inside the selected one: no change", follow(ordered, 440, K(410)), null);
check("between moments the selection stays", follow(ordered, 500, K(410)), null);
check("entering the next moment moves the selection", follow(ordered, 560, K(410)), K(555));
// two over one stretch: the selected one keeps it, rather than the earlier-sorted
check("the selected one of an overlapping pair is kept", follow(pair, 15, "v@10#wry"), null);
check("from outside, the pair's first in time order is chosen", follow(pair, 15, null), "v@10#dramatic");

console.log(`moments: ${PASS} passed, ${FAILED.length} failed`);
if (FAILED.length) { console.log(FAILED.join("\n")); process.exit(1); }
