import { NextResponse, type NextRequest } from "next/server";
import { sameSite } from "./lib/origin";
import { COOKIE, NO_PASSWORD, password, valid } from "./lib/session";

/* what anyone may load: the sign-in page and what it needs */
const OPEN = new Set(["/login", "/api/login", "/robots.txt"]);

export async function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname;
  const api = path.startsWith("/api/");
  if (api && !sameSite(req.method, req.headers, req.headers.get("host"))) {
    return NextResponse.json({ detail: "Refused: not from the app's own pages." },
                             { status: 403, headers: { "cache-control": "no-store" } });
  }
  const secret = password();
  if (!secret) {
    console.error(`[auth] ${NO_PASSWORD}`);
    return new NextResponse(NO_PASSWORD, { status: 503, headers: { "content-type": "text/plain", "cache-control": "no-store" } });
  }
  if (OPEN.has(path) || await valid(req.cookies.get(COOKIE)?.value, secret)) return NextResponse.next();
  if (api) return NextResponse.json({ detail: "Sign in first." }, { status: 401, headers: { "cache-control": "no-store" } });
  const to = new URL("/login", req.url);
  to.searchParams.set("next", path + req.nextUrl.search);
  return NextResponse.redirect(to, 303);
}

/* Every page and route but the framework's own files. Not the upload: the
   framework holds a body that passes through here to its first 10 MB and cuts
   the rest, so a long recording arrived as its opening minutes. The upload
   route makes both checks itself. */
export const config = { matcher: "/((?!_next/static|_next/image|favicon\\.ico|api/add/upload$).*)" };
