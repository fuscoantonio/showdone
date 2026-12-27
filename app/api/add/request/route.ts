import { createRequest, failure } from "@/lib/api";
import { failed, tickedTraits } from "@/lib/db";
import { buildRequest, findsByTrait } from "@/lib/adding";
import { ids, jsonBody, names, notWritable, NO_STORE } from "@/lib/write";

export async function POST(req: Request) {
  const refuse = notWritable();
  if (refuse) return refuse;
  const body = await jsonBody(req);
  const contentIds = ids(body?.ids), chosen = names(body?.capabilities), traits = names(body?.traits);
  if (!contentIds.length || !chosen.length) {
    return Response.json({ detail: "Choose at least one media and one thing to run." }, { status: 422, headers: NO_STORE });
  }
  if (findsByTrait(chosen) && !traits.length) {
    return Response.json({ detail: "Tick at least one trait to look for." }, { status: 422, headers: NO_STORE });
  }
  let asked;
  try {
    asked = findsByTrait(chosen) ? await tickedTraits(traits) : [];
  } catch (err) {
    return failed(err);
  }
  try {
    const made = await createRequest(buildRequest(contentIds, chosen, asked, names(body?.rerun)));
    return Response.json({ requestId: made.request_id }, { headers: NO_STORE });
  } catch (err) {
    return failure(err);
  }
}
