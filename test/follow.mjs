import { LOCKED, QUIET_MS, interact, tick, relock, follows, SCROLL_KEYS } from "../lib/follow.ts";

let PASS = 0;
const FAILED = [];
const check = (name, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) PASS += 1;
  else FAILED.push(`  FAIL ${name}\n        got  ${g}\n        want ${w}`);
};

check("the quiet period is ten seconds", QUIET_MS, 10_000);
check("a panel starts locked", LOCKED.locked, true);
const u = interact(1000);
check("an interaction unlocks until ten seconds later", u, { locked: false, until: 11_000 });
check("a moment before the end it is still unlocked", tick(u, 10_999).locked, false);
check("at the end of the quiet period it relocks", tick(u, 11_000).locked, true);
// a new interaction restarts the wait
const again = interact(9000);
check("a later interaction pushes the relock back", tick(again, 11_000).locked, false);
check("and it relocks ten seconds after that one", tick(again, 19_000).locked, true);
check("ticking a locked panel leaves it locked", tick(LOCKED, 5).locked, true);
check("the Back to button relocks at once", relock().locked, true);
check("a locked panel follows while playing", follows(LOCKED, true), true);
check("nothing follows while paused", follows(LOCKED, false), false);
check("an unlocked panel does not follow", follows(u, true), false);
check("arrow and page keys scroll", ["ArrowDown", "PageUp", "End"].every((k) => SCROLL_KEYS.has(k)), true);
check("Tab is not a scroll", SCROLL_KEYS.has("Tab"), false);

console.log(`follow: ${PASS} passed, ${FAILED.length} failed`);
if (FAILED.length) { console.log(FAILED.join("\n")); process.exit(1); }
