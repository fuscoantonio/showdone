import { PLAY_RATES, SKIM_RATES_OWN, skimAt, BACK_REACH, actualRate, lagging, ACTUAL_MS, stepRate, storedFrom, typing, keyAction,
         timeAt, barKey, along, onMediaError } from "../lib/playback.ts";

let PASS = 0;
const FAILED = [];
const check = (name, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) PASS += 1;
  else FAILED.push(`  FAIL ${name}\n        got  ${g}\n        want ${w}`);
};

check("the playing speeds", PLAY_RATES, [0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4]);
check("the skim speeds, to 4x", SKIM_RATES_OWN, [1, 1.5, 2, 3, 4]);

const SP = [{ start: 100, end: 160 }, { start: 300, end: 330 }];
check("between moments: skim speed", skimAt(SP, 50, 50.2), { inside: false, back: null });
check("inside a moment: playing speed", skimAt(SP, 120, 120.2), { inside: true, back: null });
check("a moment's start is inside it", skimAt(SP, null, 100), { inside: true, back: null });
check("its end is not", skimAt(SP, null, 160), { inside: false, back: null });
check("a frame that ran past a start goes back to it", skimAt(SP, 99.5, 101.2), { inside: true, back: 100 });
check("past two starts at once, the first", skimAt([{ start: 10, end: 11 }, { start: 12, end: 20 }], 9, 13), { inside: true, back: 10 });
check("from inside a moment, nothing to go back to", skimAt(SP, 159.9, 161), { inside: false, back: null });
check("a seek by the reader is left where it landed", skimAt(SP, 95, 95 + BACK_REACH + 1), { inside: true, back: null });
check("going backwards never pulls forward", skimAt(SP, 200, 120), { inside: true, back: null });
check("no moments: always the skim speed", skimAt([], 10, 10.5), { inside: false, back: null });
check("> goes one step up", stepRate(1, 1), 1.25);
check("< goes one step down", stepRate(1, -1), 0.75);
check("> at the top stays", stepRate(4, 1), 4);
check("< at the bottom stays", stepRate(0.5, -1), 0.5);
check("from a speed not on the list, up is the next above", stepRate(1.1, 1), 1.25);
check("from a speed not on the list, down is the next below", stepRate(1.1, -1), 1);
check("a remembered speed on offer comes back", storedFrom("3", PLAY_RATES, 1), 3);
check("a remembered speed not on offer is the fallback", storedFrom("8", PLAY_RATES, 1), 1);
check("nothing remembered is the fallback", storedFrom(null, SKIM_RATES_OWN, 2), 2);

check("a text input is typing", typing({ tag: "INPUT", type: "search" }), true);
check("an input with no type is typing", typing({ tag: "input" }), true);
check("a checkbox is not typing", typing({ tag: "input", type: "checkbox" }), false);
check("a select is typing (its arrows are its own)", typing({ tag: "SELECT" }), true);
check("a textarea is typing", typing({ tag: "textarea" }), true);
check("anything editable is typing", typing({ tag: "div", editable: true }), true);
check("a button is not typing", typing({ tag: "button" }), false);

const page = { tag: "body" };
const k = (key, t = page, mods = {}) => keyAction(key, mods, t);
check("space plays and pauses", k(" "), { kind: "toggle" });
check("k plays and pauses", k("k"), { kind: "toggle" });
check("j is back 10 s", k("j"), { kind: "seek", by: -10 });
check("l is on 10 s", k("l"), { kind: "seek", by: 10 });
check("left is back 5 s", k("ArrowLeft"), { kind: "seek", by: -5 });
check("right is on 5 s", k("ArrowRight"), { kind: "seek", by: 5 });
check("< is slower", k("<"), { kind: "rate", dir: -1 });
check("> is faster", k(">"), { kind: "rate", dir: 1 });
check("f is fullscreen", k("f"), { kind: "fullscreen" });
check("m is mute", k("m"), { kind: "mute" });
check("capitals too", k("K"), { kind: "toggle" });
check("nothing while typing", k("k", { tag: "input", type: "text" }), null);
check("nothing with Ctrl", k("f", page, { ctrl: true }), null);
check("nothing with Cmd", k("l", page, { meta: true }), null);
check("nothing with Alt", k("j", page, { alt: true }), null);
check("space on a button presses the button only", k(" ", { tag: "button" }), null);
check("k on a button still plays", k("k", { tag: "button" }), { kind: "toggle" });
check("arrows on a slider move the slider", k("ArrowLeft", { tag: "div", role: "slider" }), null);
check("arrows on a separator move the separator", k("ArrowRight", { tag: "div", role: "separator" }), null);
check("arrows on a range input move it", k("ArrowRight", { tag: "input", type: "range" }), null);
check("another key does nothing", k("x"), null);

check("the middle of the bar is the middle of the video", timeAt(150, 100, 100, 600), 300);
check("left of the bar is the start", timeAt(50, 100, 100, 600), 0);
check("right of the bar is the end", timeAt(400, 100, 100, 600), 600);
check("an unmeasured bar is the start", timeAt(150, 100, 0, 600), 0);
check("right arrow is 5 s on", barKey("ArrowRight", 100, 600), 105);
check("down arrow is 5 s back", barKey("ArrowDown", 100, 600), 95);
check("page up is a minute on", barKey("PageUp", 100, 600), 160);
check("page down stops at the start", barKey("PageDown", 30, 600), 0);
check("Home is the start", barKey("Home", 100, 600), 0);
check("End is the end", barKey("End", 100, 600), 600);
check("arrows stop at the end", barKey("ArrowRight", 598, 600), 600);
check("a key the bar does not take", barKey("Enter", 100, 600), null);
check("a marker's place along the bar", along(150, 600), "25.000%");
check("a marker past the end sits at the end", along(700, 600), "100.000%");
check("no duration, at the start", along(10, 0), "0%");

check("a network error asks for a fresh link", onMediaError(2, false), "refresh");
check("an unusable source asks for a fresh link", onMediaError(4, false), "refresh");
check("a second error before it plays again is said in words", onMediaError(2, true), "fail");
check("an abort is nothing", onMediaError(1, false), "ignore");
check("a broken file is not mended by a new link", onMediaError(3, false), "fail");


check("4x for a second and a half", actualRate([{ wall: 0, media: 10 }, { wall: 750, media: 13 }, { wall: 1500, media: 16 }]), 4);
check("stalls to load: under one", actualRate([{ wall: 0, media: 10 }, { wall: 1500, media: 11.2 }]).toFixed(2), "0.80");
check("too short to say", [actualRate([{ wall: 0, media: 1 }, { wall: 300, media: 2 }]), actualRate([{ wall: 0, media: 1 }])], [null, null]);
check("a quarter short is lagging, less is not", [lagging(2.9, 4), lagging(3.1, 4), lagging(null, 4)], [true, false, false]);
check("measured over four seconds, long enough to see past a burst", ACTUAL_MS, 4000);

console.log(`playback: ${PASS} passed, ${FAILED.length} failed`);
if (FAILED.length) { console.log(FAILED.join("\n")); process.exit(1); }
