import { useEffect, useSyncExternalStore } from "react";
import type { Broadcast, Recording } from "@bearing/domain";

/**
 * Where a match can be watched: its broadcasts while it is to come or under way, the
 * recordings of its games once it is over. Nothing here offers a channel as a way to watch a
 * match again; a finished match without a recording has no button at all.
 *
 * A player is put in the page only when the viewer asks for it, never on its own: until then
 * no other site is loaded and nothing of the viewer's is sent anywhere. YouTube plays in its
 * privacy-enhanced form; Twitch only where the player can be the 400 pixels wide Twitch asks
 * for, and is opened on Twitch otherwise; Kick plays its channels. Everything else opens on its
 * own site.
 */

/** Something to watch, and what to call it while it plays. */
export interface Watching {
  item: Broadcast | Recording;
  /** "Game 2 · English", for the player's own label (shown as two facts, not with the dot). */
  title: string;
  /** The match it belongs to, so that the match's page draws it. */
  matchId?: string;
}

// ---- What is playing, wherever it is drawn ----

/*
 * One thing plays at a time. It is drawn on its match's page (`MatchPlayer`) where that is
 * open, and by the dock (`WatchDock`) everywhere else, so that it keeps going while the viewer
 * browses on. Moving between the two loads it again: an embedded player cannot be carried
 * from one place in the page to another, and none of them says how far it had got.
 */
export let playing: Watching | null = null;

const listeners = new Set<() => void>();

export function tell() {
  for (const l of listeners) l();
}

export function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

/** Play something, or stop with null: on its match's page where that is open, docked if not. */
/** How far into a video a game starts, in words: "21 min", "1 h 05 min", never a clock time. */
export function intoVideo(seconds: number): string {
  const m = Math.max(0, Math.floor(seconds / 60));
  const h = Math.floor(m / 60);
  return h ? `${h} h ${String(m % 60).padStart(2, "0")} min` : `${m} min`;
}

export function watch(next: Watching | null) {
  playing = next;
  tell();
}

export function usePlaying(): Watching | null {
  return useSyncExternalStore(
    subscribe,
    () => playing,
    () => null,
  );
}

/** Ends what the dock cannot draw (Twitch on a phone held upright). */
export function StopUnplayable() {
  useEffect(() => watch(null), []);
  return null;
}
