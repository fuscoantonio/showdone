/* No YouTube script is loaded: the page posts JSON commands to the frame and
   reads the JSON the frame posts back (`enablejsapi=1`). */

/* YouTube's own numbers for the player's state */
export const ENDED = 0, PLAYING = 1, PAUSED = 2, BUFFERING = 3;

export type Report = { time?: number; state?: number; rate?: number; ready?: boolean };

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

/* null when it is not the player talking. `onReady` says the player will now
   take commands. */
export function parseReport(data: unknown): Report | null {
  let d: unknown = data;
  if (typeof d === "string") {
    try { d = JSON.parse(d); } catch { return null; }
  }
  if (!d || typeof d !== "object") return null;
  const { event, info } = d as { event?: unknown; info?: unknown };
  if (event === "onReady") return { ready: true };
  if (event === "onStateChange") return num(info) === undefined ? null : { state: num(info) };
  if (event === "onPlaybackRateChange") return num(info) === undefined ? null : { rate: num(info) };
  if ((event === "infoDelivery" || event === "initialDelivery") && info && typeof info === "object") {
    const i = info as Record<string, unknown>;
    const r: Report = {};
    if (num(i.currentTime) !== undefined) r.time = num(i.currentTime);
    if (num(i.playerState) !== undefined) r.state = num(i.playerState);
    if (num(i.playbackRate) !== undefined) r.rate = num(i.playbackRate);
    return Object.keys(r).length ? r : null;
  }
  return null;
}

/* Positions arrive a few times a second and each would re-render the whole
   screen: one reaches it at most every PUBLISH_MS, unless it JUMPED. */
export const PUBLISH_MS = 250;
export const JUMP = 2;

export function publish(last: { t: number; at: number } | null, t: number, now: number): boolean {
  if (!last) return true;
  return now - last.at >= PUBLISH_MS || Math.abs(t - last.t) >= JUMP;
}


/* the embed plays at most 2x */
export const SKIM_RATES = [1, 1.25, 1.5, 1.75, 2];
export const SKIM_DEFAULT = 1.5;


export type SkimMode = { kind: "speed"; rate: number };

export const skimMode = (rate: number): SkimMode => ({ kind: "speed", rate });

/* before any report the player's own speed is taken as 1 */
export function skimPlayback(mode: SkimMode, playerRate: number | null): { set: number; restore: number } {
  return { set: mode.rate, restore: playerRate ?? 1 };
}

export const rateLabel = (r: number) => `${r}×`;
