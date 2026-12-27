import { failure, page, safeId } from "@/lib/api";

/* The token stays here; the browser gets only the picture. A page never
   changes, so the browser keeps it for a day. */
export async function GET(_req: Request, { params }: { params: Promise<{ externalId: string; n: string }> }) {
  const { externalId, n } = await params;
  if (!safeId(externalId) || !/^[1-9]\d{0,5}$/.test(n)) return Response.json({ detail: "Not found" }, { status: 404 });
  try {
    const p = await page(externalId, Number(n));
    if (!p) return Response.json({ detail: "No picture of that page." }, { status: 404, headers: { "cache-control": "private, max-age=60" } });
    return new Response(p.body, { headers: { "content-type": p.type, "cache-control": "private, max-age=86400" } });
  } catch (err) {
    return failure(err);
  }
}
