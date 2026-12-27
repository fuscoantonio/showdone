import type { NextRequest } from "next/server";
import { failure, find, safeId } from "@/lib/api";

/* proxied so the token stays on the server */
export async function GET(req: NextRequest, { params }: { params: Promise<{ externalId: string }> }) {
  const { externalId } = await params;
  if (!safeId(externalId)) return Response.json({ detail: "Not found" }, { status: 404 });
  const q = (req.nextUrl.searchParams.get("q") ?? "").trim();
  if (!q || q.length > 200) {
    return Response.json({ detail: "Type between 1 and 200 characters to find." }, { status: 422 });
  }
  try {
    const body = await find(externalId, q);
    return Response.json(body, { headers: { "cache-control": "private, no-store" } });
  } catch (err) {
    return failure(err);
  }
}
