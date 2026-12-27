import { clock, parseClock, span, length, day } from "../lib/time.ts";

let PASS = 0;
const FAILED = [];
const check = (name, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) PASS += 1;
  else FAILED.push(`  FAIL ${name}\n        got  ${g}\n        want ${w}`);
};

check("under a minute", clock(7), "0:07");
check("minutes keep two-digit seconds", clock(1000), "16:40");
check("the last second before the hour", clock(3599), "59:59");
check("the hour itself", clock(3600), "1:00:00");
check("hours keep two-digit minutes", clock(4353), "1:12:33");
check("ten hours", clock(36061), "10:01:01");

// FLOORED, so the label and the link's ?t= name the same second: the API's
// own line at 95.93 s reads 1:35 and links to t=95
check("a fraction floors, never rounds", clock(95.93), "1:35");
check("59.99 is still 0:59", clock(59.99), "0:59");
check("nothing below zero", clock(-5), "0:00");
check("NaN does not print NaN:NaN", clock(NaN), "0:00");

check("bare seconds", parseClock("75"), 75);
check("m:ss", parseClock("1:15"), 75);
check("h:mm:ss", parseClock("1:01:15"), 3675);
check("surrounding space is fine", parseClock(" 2:05 "), 125);
check("a part after the first must be under 60", parseClock("1:75"), null);
check("four parts is not a time", parseClock("1:2:3:4"), null);
check("words are not a time", parseClock("soon"), null);
check("empty is not zero", parseClock(""), null);
check("parse is the inverse of clock", parseClock(clock(4353)), 4353);

check("a stretch uses the en dash", span(1000, 1050), "16:40–17:30");
check("a short clip counts seconds", length(50), "50 s");
check("a long clip reads as a clock", length(95), "1:35");

check("a published date", day("2026-10-02"), "2 Oct 2026");
check("no date prints nothing", day(null), "");
check("month 13 prints nothing", day("2026-13-01"), "");

console.log(`time: ${PASS} passed, ${FAILED.length} failed`);
if (FAILED.length) { console.log(FAILED.join("\n")); process.exit(1); }
