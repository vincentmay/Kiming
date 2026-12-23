import type { Follow } from "@bearing/domain";
import { useSyncExternalStore } from "react";
import { signal } from "~/data/signal";
import { keep, keptJson } from "./device";

/** What the viewer looked at last, newest first. Kept in this browser only. */
const KEY = "bearing.recents.v1";
const LIMIT = 6;
const changed = signal();
let current: Follow[] | null = null;

function load(): Follow[] {
  const list = keptJson(KEY);
  return Array.isArray(list) ? (list as Follow[]) : [];
}

export function useRecents(): Follow[] {
  current ??= load();
  return useSyncExternalStore(
    changed.subscribe,
    () => current!,
    () => current!,
  );
}

/** Note that a page was opened. */
export function visit(f: Follow) {
  const list = current ?? load();
  if (list[0]?.kind === f.kind && list[0]?.id === f.id) return;
  current = [f, ...list.filter((x) => !(x.kind === f.kind && x.id === f.id))].slice(0, LIMIT);
  keep(KEY, JSON.stringify(current));
  changed.tell();
}
