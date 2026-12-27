import type { NextRequest } from "next/server";
import { failure, MAX_WINDOW, safeId, transcript } from "@/lib/api";

/* proxied so the token stays on the server */
export async function GET(req: NextRequest, { params }: { params: Promise<{ externalId: string }> }) {
  const { externalId } = await params;
  if (!safeId(externalId)) return Response.json({ detail: "Not found" }, { status: 404 });
  const q = req.nextUrl.searchParams;
  const start = Number(q.get("start") ?? 0);
  const window = Number(q.get("window") ?? 180);
  if (!Number.isFinite(start) || start < 0 || !Number.isFinite(window) || window <= 0) {
    return Response.json({ detail: "start must be 0 or more, and window above 0" }, { status: 422 });
  }
  try {
    const body = await transcript(externalId, start, Math.min(window, MAX_WINDOW));
    return Response.json(body, { headers: { "cache-control": "private, no-store" } });
  } catch (err) {
    return failure(err);
  }
}
