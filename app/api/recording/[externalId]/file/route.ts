import { failure, recordingFile, safeId } from "@/lib/api";

const PASSED = ["content-type", "content-length", "content-range", "accept-ranges", "etag", "last-modified"];

/* A recording the service keeps on its own disk: the browser cannot reach
   it and must not hold the token, so the bytes pass through here, a range at a time. */
export async function GET(req: Request, { params }: { params: Promise<{ externalId: string }> }) {
  const { externalId } = await params;
  if (!safeId(externalId)) return Response.json({ detail: "Not found" }, { status: 404 });
  try {
    const r = await recordingFile(externalId, req.headers.get("range"), req.signal);
    const headers = new Headers({ "cache-control": "private, no-store" });
    for (const h of PASSED) { const v = r.headers.get(h); if (v) headers.set(h, v); }
    return new Response(r.body, { status: r.status, headers });
  } catch (err) {
    return failure(err);
  }
}
