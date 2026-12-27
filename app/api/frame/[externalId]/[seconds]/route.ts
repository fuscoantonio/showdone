import { failure, frame, safeId } from "@/lib/api";

/* The token stays here; the browser gets only the image. A frame never
   changes, so the browser keeps it for a day. */
export async function GET(_req: Request, { params }: { params: Promise<{ externalId: string; seconds: string }> }) {
  const { externalId, seconds } = await params;
  const s = Number(seconds);
  if (!safeId(externalId) || !/^\d{1,6}$/.test(seconds) || !Number.isFinite(s)) {
    return Response.json({ detail: "Not found" }, { status: 404 });
  }
  try {
    const f = await frame(externalId, s);
    if (!f) return Response.json({ detail: "No frame there." }, { status: 404, headers: { "cache-control": "private, max-age=300" } });
    return new Response(f.body, { headers: { "content-type": f.type, "cache-control": "private, max-age=86400" } });
  } catch (err) {
    return failure(err);
  }
}
