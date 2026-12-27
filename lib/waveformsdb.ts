/* Waveforms kept in the app's own store. Plain node, like bookmarksdb,
   so the tests drive it directly. */
import type { Pool } from "pg";

export type Kept = { perS: number; peaks: Uint8Array };

export async function keptWaveform(pool: Pool, workspace: string, externalId: string): Promise<Kept | null> {
  const r = await pool.query("SELECT per_s, peaks FROM waveform WHERE workspace = $1 AND external_id = $2", [workspace, externalId]);
  return r.rows[0] ? { perS: r.rows[0].per_s, peaks: new Uint8Array(r.rows[0].peaks) } : null;
}

export async function keepWaveform(pool: Pool, workspace: string, externalId: string, w: Kept): Promise<void> {
  await pool.query(
    `INSERT INTO waveform (workspace, external_id, per_s, peaks) VALUES ($1, $2, $3, $4)
     ON CONFLICT (workspace, external_id) DO UPDATE SET per_s = $3, peaks = $4, made_at = now()`,
    [workspace, externalId, w.perS, Buffer.from(w.peaks)]);
}
