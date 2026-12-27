import { full, span, zoomed, fit, zoomAt, panBy, toX, toT, share, tickStep, tickList, pageTo, under,
         MIN_SPAN, ZOOM_STEP, STEPS, MIN_GAP, seekRows, SEEK_ROWS } from "../lib/timeline.ts";

let PASS = 0;
const FAILED = [];
const check = (name, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) PASS += 1;
  else FAILED.push(`  FAIL ${name}\n        got  ${g}\n        want ${w}`);
};

const T = 4353; // 72:33
const all = full(T);
check("the whole video to start with", all, { from: 0, to: T });
check("a video shorter than the closest zoom still spans it", full(5), { from: 0, to: MIN_SPAN });
check("the whole video is not zoomed", zoomed(all, T), false);

const z = zoomAt(all, T, ZOOM_STEP, 1000);
check("+ halves what is on show", span(z), T / 2);
check("the second zoomed at keeps its place", +((1000 - z.from) / span(z)).toFixed(4), +(1000 / T).toFixed(4));
check("zoomed in is zoomed", zoomed(z, T), true);
check("never closer than twenty seconds", span(zoomAt({ from: 100, to: 130 }, T, 10, 110)), MIN_SPAN);
check("never wider than the video", zoomAt(z, T, 1 / 8, 1000), all);
check("zooming at 0:00 keeps 0:00 at the left edge", zoomAt(all, T, 4, 0), { from: 0, to: T / 4 });
check("at the end, the end at the right edge", zoomAt(all, T, 4, T), { from: T - T / 4, to: T });
check("zooming out where it would run before 0:00 is held there", zoomAt({ from: 10, to: 110 }, T, 1 / 4, 100), { from: 0, to: 400 });

check("moving by a minute", panBy({ from: 600, to: 1200 }, T, 60), { from: 660, to: 1260 });
check("held at the start", panBy({ from: 30, to: 630 }, T, -120), { from: 0, to: 600 });
check("held at the end", panBy({ from: 3700, to: 4300 }, T, 500), { from: T - 600, to: T });
check("a view set by hand is held inside the video", fit(-50, 9000, T), all);

const v = { from: 600, to: 1200 };
check("a second to a pixel", toX(900, v, 1000), 500);
check("and back", toT(500, v, 1000), 900);
check("a pixel off the track is its edge", [toT(-20, v, 1000), toT(1200, v, 1000)], [600, 1200]);
check("a share for CSS", share(750, v), "25.000%");

check("the steps on offer", STEPS, [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600]);
check("the whole video across 800 px: every ten minutes", tickStep(all, 800), 600);
check("ten minutes across 800 px: every minute", tickStep({ from: 0, to: 600 }, 800), 60);
check("forty seconds across 800 px: every five seconds", tickStep({ from: 0, to: 40 }, 800), 5);
check("each step leaves the labels room", tickStep({ from: 0, to: 600 }, 800) * (800 / 600) >= MIN_GAP, true);
check("the ticks inside a view", tickList({ from: 590, to: 1210 }, 300), [600, 900, 1200]);

check("in view: nothing moves", pageTo(v, T, 900), v);
check("past the end: the page turns, the playhead a tenth in", pageTo(v, T, 1300), { from: 1240, to: 1840 });
check("before the start, the same", pageTo(v, T, 100), { from: 40, to: 640 });
check("never past the video's end", pageTo(v, T, 4350), { from: T - 600, to: T });

const ms = [{ t: 540, end: 585, k: "d" }, { t: 560, end: 600, k: "c" }, { t: 700, end: 720, k: "w" }];
check("two traits over one stretch: both", under(ms, 570).map((m) => m.k), ["d", "c"]);
check("a moment's start is under it, its end is not", [under(ms, 700).map((m) => m.k), under(ms, 720).map((m) => m.k)], [["w"], []]);
check("between moments: none", under(ms, 650), []);

check("up to four, a row each", [...seekRows(["a", "b", "c", "d"]).values()], [0, 1, 2, 3]);
check("five or more share one row", [...seekRows(["a", "b", "c", "d", "e"]).values()], [0, 0, 0, 0, 0]);
check("the limit is four", SEEK_ROWS, 4);

console.log(`timeline: ${PASS} passed, ${FAILED.length} failed`);
if (FAILED.length) { console.log(FAILED.join("\n")); process.exit(1); }
