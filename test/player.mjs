import { parseReport, publish, PUBLISH_MS, JUMP, rateLabel, SKIM_RATES, SKIM_DEFAULT, skimMode, skimPlayback } from "../lib/player.ts";
import { storedFrom } from "../lib/playback.ts";
const storedSkimRate = (raw) => storedFrom(raw, SKIM_RATES, SKIM_DEFAULT);

let PASS = 0;
const FAILED = [];
const check = (name, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) PASS += 1;
  else FAILED.push(`  FAIL ${name}\n        got  ${g}\n        want ${w}`);
};

const info = JSON.stringify({ event: "infoDelivery", info: { currentTime: 1023.4, playerState: 1, playbackRate: 1.5, volume: 100 } });
check("a position report, as the frame sends it (a JSON string)", parseReport(info), { time: 1023.4, state: 1, rate: 1.5 });
check("the first delivery is read the same way", parseReport({ event: "initialDelivery", info: { currentTime: 0, playerState: -1 } }), { time: 0, state: -1 });
check("a delivery without the three is nothing", parseReport({ event: "infoDelivery", info: { volume: 50 } }), null);
check("a state change carries the state bare", parseReport('{"event":"onStateChange","info":0}'), { state: 0 });
check("a rate change carries the rate bare", parseReport('{"event":"onPlaybackRateChange","info":2}'), { rate: 2 });
check("ready", parseReport('{"event":"onReady","info":null}'), { ready: true });
check("not JSON is not the player", parseReport("hello"), null);
check("another frame's message is not the player", parseReport({ type: "something" }), null);
check("a position that is not a number is ignored", parseReport({ event: "infoDelivery", info: { currentTime: "12", playerState: 2 } }), { state: 2 });

check("the first report always shows", publish(null, 5, 0), true);
check("a report too soon after the last is held", publish({ t: 10, at: 1000 }, 10.2, 1000 + PUBLISH_MS - 1), false);
check("a quarter second later it shows", publish({ t: 10, at: 1000 }, 10.2, 1000 + PUBLISH_MS), true);
check("a jump shows at once", publish({ t: 10, at: 1000 }, 10 + JUMP, 1001), true);
check("a jump backwards too", publish({ t: 100, at: 1000 }, 100 - JUMP, 1001), true);

check("a speed reads with its sign", rateLabel(0.75), "0.75×");

check("the skim speeds", SKIM_RATES, [1, 1.25, 1.5, 1.75, 2]);
check("nothing remembered is the skim default", storedSkimRate(null), SKIM_DEFAULT);
check("the default is 1.5x", SKIM_DEFAULT, 1.5);
check("a remembered skim speed comes back", storedSkimRate("1.75"), 1.75);
check("half speed is not a skim speed", storedSkimRate("0.5"), SKIM_DEFAULT);
check("over the embed's cap is not a skim speed", storedSkimRate("4"), SKIM_DEFAULT);
check("an empty value is the skim default", storedSkimRate(""), SKIM_DEFAULT);
check("a skim sets its speed and keeps the player's", skimPlayback(skimMode(1.75), 1.25), { set: 1.75, restore: 1.25 });
check("before any report the player's speed is 1", skimPlayback(skimMode(2), null), { set: 2, restore: 1 });
check("a mode says what kind of skim it is", skimMode(1.5), { kind: "speed", rate: 1.5 });

console.log(`player: ${PASS} passed, ${FAILED.length} failed`);
if (FAILED.length) { console.log(FAILED.join("\n")); process.exit(1); }
