import { Atlas, type Covers, type Mark, type Tournament, veil } from "@bearing/domain";
import { useSyncExternalStore } from "react";
import { type HideScores, usePrefs } from "./prefs";

/**
 * Hidden scores: the results the viewer keeps from themselves until they reveal them, one match
 * at a time. Which results are hidden is one choice in the settings (`prefs.ts`): none, those of
 * what they follow, or all; and beside it, whether the teams a hidden result sent on are hidden
 * too. A match revealed is a mark, `watched`, kept the way follows are: on
 * this device signed out, in the account signed in (`convex/watchLater.ts`). A match marked
 * without `watched` (as "Watch later" used to mark one) stays hidden until it is revealed.
 *
 * Marks on a whole team, player or event, which "Watch later" also set, are no longer applied:
 * nothing on the screens could clear them any more. They are left where they are, unread.
 *
 * The world every screen reads has all this applied once, here, through `@bearing/domain`'s
 * `veil`: no screen looks at the marks or the choice itself.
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

/** Forgets everything kept on this device: once an account is deleted, its copies go too. */
export function forgetDeviceMarks() {
  device = NONE;
  write(KEY, null);
  notify();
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
  scores: HideScores;
  teams: boolean;
  named: string[];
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
const NO_ONE = new Set<string>();

/** The viewer's games (My games): what they chose there is theirs as much as a team is. */
const ownGames = (raw: Atlas) =>
  new Set(raw.world.follows.flatMap((f) => (f.kind === "discipline" ? [f.id] : [])));

/** Which of the world's matches the viewer's choice hides, or none. */
function coversOf(raw: Atlas, scores: HideScores): Covers | undefined {
  if (scores === "all") return () => true;
  if (scores !== "followed") return undefined;
  const games = ownGames(raw);
  return (m) => raw.isFollowed(m) || games.has(raw.tournament(m.tournamentId)?.discipline ?? "");
}

/** Which events without a match at hand the choice hides the places of. */
function coversEventOf(raw: Atlas, scores: HideScores): ((t: Tournament) => boolean) | undefined {
  if (scores === "all") return () => true;
  const games = ownGames(raw);
  if (scores === "followed")
    return (t) =>
      games.has(t.discipline) ||
      raw.world.follows.some((f) => f.kind === "tournament" && f.id === t.id) ||
      !!t.placements?.some((p) => p.competitorIds.some((id) => raw.followsCompetitor(id)));
  return undefined;
}

/**
 * The world with the viewer's marks and choice applied; the same atlas for the same world, marks
 * and choice. Only marks on single matches count (see above).
 */
export function veilAtlas(
  raw: Atlas,
  marks: Mark[],
  scores: HideScores,
  teams: boolean,
  named: string[],
): Atlas {
  const known = seen.get(raw);
  if (
    known &&
    known.marks === marks &&
    known.scores === scores &&
    known.teams === teams &&
    known.named === named
  )
    return known.atlas;
  const { world, causes } = veil(
    raw.world,
    marks.filter((m) => m.kind === "match"),
    coversOf(raw, scores),
    teams,
    coversEventOf(raw, scores),
    new Set(named),
  );
  const atlas = world === raw.world ? raw : new Atlas(world);
  const withheld = new Set<string>();
  for (const id of causes.keys()) {
    const m = raw.match(id);
    if (m?.status !== "finished") continue;
    for (const s of m.sides) if (s.competitorId) withheld.add(s.competitorId);
  }
  const entry: Seen = { marks, scores, teams, named, atlas, causes, withheld };
  seen.set(raw, entry);
  if (atlas !== raw) whole.set(atlas, { raw, seen: entry });
  return atlas;
}

/** The whole world behind what the viewer sees: for reading more into it, never for showing. */
export function rawOf(atlas: Atlas): Atlas {
  return whole.get(atlas)?.raw ?? atlas;
}

/**
 * The teams and players with a result kept back. Their ratings are not shown meanwhile: a
 * rating moves with every result, and would tell it.
 */
export function withheldOf(atlas: Atlas): Set<string> {
  return whole.get(atlas)?.seen.withheld ?? NO_ONE;
}

/**
 * Whether the viewer's choice hides the results of someone's matches from before the weeks at
 * hand: those come from the store's history and the archive, which carry no veil of their own.
 */
export function useHidesPast(atlas: Atlas): (id: string | null | undefined) => boolean {
  const { scores } = usePrefs();
  return (id) => scores === "all" || (scores === "followed" && !!id && atlas.followsCompetitor(id));
}

/** Whether nothing may be said that adds up the results of any of these. */
export function useKeepsBack(atlas: Atlas): (ids: string[]) => boolean {
  const hides = useHidesPast(atlas);
  const withheld = withheldOf(atlas);
  return (ids) => hides(null) || ids.some((id) => withheld.has(id) || hides(id));
}

// ---- Shown again ----

/** When each match was last shown again, so that its result arrives rather than appears. */
const shown = new Map<string, number>();

/** Results about to be revealed: each draws itself in, once. */
export function reveal(ids: Iterable<string>) {
  const at = Date.now();
  for (const id of ids) shown.set(id, at);
}

/** Whether a match's result has just been shown again, and should arrive. */
export function revealing(id: string): boolean {
  const at = shown.get(id);
  return at !== undefined && Date.now() - at < 1500;
}
