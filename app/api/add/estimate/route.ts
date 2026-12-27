import { estimate, failure } from "@/lib/api";
import { failed, tickedTraits } from "@/lib/db";
import { buildRequest, findsByTrait } from "@/lib/adding";
import { ids, jsonBody, names, notWritable, NO_STORE } from "@/lib/write";

export async function POST(req: Request) {
  const refuse = notWritable();
  if (refuse) return refuse;
  const body = await jsonBody(req);
  const contentIds = ids(body?.ids);
  if (!contentIds.length) return Response.json({ detail: "No media to estimate." }, { status: 422, headers: NO_STORE });
  const chosen = names(body?.capabilities);
  let asked;
  try {
    asked = findsByTrait(chosen) ? await tickedTraits(names(body?.traits)) : [];
  } catch (err) {
    return failed(err);
  }
  try {
    return Response.json(await estimate(buildRequest(contentIds, chosen, asked, names(body?.rerun))), { headers: NO_STORE });
  } catch (err) {
    return failure(err);
  }
}
