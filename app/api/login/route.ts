import type { NextRequest } from "next/server";
import { COOKIE, issue, MAX_AGE_S, NO_PASSWORD, password, safeNext, sameSecret } from "@/lib/session";

/* failed tries per address: this many in the window, then a wait */
const TRIES = 10;
const WINDOW_MS = 15 * 60 * 1000;
const held = globalThis as unknown as { loginFails?: Map<string, { n: number; since: number }> };
const fails = (held.loginFails ??= new Map());

const from = (req: NextRequest) =>
  req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "here";

function back(req: NextRequest, path: string, cookie?: string) {
  const res = new Response(null, { status: 303, headers: { location: new URL(path, req.url).toString(), "cache-control": "no-store" } });
  if (cookie !== undefined) res.headers.append("set-cookie", cookie);
  return res;
}

export async function POST(req: NextRequest) {
  const secret = password();
  if (!secret) return new Response(NO_PASSWORD, { status: 503 });
  const form = await req.formData().catch(() => null);
  const next = safeNext(String(form?.get("next") ?? "/"));
  const again = (why: string) => back(req, `/login?${new URLSearchParams({ next, [why]: "1" })}`);
  const who = from(req);
  const now = Date.now();
  const seen = fails.get(who);
  if (seen && now - seen.since > WINDOW_MS) fails.delete(who);
  if ((fails.get(who)?.n ?? 0) >= TRIES) return again("wait");
  if (!(await sameSecret(String(form?.get("password") ?? ""), secret))) {
    const f = fails.get(who) ?? { n: 0, since: now };
    fails.set(who, { n: f.n + 1, since: f.since });
    return again("wrong");
  }
  fails.delete(who);
  const secure = (req.headers.get("x-forwarded-proto") ?? req.nextUrl.protocol.replace(":", "")) === "https";
  const cookie = `${COOKIE}=${await issue(secret)}; Path=/; Max-Age=${MAX_AGE_S}; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
  return back(req, next, cookie);
}
