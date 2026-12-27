import { DOCKET_SORTS, pageSize, type DocketSort } from "@/lib/bookmarks";
import { failed, savedDockets } from "@/lib/db";
import { NO_STORE } from "@/lib/write";

/* dockets, most recently changed first; ?q= searches their titles */
export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  try {
    const sort = DOCKET_SORTS.find((s) => s === params.get("sort")) as DocketSort | undefined;
    return Response.json(await savedDockets((params.get("q") ?? "").slice(0, 200), pageSize(params.get("limit")), sort), { headers: NO_STORE });
  } catch (err) {
    return failed(err);
  }
}
