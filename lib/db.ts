/* The routes' handle on the app's database: one pool per process, migrated
   once before its first use. */
import "server-only";
import { Pool } from "pg";
import type { DocketSort, Op, Scope } from "./bookmarks.ts";
import { apply as applyOps, counts, docketList, fillLinks, migrate, slice } from "./bookmarksdb.ts";
import { importTraits, traitApply, traitList } from "./traitsdb.ts";
import type { Trait, TraitOp } from "./traits.ts";
import { content, legacyTraits, recordingSource, WORKSPACE } from "./api";
import { makePeaks } from "./makepeaks.ts";
import { PER_S } from "./peaks.ts";
import { keepWaveform, keptWaveform, type Kept } from "./waveformsdb.ts";
import { NO_STORE } from "./write";

export class NoDatabase extends Error {}

type Held = { pool: Pool; ready: Promise<unknown> };
/* kept on globalThis: `next dev` reloads modules, and each reload would open another pool */
const held = globalThis as unknown as { appDb?: Held };

function db(): Held {
  const url = (process.env.SHOWDONE_DATABASE_URL ?? "").trim();
  if (!url) throw new NoDatabase("SHOWDONE_DATABASE_URL is not set: the app keeps traits, bookmarks and dockets in its own Postgres database");
  if (!held.appDb) {
    const pool = new Pool({ connectionString: url, max: 5, connectionTimeoutMillis: 8000 });
    held.appDb = { pool, ready: migrate(pool) };
    held.appDb.ready.catch(() => { held.appDb = undefined; });
  }
  return held.appDb;
}

async function ready() {
  const { pool, ready: done } = db();
  await done;
  return pool;
}

export async function savedSlice(scope: Scope) {
  const pool = await ready();
  await fillLinks(pool, WORKSPACE, async (id) => (await content(id))?.link_at ?? null).catch(() => false);
  return slice(pool, WORKSPACE, scope);
}
export const savedCounts = async () => counts(await ready(), WORKSPACE);
export const savedDockets = async (q: string, limit: number, sort?: DocketSort) => docketList(await ready(), WORKSPACE, q, limit, sort);
export const savedApply = async (ops: Op[]) => applyOps(await ready(), WORKSPACE, ops);

/* the workspace's traits, the app's own; the list the archive kept before is brought in once */
export async function savedTraits(): Promise<Trait[]> {
  const pool = await ready();
  await importTraits(pool, WORKSPACE, legacyTraits);
  return traitList(pool, WORKSPACE);
}
/* the ticked slugs as the traits themselves, for a processing request; a slug no longer here is an error */
export async function tickedTraits(slugs: string[]): Promise<Trait[]> {
  const have = await savedTraits();
  const gone = slugs.filter((s) => !have.some((t) => t.slug === s));
  if (gone.length) throw new RangeError(`These traits are gone: ${gone.join(", ")}. Reload and tick again.`);
  return slugs.map((s) => have.find((t) => t.slug === s)!);
}
export async function savedTraitOp(op: TraitOp): Promise<Trait[]> {
  const pool = await ready();
  await importTraits(pool, WORKSPACE, legacyTraits);
  return traitApply(pool, WORKSPACE, op);
}

/* A recording's waveform: the one kept, else made once from its stored
   sound and kept. Null for one with no sound to draw: no stored file, or a
   picture to look at instead. One making at a time per recording. */
const making = globalThis as unknown as { waveforms?: Map<string, Promise<Kept | null>> };
export async function savedWaveform(externalId: string): Promise<Kept | null> {
  const pool = await ready();
  const kept = await keptWaveform(pool, WORKSPACE, externalId);
  if (kept) return kept;
  const busy = (making.waveforms ??= new Map());
  let job = busy.get(externalId);
  if (!job) {
    job = (async () => {
      const r = await recordingSource(externalId);
      if (!r || !r.content_type.startsWith("audio/")) return null;
      const w = { perS: PER_S, peaks: await makePeaks(r.url, r.headers) };
      await keepWaveform(pool, WORKSPACE, externalId, w);
      return w;
    })().finally(() => busy.delete(externalId));
    busy.set(externalId, job);
  }
  return job;
}

/* what a route answers when the database refused or could not be reached */
export function failed(err: unknown) {
  if (err instanceof NoDatabase) return Response.json({ detail: err.message }, { status: 503, headers: NO_STORE });
  if (err instanceof TypeError || err instanceof RangeError) {
    return Response.json({ detail: err.message }, { status: 422, headers: NO_STORE });
  }
  console.warn(`[db] ${(err as Error)?.message}`);
  return Response.json({ detail: "This is not available right now. Try again in a moment." }, { status: 502, headers: NO_STORE });
}
