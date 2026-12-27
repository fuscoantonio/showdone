/* Only a real interaction inside a panel unlocks it (wheel, touch, a drag on
   its scrollbar, a scrolling key), never a bare `scroll` event: the panel's
   own following fires that too, and would unlock itself. */

export const QUIET_MS = 10_000;

export type Follow = { locked: boolean; until: number };

export const LOCKED: Follow = { locked: true, until: 0 };

export const interact = (now: number): Follow => ({ locked: false, until: now + QUIET_MS });

export function tick(f: Follow, now: number): Follow {
  return !f.locked && now >= f.until ? LOCKED : f;
}

export const relock = (): Follow => LOCKED;

export const follows = (f: Follow, playing: boolean) => f.locked && playing;

export const SCROLL_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "]);
