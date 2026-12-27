import { addLink, ApiError, failure } from "@/lib/api";
import { parseLinks } from "@/lib/adding";
import { jsonBody, notWritable, NO_STORE } from "@/lib/write";

export async function POST(req: Request) {
  const refuse = notWritable();
  if (refuse) return refuse;
  const body = await jsonBody(req);
  const text = typeof body?.links === "string" ? body.links : "";
  if (text.length > 20_000) return Response.json({ detail: "Paste fewer links at once." }, { status: 422, headers: NO_STORE });
  const { links, refused } = parseLinks(text);
  if (links.length > 50) return Response.json({ detail: "At most 50 links at once." }, { status: 422, headers: NO_STORE });
  const added: { externalId: string | null; uri: string; sourceId: number }[] = [];
  for (const uri of links) {
    try {
      const made = await addLink(uri);
      added.push({ uri, externalId: made.external_id, sourceId: made.source_id });
    } catch (err) {
      /* the service's own reason, for a link it cannot read or one naming many media */
      if (err instanceof ApiError && err.status === 422) refused.push({ line: uri, reason: err.message });
      else return failure(err);
    }
  }
  return Response.json({ added, refused }, { headers: NO_STORE });
}
