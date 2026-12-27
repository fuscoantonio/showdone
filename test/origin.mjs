import { sameSite } from "../lib/origin.ts";

let PASS = 0;
const FAILED = [];
const check = (name, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) PASS += 1;
  else FAILED.push(`  FAIL ${name}\n        got  ${g}\n        want ${w}`);
};
const H = (o) => new Headers(o);

check("reads are always allowed", sameSite("GET", H({ "sec-fetch-site": "cross-site" }), "localhost:3000"), true);
check("a write from the app's own page is allowed",
  [sameSite("POST", H({ "sec-fetch-site": "same-origin" }), "localhost:3000"),
   sameSite("POST", H({ origin: "http://localhost:3000" }), "localhost:3000")], [true, true]);
check("a write from another site is refused, whichever header says so",
  [sameSite("POST", H({ "sec-fetch-site": "cross-site" }), "localhost:3000"),
   sameSite("DELETE", H({ "sec-fetch-site": "same-site" }), "localhost:3000"),
   sameSite("POST", H({ origin: "https://evil.example" }), "localhost:3000")], [false, false, false]);
check("a write that says nothing of where it comes from is refused", sameSite("POST", H({}), "localhost:3000"), false);

console.log(`origin: ${PASS} passed, ${FAILED.length} failed`);
if (FAILED.length) { console.log(FAILED.join("\n")); process.exit(1); }
