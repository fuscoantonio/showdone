export type Range = { min: number; max: number; initial: number; step: number };

/* px */
export const SIDE: Range = { min: 300, max: 560, initial: 380, step: 20 };
/* percent of the column's width, used only when the transcript sits under the video */
export const VIDEO: Range = { min: 40, max: 100, initial: 60, step: 5 };

/* BARS is the player's bar and the row under it, `--bars` in the CSS: the
   transcript sits beside the video only while the video's side keeps that much */
export const BARS = 460;
export const COLUMN_GAP = 16;
export const TX: Range = { min: 280, max: 720, initial: 360, step: 20 };

export const beside = (column: number, tx: number) => column - tx - COLUMN_GAP >= BARS;
export const txMax = (column: number) => Math.max(TX.min, Math.min(TX.max, column - COLUMN_GAP - BARS));

/* `left`: the transcript is first, so dragging right widens it */
export function dragTx(startWidth: number, startX: number, x: number, column: number, left = false): number {
  const moved = left ? x - startX : startX - x;
  return Math.round(clamp(startWidth + moved, TX.min, txMax(column)));
}

/* px; dragging the handle up makes the timeline taller */
export const TL: Range = { min: 120, max: 640, initial: 190, step: 20 };
export function dragTl(startHeight: number, startY: number, y: number): number {
  return Math.round(clamp(startHeight + (startY - y), TL.min, TL.max));
}

export type Panels = { transcript: boolean; moments: boolean; timeline: boolean };
export function storedPanels(raw: unknown): Panels {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return { transcript: o.transcript !== false, moments: o.moments !== false, timeline: o.timeline !== false };
}

/* the main column never gets narrower than this, whatever the panel asks */
export const MAIN_MIN = 420;

export const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

export const sideMax = (room: number) => Math.max(SIDE.min, Math.min(SIDE.max, room - MAIN_MIN));

/* With the panel on the right the divider is its LEFT edge, so moving left
   widens it; `left` puts the panel on the left. `room` is the width the two
   columns share. */
export function dragSide(startWidth: number, startX: number, x: number, room: number, left = false): number {
  const moved = left ? x - startX : startX - x;
  return Math.round(clamp(startWidth + moved, SIDE.min, sideMax(room)));
}

export function dragVideo(startPct: number, startY: number, y: number, column: number): number {
  if (!(column > 0)) return startPct;
  const width = (startPct / 100) * column + ((y - startY) * 16) / 9;
  return Math.round(clamp((width / column) * 100, VIDEO.min, VIDEO.max));
}

/* `grow` is the key that makes the thing bigger; null: a key this separator does not answer */
export type Grow = "ArrowLeft" | "ArrowRight" | "ArrowDown" | "ArrowUp";
const SHRINK: Record<Grow, string> = { ArrowLeft: "ArrowRight", ArrowRight: "ArrowLeft", ArrowDown: "ArrowUp", ArrowUp: "ArrowDown" };

export function keyed(value: number, key: string, r: Range, grow: Grow, max = r.max): number | null {
  const shrink = SHRINK[grow];
  if (key === grow) return clamp(value + r.step, r.min, max);
  if (key === shrink) return clamp(value - r.step, r.min, max);
  if (key === "Home") return r.min;
  if (key === "End") return max;
  return null;
}

export type Sizes = { side: number; video: number; tx: number; tl: number };
export function storedSizes(raw: unknown): Sizes {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const n = (v: unknown, r: Range) => (typeof v === "number" && Number.isFinite(v) ? clamp(Math.round(v), r.min, r.max) : r.initial);
  return { side: n(o.side, SIDE), video: n(o.video, VIDEO), tx: n(o.tx, TX), tl: n(o.tl, TL) };
}

/* Sets the panel's own scrollTop: `scrollIntoView` would scroll the page too.
   All arguments are in the panel's coordinates; null when already wholly in view.
   An item too tall to show from `at` of the way down goes to the TOP instead and
   is left alone once its top shows, or its first words fall below the pane's edge. */
export function inView(top: number, bottom: number, scrollTop: number, height: number, at = 1 / 3): number | null {
  /* in whole pixels: 300 * (1 - 1/3) is 200.00000000000003, not 200 */
  const tall = bottom - top > Math.round(height * (1 - at));
  if (tall) return top >= scrollTop && top < scrollTop + height * at ? null : Math.max(0, Math.round(top));
  if (top >= scrollTop && bottom <= scrollTop + height) return null;
  return Math.max(0, Math.round(top - height * at));
}

/* `room` is the column's height less the controls, the handle and the lanes, measured */
export const VIDEO_FLOOR = 240;

export function fitVideo(pct: number, column: number, room: number): number {
  const chosen = (clamp(pct, VIDEO.min, VIDEO.max) / 100) * column;
  /* 0 is not measured yet; below 0 nothing is left, which is the floor, not the share */
  const fits = room > 0 ? (room * 16) / 9 : room < 0 ? 0 : chosen;
  return Math.floor(Math.min(column, Math.max(VIDEO_FLOOR, Math.min(chosen, fits))));
}

export type Arrangement = { id: string; label: string; txFirst: boolean; momentsFirst: boolean };
/* the first is the default */
export const ARRANGEMENTS: Arrangement[] = [
  { id: "tvm", label: "Transcript · Player · Findings", txFirst: true, momentsFirst: false },
  { id: "vtm", label: "Player · Transcript · Findings", txFirst: false, momentsFirst: false },
  { id: "mvt", label: "Findings · Player · Transcript", txFirst: false, momentsFirst: true },
  { id: "mtv", label: "Findings · Transcript · Player", txFirst: true, momentsFirst: true },
];

export const storedArrangement = (raw: string | null): Arrangement =>
  ARRANGEMENTS.find((a) => a.id === raw) ?? ARRANGEMENTS[0];

export function columns(a: Arrangement): ("video" | "transcript" | "moments")[] {
  const main: ("video" | "transcript")[] = a.txFirst ? ["transcript", "video"] : ["video", "transcript"];
  return a.momentsFirst ? ["moments", ...main] : [...main, "moments"];
}

export const direction = (top: number, scrollTop: number) => (top < scrollTop ? "up" : "down");
