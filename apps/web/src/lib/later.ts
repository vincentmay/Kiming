import { Atlas, type Mark, veil } from "@bearing/domain";
import { useSyncExternalStore } from "react";

/**
 * Watch later: the results the viewer keeps from themselves until they have seen the match.
 * Signed out the marks stay on this device, the way follows do; signed in they are the
 * account's (`convex/watchLater.ts`). The world every screen reads has them applied once, here,
 * through `@bearing/domain`'s `veil`: no screen looks at the marks itself.
 */

// ---- On this device ----

const KEY = "bearing.later.v1";
/** The signed-in account's marks as last read, for the moment before the account answers. */
const ACCOUNT = "bearing.later.account.v1";
const listeners = new Set<() => void>();
const NONE: Mark[] = [];
let device: Mark[] | null = null;
let account: Mark[] | null | undefined;

function read(key: string): Mark[] | null {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    return Array.isArray(parsed) ? (parsed as Mark[]) : null;
  } catch {
    return null;
  }
}

function write(key: string, list: Mark[] | null) {
  try {
    if (list) localStorage.setItem(key, JSON.stringify(list));
    else localStorage.removeItem(key);
  } catch {
    // Not remembered; still holds for this visit.
  }
}

function notify() {
  for (const l of listeners) l();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** What this device has kept, or null when nothing was ever kept here. */
export function storedMarks(): Mark[] | null {
  return read(KEY);
}

export function useDeviceMarks(): Mark[] {
  device ??= read(KEY) ?? NONE;
  return useSyncExternalStore(
    subscribe,
    () => device!,
    () => device!,
  );
}

function setDevice(next: Mark[]) {
  device = next;
  write(KEY, next);
  notify();
}

/** Keep something on this device, in place of how it was kept before. */
export function setDeviceMark(mark: Mark) {
  const list = device ?? read(KEY) ?? NONE;
  setDevice([...list.filter((m) => !same(m, mark)), mark]);
}

export function removeDeviceMark(kind: Mark["kind"], id: string) {
  const list = device ?? read(KEY) ?? NONE;
  setDevice(list.filter((m) => !same(m, { kind, id })));
}

export function same(a: Pick<Mark, "kind" | "id">, b: Pick<Mark, "kind" | "id">): boolean {
  return a.kind === b.kind && a.id === b.id;
}

/** The account's marks as this device last saw them, while the account is being asked. */
export function accountCopy(): Mark[] | null {
  if (account === undefined) account = read(ACCOUNT);
  return account;
}

export function keepAccountCopy(list: Mark[] | null) {
  if (list === account) return;
  account = list;
  write(ACCOUNT, list);
}

// ---- The world as the viewer sees it ----

interface Seen {
  marks: Mark[];
  atlas: Atlas;
  /** Every match kept back, and the marked matches that keep it back. */
  causes: Map<string, string[]>;
  /** Whoever played a result that is kept back. */
  withheld: Set<string>;
}

/** By the whole world: what the viewer sees of it with the marks it was last seen with. */
const seen = new WeakMap<Atlas, Seen>();
/** By what the viewer sees: the whole world it came from, and the rest. */
const whole = new WeakMap<Atlas, { raw: Atlas; seen: Seen }>();

const NO_CAUSES = new Map<string, string[]>();
const NO_ONE = new Set<string>();

/** The world with the viewer's marks applied; the same atlas for the same world and marks. */
export function veilAtlas(raw: Atlas, marks: Mark[]): Atlas {
  const known = seen.get(raw);
  if (known && known.marks === marks) return known.atlas;
  const { world, causes } = veil(raw.world, marks);
  const atlas = world === raw.world ? raw : new Atlas(world);
  const withheld = new Set<string>();
  for (const id of causes.keys()) {
    const m = raw.match(id);
    if (m?.status !== "finished") continue;
    for (const s of m.sides) if (s.competitorId) withheld.add(s.competitorId);
  }
  const entry: Seen = { marks, atlas, causes, withheld };
  seen.set(raw, entry);
  if (atlas !== raw) whole.set(atlas, { raw, seen: entry });
  return atlas;
}

/** The whole world behind what the viewer sees: for reading more into it, never for showing. */
export function rawOf(atlas: Atlas): Atlas {
  return whole.get(atlas)?.raw ?? atlas;
}

/** The matches kept back from the viewer, each with the marked matches that keep it back. */
export function causesOf(atlas: Atlas): Map<string, string[]> {
  return whole.get(atlas)?.seen.causes ?? NO_CAUSES;
}

/**
 * The teams and players with a result kept back. Their ratings are not shown meanwhile: a
 * rating moves with every result, and would tell it.
 */
export function withheldOf(atlas: Atlas): Set<string> {
  return whole.get(atlas)?.seen.withheld ?? NO_ONE;
}

// ---- Shown again ----

/** When each match was last shown again, so that its result arrives rather than appears. */
const shown = new Map<string, number>();

/** Results about to be shown again: each draws itself in, once. */
export function reveal(ids: Iterable<string>) {
  const at = Date.now();
  for (const id of ids) shown.set(id, at);
}

/** Whether a match's result has just been shown again, and should arrive. */
export function revealing(id: string): boolean {
  const at = shown.get(id);
  return at !== undefined && Date.now() - at < 1500;
}
