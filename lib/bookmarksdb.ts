/* The app's own database: bookmarks, dockets and the set-aside moments, per
   workspace. Plain node (no `server-only`), so the tests drive it
   directly; `lib/db.ts` is what the routes import. */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Pool, PoolClient } from "pg";
import { LIMIT, parseBookmark, type Bookmark, type Docket, type DocketSort, type DocketSummary, type Op, type Scope, type Slice } from "./bookmarks.ts";

export const MIGRATIONS = join(process.cwd(), "db", "migrations");
/* one key for every instance sharing a database: two starting at once take turns */
const LOCK = 0x6d696772;  // "migr"

export async function migrate(pool: Pool, dir = MIGRATIONS): Promise<number[]> {
  const files = readdirSync(dir).filter((f) => /^\d+_.*\.sql$/.test(f)).sort();
  const c = await pool.connect();
  try {
    await c.query("SELECT pg_advisory_lock($1)", [LOCK]);
    await c.query("CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())");
    const done = new Set((await c.query("SELECT version FROM schema_migrations")).rows.map((r) => Number(r.version)));
    const applied: number[] = [];
    for (const f of files) {
      const version = Number(f.split("_")[0]);
      if (done.has(version)) continue;
      await c.query("BEGIN");
      try {
        await c.query(readFileSync(join(dir, f), "utf8"));
        await c.query("INSERT INTO schema_migrations (version) VALUES ($1)", [version]);
        await c.query("COMMIT");
      } catch (err) {
        await c.query("ROLLBACK");
        throw new Error(`migration ${f} failed: ${(err as Error).message}`);
      }
      applied.push(version);
    }
    return applied;
  } finally {
    await c.query("SELECT pg_advisory_unlock($1)", [LOCK]).catch(() => {});
    c.release();
  }
}

/* a document's bookmarks, placed in characters: no seconds, no link at a time, no trimming */
const TEXT_KINDS = "('finding', 'passage')";

const row = (r: Record<string, unknown>): Bookmark => ({
  key: r.key as string, external_id: r.external_id as string, title: r.title as string,
  start: Number((r.span as { start: number }).start), end: Number((r.span as { end: number }).end),
  ...((r.span as { place?: Bookmark["place"] }).place ? { place: (r.span as { place: Bookmark["place"] }).place } : {}),
  kind: r.kind as Bookmark["kind"], trait: (r.trait as Bookmark["trait"]) ?? null, quote: r.quote as string,
  who: (r.who as string | null) ?? null, note: r.note as string, href: (r.href as string | null) ?? null,
});

type Found = { bookmarks: Bookmark[]; ids: number[] };
const found = (rows: Record<string, unknown>[]): Found => ({ bookmarks: rows.map(row), ids: rows.map((r) => Number(r.id)) });

/* `ILIKE` reads % and _ as wildcards: a search for "100%" means the characters */
const like = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/* the dockets these bookmarks are in, each with only their entries; or one whole docket */
async function docketsAround(c: PoolClient, ids: number[], whole?: number): Promise<Docket[]> {
  const entries = (await c.query(
    `SELECT e.docket_id, b.key, e.note, e.span FROM docket_entry e JOIN bookmark b ON b.id = e.bookmark_id
     WHERE ${whole === undefined ? "e.bookmark_id = ANY($1::bigint[])" : "e.docket_id = $1"} ORDER BY e.position, e.added_at`,
    [whole === undefined ? ids : whole])).rows;
  const wanted = whole === undefined ? [...new Set(entries.map((e) => Number(e.docket_id)))] : [whole];
  if (!wanted.length) return [];
  const dockets = (await c.query("SELECT id, key, title FROM docket WHERE id = ANY($1::bigint[]) ORDER BY updated_at DESC, id DESC", [wanted])).rows;
  return dockets.map((d) => ({
    key: d.key, title: d.title,
    entries: entries.filter((e) => Number(e.docket_id) === Number(d.id)).map((e) => ({
      key: e.key, note: e.note, start: e.span ? Number(e.span.start) : null, end: e.span ? Number(e.span.end) : null })),
  }));
}

async function read(c: PoolClient, workspace: string, scope: Scope): Promise<Slice> {
  const total = Number((await c.query("SELECT COUNT(*) AS n FROM bookmark WHERE workspace = $1", [workspace])).rows[0].n);
  if ("docket" in scope) {
    const d = (await c.query("SELECT id FROM docket WHERE workspace = $1 AND key = $2", [workspace, scope.docket])).rows[0];
    if (!d) return { bookmarks: [], dockets: [], aside: {}, total };
    const { bookmarks } = found((await c.query(
      `SELECT b.* FROM bookmark b JOIN docket_entry e ON e.bookmark_id = b.id WHERE e.docket_id = $1 ORDER BY e.position, e.added_at`,
      [d.id])).rows);
    return { bookmarks, dockets: await docketsAround(c, [], Number(d.id)), aside: {}, total };
  }
  if ("recording" in scope) {
    const { bookmarks, ids } = found((await c.query(
      "SELECT * FROM bookmark WHERE workspace = $1 AND external_id = $2 ORDER BY created_at, id", [workspace, scope.recording])).rows);
    const refs = (await c.query("SELECT ref FROM set_aside WHERE workspace = $1 AND external_id = $2 ORDER BY at",
                                [workspace, scope.recording])).rows.map((r) => r.ref as string);
    return { bookmarks, dockets: await docketsAround(c, ids), aside: refs.length ? { [scope.recording]: refs } : {}, total };
  }
  const q = scope.q.trim();
  const searched = `workspace = $1 AND ($2 = '' OR external_id = $2 OR title ILIKE $3 OR quote ILIKE $3 OR note ILIKE $3 OR who ILIKE $3)`;
  const loose = "NOT EXISTS (SELECT 1 FROM docket_entry e WHERE e.bookmark_id = bookmark.id)";
  const where = `${searched} AND ($4::text[] IS NULL OR COALESCE(trait->>'short', '') = ANY($4)) AND ($5 = false OR ${loose})`;
  const args = [workspace, q, like(q), scope.traits?.length ? scope.traits : null, !!scope.loose];
  const { bookmarks, ids } = found((await c.query(
    `SELECT * FROM bookmark WHERE ${where} ORDER BY created_at DESC, id DESC LIMIT $6`, [...args, scope.limit])).rows);
  const n = (await c.query(`SELECT COUNT(*) AS n, COUNT(DISTINCT external_id) AS r FROM bookmark WHERE ${where}`, args)).rows[0];
  const traits = (await c.query(
    `SELECT COALESCE(trait->>'short', '') AS short, MAX(trait->>'color') AS color, COUNT(*) AS n FROM bookmark WHERE ${searched}
     GROUP BY 1 ORDER BY COUNT(*) DESC, 1`, [workspace, q, like(q)])).rows;
  const unfiled = (await c.query(`SELECT COUNT(*) AS n FROM bookmark WHERE ${searched} AND ${loose}`, [workspace, q, like(q)])).rows[0];
  return { bookmarks, dockets: await docketsAround(c, ids), aside: {}, total, matched: Number(n.n), recordings: Number(n.r),
           facets: { traits: traits.map((t) => ({ short: t.short, color: t.color, n: Number(t.n) })), loose: Number(unfiled.n) } };
}

/* Once per workspace: a bookmark kept before the service gave each media a
   link pattern was stored with no link and had one built from its id. Each
   media's pattern is asked of the service; one that is not answering leaves
   the pass to the next read. A media with no outside link keeps none. */
export async function fillLinks(pool: Pool, workspace: string,
                                patternOf: (externalId: string) => Promise<string | null>): Promise<boolean> {
  const done = await pool.query("SELECT 1 FROM imported WHERE workspace = $1 AND what = 'bookmark-links'", [workspace]);
  if (done.rows.length) return false;
  const ids = (await pool.query("SELECT DISTINCT external_id FROM bookmark WHERE workspace = $1 AND href IS NULL", [workspace]))
    .rows.map((r) => r.external_id as string);
  const patterns = new Map<string, string | null>();
  for (let i = 0; i < ids.length; i += 8) {
    const got = await Promise.all(ids.slice(i, i + 8).map((id) => patternOf(id).then((p) => [id, p] as const).catch(() => null)));
    if (got.some((g) => g === null)) return false;
    for (const g of got) patterns.set(g![0], g![1]);
  }
  for (const [id, pattern] of patterns) {
    if (!pattern) continue;
    await pool.query(
      `UPDATE bookmark SET href = replace($3, '{t}', GREATEST(0, floor((span->>'start')::float))::bigint::text)
       WHERE workspace = $1 AND external_id = $2 AND href IS NULL AND kind NOT IN ${TEXT_KINDS}`, [workspace, id, pattern]);
  }
  await pool.query("INSERT INTO imported (workspace, what) VALUES ($1, 'bookmark-links') ON CONFLICT DO NOTHING", [workspace]);
  return true;
}

export async function slice(pool: Pool, workspace: string, scope: Scope): Promise<Slice> {
  const c = await pool.connect();
  try { return await read(c, workspace, scope); } finally { c.release(); }
}

/* Dockets most recently changed first, a title starting with the search ahead
   of one merely containing it. What a picker offers and the Dockets page lists. */
export async function docketList(pool: Pool, workspace: string, q: string, limit: number, sort: DocketSort = "recent"): Promise<{ dockets: DocketSummary[]; matched: number }> {
  const term = q.trim();
  const order = sort === "name" ? "lower(d.title), d.id" : sort === "created" ? "d.created_at DESC, d.id DESC" : "d.updated_at DESC, d.id DESC";
  const rows = (await pool.query(
    `SELECT d.key, d.title, d.updated_at, COUNT(e.bookmark_id) AS clips, COUNT(DISTINCT b.external_id) AS media,
            COALESCE(SUM(CASE WHEN b.kind IN ${TEXT_KINDS} THEN 0 ELSE GREATEST(0, COALESCE((e.span->>'end')::float8, (b.span->>'end')::float8)
                                   - COALESCE((e.span->>'start')::float8, (b.span->>'start')::float8)) END), 0) AS seconds,
            (SELECT json_build_object('external_id', fb.external_id, 'start', COALESCE((fe.span->>'start')::float8, (fb.span->>'start')::float8), 'href', fb.href,
                                      'kind', fb.kind, 'page', (fb.span->'place'->>'page')::int)
               FROM docket_entry fe JOIN bookmark fb ON fb.id = fe.bookmark_id
              WHERE fe.docket_id = d.id ORDER BY fe.position, fe.added_at LIMIT 1) AS first
     FROM docket d LEFT JOIN docket_entry e ON e.docket_id = d.id LEFT JOIN bookmark b ON b.id = e.bookmark_id
     WHERE d.workspace = $1 AND ($2 = '' OR d.title ILIKE $3)
     GROUP BY d.id ORDER BY ($2 <> '' AND d.title ILIKE $4) DESC, ${order} LIMIT $5`,
    [workspace, term, like(term), like(term).slice(1), limit])).rows;
  const matched = Number((await pool.query(
    "SELECT COUNT(*) AS n FROM docket WHERE workspace = $1 AND ($2 = '' OR title ILIKE $3)", [workspace, term, like(term)])).rows[0].n);
  return { dockets: rows.map((r) => ({ key: r.key, title: r.title, clips: Number(r.clips), seconds: Number(r.seconds),
    media: Number(r.media), updated: new Date(r.updated_at).toISOString(), first: r.first ?? null })), matched };
}

/* how many bookmarks each recording has, for the library's rows */
export async function counts(pool: Pool, workspace: string): Promise<Record<string, number>> {
  const rows = (await pool.query("SELECT external_id, COUNT(*) AS n FROM bookmark WHERE workspace = $1 GROUP BY external_id", [workspace])).rows;
  return Object.fromEntries(rows.map((r) => [r.external_id, Number(r.n)]));
}

const fine = (start: unknown, end: unknown) =>
  Number.isFinite(Number(start)) && Number.isFinite(Number(end)) && Number(start) >= 0 && Number(end) > Number(start);

async function save(c: PoolClient, workspace: string, raw: unknown): Promise<number> {
  const b = parseBookmark(raw);
  if (!b) throw new TypeError("not a bookmark");
  const found = await c.query("SELECT id FROM bookmark WHERE workspace = $1 AND key = $2", [workspace, b.key]);
  if (found.rows.length) return Number(found.rows[0].id);
  return Number((await c.query(
    `INSERT INTO bookmark (workspace, key, external_id, title, kind, span, trait, quote, who, note, href)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
    [workspace, b.key, b.external_id, b.title, b.kind, JSON.stringify({ start: b.start, end: b.end, ...(b.place ? { place: b.place } : {}) }),
     b.trait ? JSON.stringify(b.trait) : null, b.quote, b.who, b.note, b.href])).rows[0].id);
}

const docketId = async (c: PoolClient, workspace: string, key: string): Promise<number | null> => {
  const r = await c.query("SELECT id FROM docket WHERE workspace = $1 AND key = $2", [workspace, key]);
  return r.rows.length ? Number(r.rows[0].id) : null;
};
const bookmarkId = async (c: PoolClient, workspace: string, key: string): Promise<number | null> => {
  const r = await c.query("SELECT id FROM bookmark WHERE workspace = $1 AND key = $2", [workspace, key]);
  return r.rows.length ? Number(r.rows[0].id) : null;
};
const touch = (c: PoolClient, id: number) => c.query("UPDATE docket SET updated_at = now() WHERE id = $1", [id]);

/* Applied in order, in one transaction, under a lock per workspace so two
   writers queue instead of interleaving. An operation naming something already
   gone does nothing, rather than failing the rest: a teammate may have removed it. */
export async function apply(pool: Pool, workspace: string, ops: Op[]): Promise<void> {
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    await c.query("SELECT pg_advisory_xact_lock(hashtext($1))", ["bookmarks:" + workspace]);
    for (const o of ops) {
      switch (o.op) {
        case "save":
          await save(c, workspace, o.bookmark);
          break;
        case "unsave":
          await c.query("DELETE FROM bookmark WHERE workspace = $1 AND key = $2", [workspace, String(o.key)]);
          break;
        case "note":
          await c.query("UPDATE bookmark SET note = $3 WHERE workspace = $1 AND key = $2",
                        [workspace, String(o.key), String(o.note).slice(0, LIMIT.note)]);
          break;
        case "span":
          if (!fine(o.start, o.end)) throw new RangeError("a bookmark ends after it starts");
          /* a document's bookmark is a passage, not a range to trim, and its span holds where it is */
          await c.query(`UPDATE bookmark SET span = $3 WHERE workspace = $1 AND key = $2 AND kind NOT IN ${TEXT_KINDS}`,
                        [workspace, String(o.key), JSON.stringify({ start: Number(o.start), end: Number(o.end) })]);
          break;
        case "docket.create":
          if (typeof o.key !== "string" || !o.key || o.key.length > 100) throw new TypeError("a docket needs a key");
          await c.query("INSERT INTO docket (workspace, key, title) VALUES ($1, $2, $3) ON CONFLICT (workspace, key) DO NOTHING",
                        [workspace, o.key, String(o.title ?? "").slice(0, LIMIT.title)]);
          break;
        case "docket.rename":
          await c.query("UPDATE docket SET title = $3, updated_at = now() WHERE workspace = $1 AND key = $2",
                        [workspace, String(o.key), String(o.title).slice(0, LIMIT.title)]);
          break;
        case "docket.delete":
          await c.query("DELETE FROM docket WHERE workspace = $1 AND key = $2", [workspace, String(o.key)]);
          break;
        case "docket.add": {
          const d = await docketId(c, workspace, String(o.docket));
          if (d === null) break;
          const b = await save(c, workspace, o.bookmark);
          const n = Number((await c.query("SELECT COUNT(*) AS n FROM docket_entry WHERE docket_id = $1", [d])).rows[0].n);
          if (n >= LIMIT.entries) throw new RangeError(`a docket holds at most ${LIMIT.entries} clips`);
          await c.query(
            `INSERT INTO docket_entry (docket_id, bookmark_id, position)
             VALUES ($1, $2, COALESCE((SELECT MAX(position) + 1 FROM docket_entry WHERE docket_id = $1), 0))
             ON CONFLICT DO NOTHING`, [d, b]);
          await touch(c, d);
          break;
        }
        case "docket.remove": {
          const d = await docketId(c, workspace, String(o.docket));
          const b = await bookmarkId(c, workspace, String(o.key));
          if (d === null || b === null) break;
          await c.query("DELETE FROM docket_entry WHERE docket_id = $1 AND bookmark_id = $2", [d, b]);
          await touch(c, d);
          break;
        }
        case "docket.order": {
          const d = await docketId(c, workspace, String(o.docket));
          if (d === null) break;
          const keys = Array.isArray(o.keys) ? o.keys.filter((k) => typeof k === "string") : [];
          const rows = (await c.query(
            `SELECT e.bookmark_id, b.key FROM docket_entry e JOIN bookmark b ON b.id = e.bookmark_id
             WHERE e.docket_id = $1 ORDER BY e.position, e.added_at`, [d])).rows;
          const named = keys.map((k) => rows.find((r) => r.key === k)).filter(Boolean);
          const all = [...named, ...rows.filter((r) => !keys.includes(r.key))];
          for (let i = 0; i < all.length; i++) {
            await c.query("UPDATE docket_entry SET position = $3 WHERE docket_id = $1 AND bookmark_id = $2", [d, all[i].bookmark_id, i]);
          }
          await touch(c, d);
          break;
        }
        case "entry.note":
        case "entry.span": {
          const d = await docketId(c, workspace, String(o.docket));
          const b = await bookmarkId(c, workspace, String(o.key));
          if (d === null || b === null) break;
          if (o.op === "entry.note") {
            await c.query("UPDATE docket_entry SET note = $3 WHERE docket_id = $1 AND bookmark_id = $2",
                          [d, b, String(o.note).slice(0, LIMIT.note)]);
          } else {
            if (o.start !== null && !fine(o.start, o.end)) throw new RangeError("a clip ends after it starts");
            await c.query(`UPDATE docket_entry e SET span = $3 FROM bookmark k
                            WHERE e.docket_id = $1 AND e.bookmark_id = $2 AND k.id = e.bookmark_id AND k.kind NOT IN ${TEXT_KINDS}`,
                          [d, b, o.start === null ? null : JSON.stringify({ start: Number(o.start), end: Number(o.end) })]);
          }
          await touch(c, d);
          break;
        }
        case "aside":
          await c.query("INSERT INTO set_aside (workspace, external_id, ref) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
                        [workspace, String(o.external_id), String(o.ref)]);
          break;
        case "unaside":
          await c.query("DELETE FROM set_aside WHERE workspace = $1 AND external_id = $2", [workspace, String(o.external_id)]);
          break;
        default:
          throw new TypeError(`unknown operation ${(o as { op?: unknown }).op}`);
      }
    }
    await c.query("COMMIT");
  } catch (err) {
    await c.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    c.release();
  }
}
