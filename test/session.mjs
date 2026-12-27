/* The way in: the session cookie and where signing in may send you. */
import { issue, MAX_AGE_S, safeNext, sameSecret, valid } from "../lib/session.ts";

let PASS = 0;
const FAILED = [];
const check = (name, got, want) => {
  if (JSON.stringify(got) === JSON.stringify(want)) PASS += 1;
  else FAILED.push(`  FAIL ${name}\n       got  ${JSON.stringify(got)}\n       want ${JSON.stringify(want)}`);
};

const now = 1_800_000_000;
const s = await issue("open sesame", now);
check("a session is when it was issued and a signature", /^1800000000\.[0-9a-f]{64}$/.test(s), true);
check("it holds under the password that issued it, for thirty days and not a second more",
  [await valid(s, "open sesame", now), await valid(s, "open sesame", now + MAX_AGE_S - 1), await valid(s, "open sesame", now + MAX_AGE_S)],
  [true, true, false]);
check("a new password signs everyone out", await valid(s, "new password", now), false);
const [at, sig] = s.split(".");
check("a changed time or signature is no session, nor is nothing",
  [await valid(`${Number(at) + 1}.${sig}`, "open sesame", now + 5), await valid(`${at}.${sig.replace(/^./, sig[0] === "a" ? "b" : "a")}`, "open sesame", now),
   await valid("", "open sesame", now), await valid(undefined, "open sesame", now), await valid(`${at}.${sig}x`, "open sesame", now)],
  [false, false, false, false, false]);
check("a session from the future is refused, past a minute of skew",
  [await valid(await issue("p", now + 30), "p", now), await valid(await issue("p", now + 120), "p", now)], [true, false]);
check("the password is compared whole", [await sameSecret("abc", "abc"), await sameSecret("abc", "abd"), await sameSecret("abc", "ab"), await sameSecret("", "")],
  [true, false, false, true]);
check("signing in returns to a path on this site, never to another host",
  [safeNext("/v/abc?t=4"), safeNext("//evil.example/x"), safeNext("/\\evil.example"), safeNext("https://evil.example"), safeNext(""), safeNext(null), safeNext("/a\r\nSet-Cookie: x")],
  ["/v/abc?t=4", "/", "/", "/", "/", "/", "/"]);

console.log(FAILED.join("\n"));
console.log(`session: ${PASS} passed, ${FAILED.length} failed`);
process.exit(FAILED.length ? 1 : 0);
