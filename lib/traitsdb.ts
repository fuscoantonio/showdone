/* The workspace's traits, in the app's own database. Plain node, like
   bookmarksdb, so the tests drive it directly. Each change is applied to the
   list as it is then, under a lock per workspace, so a teammate's change made
   meanwhile is kept. */
import type { Pool, PoolClient } from "pg";
import { applyTraitOp, parseTraits, type Trait, type TraitOp } from "./traits.ts";

const read = async (c: Pool | PoolClient, workspace: string): Promise<Trait[]> =>
  (await c.query("SELECT slug, name, short, color, definition FROM trait WHERE workspace = $1 ORDER BY created_at, id", [workspace]))
    .rows.map((r) => ({ slug: r.slug, name: r.name, short: r.short, color: r.color, definition: r.definition }));

export const traitList = (pool: Pool, workspace: string) => read(pool, workspace);

async function locked<T>(pool: Pool, workspace: string, work: (c: PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    await c.query("SELECT pg_advisory_xact_lock(hashtext($1))", ["traits:" + workspace]);
    const out = await work(c);
    await c.query("COMMIT");
    return out;
  } catch (err) {
    await c.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    c.release();
  }
}

/* one change; RangeError or TypeError for one that cannot be made */
export function traitApply(pool: Pool, workspace: string, op: TraitOp): Promise<Trait[]> {
  return locked(pool, workspace, async (c) => {
    const before = await read(c, workspace);
    const after = applyTraitOp(before, op);
    const kept = new Set(after.map((t) => t.slug));
    for (const t of before) if (!kept.has(t.slug)) await c.query("DELETE FROM trait WHERE workspace = $1 AND slug = $2", [workspace, t.slug]);
    for (const t of after) {
      await c.query(
        `INSERT INTO trait (workspace, slug, name, short, color, definition) VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (workspace, slug) DO UPDATE SET name = $3, short = $4, color = $5, definition = $6`,
        [workspace, t.slug, t.name, t.short, t.color, t.definition]);
    }
    return read(c, workspace);
  });
}

/* Once per workspace: the list the archive service kept before this app did, read by
   `fetch` (null when it cannot say, so the import waits for a later try).
   Never again once done, so deleting every trait does not bring them back. */
export async function importTraits(pool: Pool, workspace: string, fetch: () => Promise<unknown | null>): Promise<boolean> {
  const done = await pool.query("SELECT 1 FROM imported WHERE workspace = $1 AND what = 'traits'", [workspace]);
  if (done.rows.length) return false;
  const raw = await fetch().catch(() => null);
  if (raw === null) return false;
  const list = parseTraits(raw);
  return locked(pool, workspace, async (c) => {
    const again = await c.query("SELECT 1 FROM imported WHERE workspace = $1 AND what = 'traits'", [workspace]);
    if (again.rows.length) return false;
    for (const t of list) {
      await c.query(
        `INSERT INTO trait (workspace, slug, name, short, color, definition) VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (workspace, slug) DO NOTHING`, [workspace, t.slug, t.name, t.short, t.color, t.definition]);
    }
    await c.query("INSERT INTO imported (workspace, what) VALUES ($1, 'traits')", [workspace]);
    return true;
  });
}
