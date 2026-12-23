import type { Follow } from "@bearing/domain";
import { useSyncExternalStore } from "react";
import { signal } from "~/data/signal";
import { keep, keptJson } from "./device";

/**
 * What the viewer follows on this device, for anyone who is not signed in. It starts from the
 * defaults it is given and remembers changes in this browser only.
 */
const KEY = "bearing.follows.v1";
const changed = signal();
let current: Follow[] | null = null;
/** The defaults the device starts from, as last given. */
let given: Follow[] = [];

/** What this device has stored, or null when the viewer has never changed anything here. */
export function storedFollows(): Follow[] | null {
  const list = keptJson(KEY);
  return Array.isArray(list) ? (list as Follow[]) : null;
}

export function useFollows(defaults: Follow[]): Follow[] {
  given = defaults;
  current ??= storedFollows() ?? defaults;
  return useSyncExternalStore(
    changed.subscribe,
    () => current!,
    () => current!,
  );
}

function set(next: Follow[]) {
  current = next;
  keep(KEY, JSON.stringify(next));
  changed.tell();
}

export function isFollowing(list: Follow[], f: Follow): boolean {
  return list.some((x) => x.kind === f.kind && x.id === f.id);
}

export function toggleFollow(f: Follow) {
  const list = current ?? [];
  set(
    isFollowing(list, f) ? list.filter((x) => !(x.kind === f.kind && x.id === f.id)) : [...list, f],
  );
}

/**
 * Forgets what this device follows, as if it had never followed anything: once an account is
 * deleted, whatever was carried into it from here goes too.
 */
export function forgetDeviceFollows() {
  keep(KEY, null);
  current = given;
  changed.tell();
}
