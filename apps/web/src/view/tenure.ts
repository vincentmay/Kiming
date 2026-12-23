import { isDated, type Move, type Tenure } from "@bearing/domain";
import { DAY, MONTH, noon } from "./dates";

const SHORT = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** "12 Mar" in the current year, "Mar 2024" before it. */
export function dayOf(day: string, now: number): string {
  return day.startsWith(String(new Date(now).getUTCFullYear()))
    ? SHORT.format(noon(day))
    : MONTH.format(noon(day));
}

/**
 * How the day of a move is known, in a word or two. Only a source that dates joins and leaves
 * makes a join or a leave; a day worked out from Kiming's own matches is the first or last match
 * the player played for the team, and says no more than that.
 */
export function verb(m: Move): string {
  if (isDated(m.by)) return m.kind === "join" ? "Joined" : "Left";
  return m.kind === "join" ? "First match" : "Last match";
}

const days = (a: string, b: string) =>
  (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY;

/** How close to the start of the records a first match is still only where the records begin. */
const EDGE_SLACK = 45;

/**
 * Where a stretch begins on the page: the day a source dates the join, or else the first day
 * the player is seen playing. Rows written before `first` was kept have the day played in `from`.
 */
export function startDay(t: Tenure): string | undefined {
  return t.from ?? t.first;
}

/** Whether a stretch's start is a join a source dates, not a day played. */
export function joinDated(t: Tenure): boolean {
  return !!t.from && isDated(t.fromBy);
}

/**
 * The first day a team's own records of play reach back to: the earliest stretch whose start is
 * a day played rather than a day a source dates. Kiming keeps matches for a window of time, and
 * a player who was in the team before it shows up there on its first day.
 */
export function recordStart(tenures: Tenure[]): string | undefined {
  let edge: string | undefined;
  for (const t of tenures) {
    const day = startDay(t);
    if (day && !joinDated(t) && (!edge || day < edge)) edge = day;
  }
  return edge;
}

/**
 * Whether a stretch's start is not known: no source dates it, and nothing shows the player
 * arriving. The roster history marks a first day that is only where Kiming's records begin
 * (`firstEdge`); for rows written before it, a first match no later than where the team's
 * records begin (`edge`), with no team the player came from, is taken the same way. Such a
 * stretch began some time before its first day on record.
 */
export function startUnknown(t: Tenure, came: boolean, edge?: string): boolean {
  if (joinDated(t)) return false;
  const day = startDay(t);
  if (!day || t.firstEdge) return true;
  if (came || t.first) return false;
  return !edge || days(edge, day) <= EDGE_SLACK;
}

/**
 * The stretches of a team whose start is not known, by id, from the team's moves (a join that
 * says where the player came from shows them arriving).
 */
export function unknownStarts(tenures: Tenure[], moves: Move[]): Set<string> {
  const edge = recordStart(tenures);
  const came = new Set(
    moves.filter((m) => m.kind === "join" && (m.other || m.otherName)).map((m) => m.id),
  );
  return new Set(
    tenures.filter((t) => startUnknown(t, came.has(`${t.id}|join`), edge)).map((t) => t.id),
  );
}

/** A break in play shorter than this, in days, does not end a player's time in a team. */
const SAME_SPELL = 120;

/**
 * Where a player's time in the team really began: the first of the stretches before the open one
 * that follow on each other with only a short break (a stand-in for an event, a pause in play).
 */
export function spellStart(tenures: Tenure[], open: Tenure | undefined): Tenure | undefined {
  if (!open) return undefined;
  const before = tenures
    .filter((t) => t.player === open.player && t.team === open.team && t !== open && t.to)
    .sort((a, b) => (b.to ?? "").localeCompare(a.to ?? ""));
  let first = open;
  for (const t of before) {
    const day = startDay(first);
    if (joinDated(first) || !day || days(t.to!, day) > SAME_SPELL) break;
    if ((startDay(t) ?? "") < day) first = t;
  }
  return first;
}

/**
 * The stretches with those of one player that follow on each other after a short break made one:
 * a week's stand-in does not cut a player's years in the team in two.
 */
export function spells(tenures: Tenure[]): Tenure[] {
  const out: Tenure[] = [];
  const last = new Map<string, number>();
  const ordered = [...tenures].sort((a, b) => (startDay(a) ?? "").localeCompare(startDay(b) ?? ""));
  for (const t of ordered) {
    const key = `${t.player}|${t.team}`;
    const i = last.get(key);
    const before = i === undefined ? undefined : out[i]!;
    const day = startDay(t);
    if (before?.to && day && !joinDated(t) && days(before.to, day) <= SAME_SPELL) {
      out[i!] = { ...before, to: t.to, toBy: t.toBy, role: t.role ?? before.role };
      continue;
    }
    last.set(key, out.push(t) - 1);
  }
  return out;
}

/**
 * A player the source lists twice, with an id for each role, once: of two stretches under one
 * name at the same time, the one whose role somebody else held longer meanwhile is left out.
 */
export function once(tenures: Tenure[], nameOf: (player: string) => string): Tenure[] {
  const key = (t: Tenure) => nameOf(t.player).toLowerCase();
  const from = (t: Tenure) => Date.parse(startDay(t) ?? "2000-01-01");
  const to = (t: Tenure) => Date.parse(t.to ?? "2100-01-01");
  const shared = (x: Tenure, y: Tenure) =>
    Math.max(0, Math.min(to(x), to(y)) - Math.max(from(x), from(y)));
  // How long somebody else held the role at the same time.
  const taken = (t: Tenure) =>
    tenures
      .filter((o) => !!t.role && o.role === t.role && key(o) !== key(t))
      .reduce((sum, o) => sum + shared(o, t), 0);
  return tenures.filter(
    (t) =>
      !tenures.some(
        (o) =>
          o.player !== t.player &&
          key(o) === key(t) &&
          shared(o, t) > 0 &&
          (taken(o) === taken(t) ? o.player < t.player : taken(o) < taken(t)),
      ),
  );
}

/** Leaguepedia's squads are dated from late in 2019 on: who joined before may have been there longer. */
export const orEarlier = (day: string) => (day < "2020" ? " or earlier" : "");

/**
 * A stretch's days, in words, for its title: "joined Mar 2022, left Dec 2024". A start that is
 * only where the records begin is said as no more than that: "since at least May 2026".
 */
export function spanWords(t: Tenure, open = false): string {
  const day = startDay(t);
  const from = !day
    ? ""
    : open
      ? `since at least ${MONTH.format(noon(day))}`
      : `${joinDated(t) ? "joined" : "first match"} ${MONTH.format(noon(day))}${t.fromBy === "leaguepedia" ? orEarlier(day) : ""}`;
  const to = t.to
    ? `${isDated(t.toBy) ? "left" : "last match"} ${MONTH.format(noon(t.to))}`
    : "still in the team";
  return [t.role, from, to].filter(Boolean).join(", ");
}
