import { useSyncExternalStore } from "react";
import { SLOT } from "@bearing/domain/freshness";
import { SAMPLE_NOW } from "@bearing/domain/sample/follows";
import { reader } from "./backend";

// ---- Clock ----
// Sample data is pinned to a fixed instant, and the clock moves on from there in real time so
// that countdowns tick naturally. Real data lives in real time.

// With a store the world lives in real time until the store says otherwise (a store holding the
// sample has a clock of its own, `frame.clock`). Starting on the sample's instant there drew the
// first second of every page some two weeks in the past: "Starts in 14 days" for a match that
// begins in eight hours.
let clock: { pinned: number; since: number } | null = reader
  ? null
  : { pinned: Date.parse(SAMPLE_NOW), since: Date.now() };

const listeners = new Set<() => void>();

let current = nowMs();

let timer: ReturnType<typeof setInterval> | undefined;

export function setClock(next: { pinned: string; since: number } | null) {
  const was = clock;
  clock = next ? { pinned: Date.parse(next.pinned), since: next.since } : null;
  if (was?.pinned === clock?.pinned && was?.since === clock?.since) return;
  // What is drawn from now on reads the new time at once; what was drawn already is drawn
  // again straight after (not here: this runs while a page is being drawn).
  current = nowMs();
  setTimeout(tick, 0);
}

/** Whether the world is the sample, pinned to its instant, and not real time. */
export function pinned(): boolean {
  return clock !== null;
}

/** The current instant of the world, without subscribing to it. */
export function nowMs(): number {
  return clock ? clock.pinned + (Date.now() - clock.since) : Date.now();
}

function tick() {
  current = nowMs();
  for (const l of listeners) l();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!timer) timer = setInterval(tick, 1000);
  return () => {
    listeners.delete(listener);
    if (!listeners.size && timer) {
      clearInterval(timer);
      timer = undefined;
    }
  };
}

/** Current instant, ticking every second. */
export function useNow(): number {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => current,
  );
}

/** Current instant rounded to the minute, for views that shouldn't re-render every second. */
export function useMinute(): number {
  const now = useNow();
  return Math.floor(now / 60_000) * 60_000;
}

/**
 * The start of the half hour the world's clock is in (`SLOT`), for views that ask the store
 * about the time around now: the question stays the same for half an hour.
 */
export function useSlot(): number {
  return useSyncExternalStore(subscribeSlot, slotNow, slotNow);
}

function slotNow(): number {
  return Math.floor(nowMs() / SLOT) * SLOT;
}

function subscribeSlot(listener: () => void) {
  // Looked at twice a minute; React draws again only when the half hour has moved on.
  const timer = setInterval(listener, 30_000);
  return () => clearInterval(timer);
}
