import { parseScope } from "@/lib/bookmarks";
import { failed, savedApply, savedCounts, savedSlice } from "@/lib/db";
import { jsonBody, NO_STORE } from "@/lib/write";

/* a slice: ?recording=, ?docket=, or ?q=&limit= for the newest; ?counts for the library */
export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const scope = parseScope(params);
  if (!scope && !params.has("counts")) {
    return Response.json({ detail: "Name a media, a docket, or a search." }, { status: 422, headers: NO_STORE });
  }
  try {
    return Response.json(scope ? await savedSlice(scope) : { counts: await savedCounts() }, { headers: NO_STORE });
  } catch (err) {
    return failed(err);
  }
}

/* the page reads its slice again afterwards, so nothing comes back but whether it landed */
export async function POST(req: Request) {
  const body = await jsonBody(req);
  const ops = Array.isArray(body?.ops) ? body.ops : null;
  if (!ops || ops.length > 200) return Response.json({ detail: "Send 1 to 200 operations." }, { status: 422, headers: NO_STORE });
  try {
    await savedApply(ops);
    return Response.json({ ok: true }, { headers: NO_STORE });
  } catch (err) {
    return failed(err);
  }
}
