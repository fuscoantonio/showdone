import { ApiError, failure, safeId } from "@/lib/api";
import { failed, savedWaveform } from "@/lib/db";

/* A recording's waveform, made here the first time it is asked for, and
   kept: the browser holds it for a day. */
export async function GET(_req: Request, { params }: { params: Promise<{ externalId: string }> }) {
  const { externalId } = await params;
  if (!safeId(externalId)) return Response.json({ detail: "Not found" }, { status: 404 });
  try {
    const w = await savedWaveform(externalId);
    if (!w) return Response.json({ detail: "This media has no sound to draw." }, { status: 404, headers: { "cache-control": "private, max-age=60" } });
    return new Response(Buffer.from(w.peaks), { headers: { "content-type": "application/octet-stream", "x-per-s": String(w.perS),
                                                           "cache-control": "private, max-age=86400" } });
  } catch (err) {
    /* the archive refusing the recording, or the app's own store */
    return err instanceof ApiError ? failure(err) : failed(err);
  }
}
