/* The way in: one shared password, and a session cookie signed with it.
   Web Crypto only, so the middleware and the routes check it the same way.
   Nothing is kept server-side: changing the password signs everyone out. */

export const COOKIE = "session";
export const MAX_AGE_S = 30 * 24 * 3600;

const enc = new TextEncoder();
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

/* the password the app was given; null when it was not */
export function password(): string | null {
  const p = process.env.SHOWDONE_PASSWORD ?? "";
  return p ? p : null;
}
export const NO_PASSWORD = "SHOWDONE_PASSWORD is not set: the app lets no one in without the team's shared password";

async function mac(secret: string, text: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(`session:${secret}`), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, enc.encode(text)));
}

/* equal without saying where they differ: both hashed to the same length first */
export async function sameSecret(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([a, b].map(async (s) => new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s)))));
  let d = 0;
  for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i];
  return d === 0;
}

export async function issue(secret: string, nowS = Math.floor(Date.now() / 1000)): Promise<string> {
  return `${nowS}.${await mac(secret, `v1.${nowS}`)}`;
}

export async function valid(value: string | undefined | null, secret: string, nowS = Math.floor(Date.now() / 1000)): Promise<boolean> {
  const m = /^(\d{1,12})\.([0-9a-f]{64})$/.exec(value ?? "");
  if (!m) return false;
  const at = Number(m[1]);
  /* a minute of clock skew allowed, never a session from the future */
  if (at > nowS + 60 || nowS - at >= MAX_AGE_S) return false;
  return sameSecret(m[2], await mac(secret, `v1.${at}`));
}

/* where to go after signing in: a path on this site, never another host */
export function safeNext(next: string | null | undefined): string {
  const n = next ?? "";
  return n.startsWith("/") && !n.startsWith("//") && !n.startsWith("/\\") && !/[\r\n]/.test(n) ? n : "/";
}
