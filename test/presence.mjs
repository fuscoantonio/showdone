import { voices, voiceOf, strip, ticks, VOICE_GREYS, OTHERS, JOIN } from "../lib/presence.ts";

let PASS = 0;
const FAILED = [];
const check = (name, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) PASS += 1;
  else FAILED.push(`  FAIL ${name}\n        got  ${g}\n        want ${w}`);
};

const H = (name, seconds, spans) => ({ name, seconds, spans });
const heard = [
  H("Dee", 198.6, [[40, 50]]),
  H("Elena", 2196.5, [[0, 10], [10.5, 20], [30, 40]]),
  H("Hazel", 1510.9, [[19.5, 30]]),
  H("Odette", 58.6, [[60, 70]]),
  H("Zara", 43.2, [[70, 75]]),
  H("Abe", 43.2, [[80, 85]]),
];

// the four heard longest, longest first; a tie in seconds goes by name
check("the top four by seconds", voices(heard).map((v) => v.name), ["Elena", "Hazel", "Dee", "Odette"]);
check("a tie is broken by name", voices([H("Zed", 5, []), H("Abe", 5, [])]).map((v) => v.name), ["Abe", "Zed"]);
check("each of the four has its own grey", voices(heard).map((v) => v.color), VOICE_GREYS);
check("dark ink on the light greys, light ink on the dark",
  voices(heard).map((v) => v.ink), ["#111214", "#111214", "#EDEEF0", "#EDEEF0"]);
check("a fifth voice shares the others tone", voiceOf(voices(heard), "Zara").color, OTHERS);
check("no name at all is the others tone too", voiceOf(voices(heard), null).color, OTHERS);

const s = strip(heard, 82);
const E = VOICE_GREYS[0], W = VOICE_GREYS[1], D = VOICE_GREYS[2], O = VOICE_GREYS[3];
check("the strip in time order, overlaps clipped, neighbours merged, end clamped", s, [
  // Elena 0-10 and 10.5-20 are one colour half a second apart: merged
  { start: 0, end: 20, color: E },
  // Hazel 19.5-30 overlaps Elena by half a second: starts where Elena ends
  { start: 20, end: 30, color: W },
  { start: 30, end: 40, color: E },
  { start: 40, end: 50, color: D },
  // silence 50-60 stays a gap
  { start: 60, end: 70, color: O },
  // Zara and Abe are both "others", but 5 s apart: not merged
  { start: 70, end: 75, color: OTHERS },
  { start: 80, end: 82, color: OTHERS },
]);
check("the join distance is a second", JOIN, 1);
check("a gap of exactly a second is not joined",
  strip([H("A", 9, [[0, 4], [5, 9]])], 9).length, 2);
check("a span past the end is dropped", strip([H("A", 9, [[100, 120]])], 90), []);

// the design's own axis: 1:12:33 is 0, 15, 30, 45, 60 minutes and the end
const at = (t) => t.map((x) => x.at);
check("the design's axis for 1:12:33", at(ticks(4353)), [0, 900, 1800, 2700, 3600, 4353]);
check("the first tick aligns left, the last right",
  [ticks(4353)[0].align, ticks(4353)[1].align, ticks(4353)[5].align], ["start", "middle", "end"]);
check("2:27:10 steps by half hours", at(ticks(8830)), [0, 1800, 3600, 5400, 7200, 8830]);
// the boundary: 1:15:00 is EXACTLY five 15-minute steps, which is still allowed
check("exactly five steps keeps the smaller step", at(ticks(4500)), [0, 900, 1800, 2700, 3600, 4500]);
// 3700 s: 3600 is 100 s from the end, under half a step, so it goes
check("a tick crowding the end is dropped", at(ticks(3700)), [0, 900, 1800, 2700, 3700]);
check("a short clip steps by 30 s", at(ticks(100)), [0, 30, 60, 100]);
check("nothing to show is one tick at zero", at(ticks(0)), [0]);

console.log(`presence: ${PASS} passed, ${FAILED.length} failed`);
if (FAILED.length) { console.log(FAILED.join("\n")); process.exit(1); }
