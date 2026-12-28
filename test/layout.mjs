import { fitVideo, VIDEO_FLOOR, SIDE, VIDEO, MAIN_MIN, BARS, COLUMN_GAP, TX, txMax, dragTx, storedPanels, TL, dragTl, beside, clamp, sideMax, dragSide, dragVideo, keyed, storedSizes, inView, direction, ARRANGEMENTS, storedArrangement, columns } from "../lib/layout.ts";

let PASS = 0;
const FAILED = [];
const check = (name, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) PASS += 1;
  else FAILED.push(`  FAIL ${name}\n        got  ${g}\n        want ${w}`);
};

check("the panel's limits", [SIDE.min, SIDE.max], [300, 560]);
check("the video's limits", [VIDEO.min, VIDEO.max], [40, 100]);
check("clamp holds below", clamp(5, 10, 20), 10);
check("clamp holds above", clamp(25, 10, 20), 20);

// the divider is the panel's left edge: left is wider
check("dragging the divider left widens the panel", dragSide(380, 1000, 960, 1400), 420);
check("dragging it right narrows the panel", dragSide(380, 1000, 1040, 1400), 340);
check("never past the panel's maximum", dragSide(380, 1000, 0, 2000), 560);
check("never under its minimum", dragSide(380, 1000, 2000, 2000), 300);
check("the main column keeps its minimum", sideMax(900), 900 - MAIN_MIN);
check("a cramped screen still allows the panel's minimum", sideMax(500), 300);
check("a drag respects the room", dragSide(380, 1000, 500, 900), 900 - MAIN_MIN);

// the handle under the video: down is bigger, at 16:9
check("dragging the handle up shrinks the video", dragVideo(100, 500, 410, 800), 80);
check("dragging it down grows it", dragVideo(50, 500, 590, 800), 70);
check("never under 40%", dragVideo(100, 500, 0, 800), 40);
check("never over 100%", dragVideo(90, 500, 900, 800), 100);
check("an unmeasured column changes nothing", dragVideo(70, 0, 50, 0), 70);

check("ArrowLeft widens the panel by a step", keyed(380, "ArrowLeft", SIDE, "ArrowLeft"), 400);
check("ArrowRight narrows it", keyed(380, "ArrowRight", SIDE, "ArrowLeft"), 360);
check("ArrowDown grows the video", keyed(80, "ArrowDown", VIDEO, "ArrowDown"), 85);
check("ArrowUp shrinks it", keyed(80, "ArrowUp", VIDEO, "ArrowDown"), 75);
check("a key stops at the limit", keyed(555, "ArrowLeft", SIDE, "ArrowLeft"), 560);
check("Home is the minimum", keyed(380, "Home", SIDE, "ArrowLeft"), 300);
check("End is the room's maximum", keyed(380, "End", SIDE, "ArrowLeft", 480), 480);
check("a key the separator does not use", keyed(380, "Enter", SIDE, "ArrowLeft"), null);

check("remembered sizes come back", storedSizes({ side: 420, video: 60, tx: 400, tl: 300 }), { side: 420, video: 60, tx: 400, tl: 300 });
check("remembered sizes are held to the limits", storedSizes({ side: 9000, video: 5, tx: 1, tl: 9999 }), { side: 560, video: 40, tx: 280, tl: 640 });
check("anything else is the default", storedSizes("x"), { side: 380, video: 60, tx: 360, tl: 190 });
check("its range", TL, { min: 120, max: 640, initial: 190, step: 20 });
check("dragging the handle up makes it taller", dragTl(190, 500, 440), 250);
check("down, shorter", dragTl(190, 500, 540), 150);
check("held to its range", [dragTl(190, 500, 900), dragTl(190, 500, -900)], [120, 640]);
check("ArrowUp grows it, as the handle moves up", keyed(190, "ArrowUp", TL, "ArrowUp"), 210);

check("the bars, the gap and the transcript's range", [BARS, COLUMN_GAP, TX], [460, 16, { min: 280, max: 720, initial: 360, step: 20 }]);
check("a wide column: beside", beside(1400, 420), true);
check("exactly the bars left: beside", beside(896, 420), true);
check("a pixel less: under", beside(895, 420), false);
check("a narrower transcript fits a narrower column", beside(756, 280), true);
check("the transcript's widest is what leaves the video the bars", txMax(1000), 1000 - 16 - 460);
check("never past its own maximum", txMax(3000), 720);
check("never under its minimum", txMax(500), 280);
check("on the right, dragging left widens it", dragTx(420, 1000, 960, 1600), 460);
check("first, dragging right widens it", dragTx(420, 1000, 1040, 1600, true), 460);
check("a drag is held to the room", dragTx(420, 1000, 0, 1000), 1000 - 16 - 460);
check("and to the minimum", dragTx(420, 1000, 2000, 1600), 280);
check("all open by default", storedPanels(null), { transcript: true, moments: true, timeline: true });
check("a closed one is remembered", storedPanels({ transcript: false, moments: true, timeline: false }), { transcript: false, moments: true, timeline: false });
check("anything but false is open", storedPanels({ transcript: 0, moments: "no" }), { transcript: true, moments: true, timeline: true });
check("the transcript's width is remembered with the sizes", storedSizes({ side: 400, video: 60, tx: 500 }).tx, 500);
check("and held to its range", storedSizes({ tx: 5000 }).tx, 720);

check("four arrangements, the player in the middle first", ARRANGEMENTS.map((x) => x.id), ["tvm", "vtm", "mvt", "mtv"]);
check("each draws its columns left to right", ARRANGEMENTS.map((x) => columns(x).join(" ")),
  ["transcript video moments", "video transcript moments", "moments video transcript", "moments transcript video"]);
/* the label calls the video's column the player: it plays audio too; the moments' column holds findings */
check("and its label says the same", ARRANGEMENTS.map((x) => x.label.toLowerCase().split(" · ").join(" ")),
  ARRANGEMENTS.map((x) => columns(x).join(" ").replace("video", "player").replace("moments", "findings")));
check("a remembered one comes back", storedArrangement("mtv").id, "mtv");
check("nothing remembered is the first", storedArrangement(null).id, "tvm");
check("anything else is the first", storedArrangement("sideways").id, "tvm");
// with the panel on the left the divider works the other way round
check("panel on the left: dragging right widens it", dragSide(380, 1000, 1040, 1400, true), 420);
check("and dragging left narrows it", dragSide(380, 1000, 960, 1400, true), 340);
check("ArrowRight widens a panel on the left", keyed(380, "ArrowRight", SIDE, "ArrowRight"), 400);
check("ArrowLeft narrows it", keyed(380, "ArrowLeft", SIDE, "ArrowRight"), 360);

check("an item in view stays put", inView(1100, 1150, 1000, 300), null);
check("an item below comes to a third of the way down", inView(1500, 1540, 1000, 300), 1400);
check("an item above comes to a third of the way down", inView(700, 740, 1000, 300), 600);
check("an item cut at the bottom edge is brought in", inView(1280, 1320, 1000, 300) !== null, true);
check("never above the top", inView(20, 60, 900, 300), 0);
// a line taller than what is left below a third of the pane: its top
check("a tall item out of view comes to the top", inView(1500, 1900, 1000, 300), 1500);
check("a tall item whose top shows is left alone", inView(1050, 1450, 1000, 300), null);
check("a tall item whose top is above the pane is brought down to it", inView(900, 1400, 1000, 300), 900);
check("an item exactly two thirds tall still goes to a third", inView(1500, 1700, 1000, 300), 1400);

check("room enough: the share chosen", fitVideo(60, 1000, 900), 600);
check("too little height: as wide as the height allows at 16:9", fitVideo(100, 1000, 360), 640);
check("never under the floor", fitVideo(100, 1000, 50), VIDEO_FLOOR);
check("the floor is 240 px", VIDEO_FLOOR, 240);
check("never wider than the column", fitVideo(100, 200, 900), 200);
check("an unmeasured height leaves the share", fitVideo(50, 1000, 0), 500);
check("no height left at all is the floor, not the share", fitVideo(60, 1000, -120), VIDEO_FLOOR);
check("a share outside the limits is held to them", fitVideo(10, 1000, 900), 400);
check("the button points down to an item below", direction(1500, 1000), "down");
check("and up to one above", direction(700, 1000), "up");

console.log(`layout: ${PASS} passed, ${FAILED.length} failed`);
if (FAILED.length) { console.log(FAILED.join("\n")); process.exit(1); }
