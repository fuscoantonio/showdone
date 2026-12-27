import type { NextRequest } from "next/server";
import { COOKIE } from "@/lib/session";

export async function POST(req: NextRequest) {
  return new Response(null, { status: 303, headers: { location: new URL("/login", req.url).toString(), "cache-control": "no-store",
                                                      "set-cookie": `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax` } });
}
