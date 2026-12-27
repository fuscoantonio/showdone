import { failed, savedTraitOp } from "@/lib/db";
import type { TraitOp } from "@/lib/traits";
import { jsonBody, NO_STORE } from "@/lib/write";

/* one change, applied to the traits as they are now; the app's own data, like bookmarks */
export async function POST(req: Request) {
  const body = await jsonBody(req);
  try {
    return Response.json({ traits: await savedTraitOp(body as TraitOp) }, { headers: NO_STORE });
  } catch (err) {
    return failed(err);
  }
}
