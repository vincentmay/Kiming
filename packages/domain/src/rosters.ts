import type { DisciplineId } from "./model.ts";

/**
 * Roster history: who was in which team, and when, put together from every source that says
 * so. Nothing here fetches or stores anything.
 *
 * Two kinds of evidence, kept apart because they mean different things:
 *
 * - Played: the line-up of a team at an event (PandaScore) or in one match (Valve's ranking
 *   files). A player's run with a team is the stretch from the first time they played for it to
 *   the last. Those are days the player played, not days they signed or left.
 * - Dated: joins and leaves as a source dates them (Leaguepedia's `Tenures`). Those days are
 *   the days the player came and went, and they beat days worked out from playing.
 *
 * Each stretch keeps which sources said it (`sources`) and how each of its ends is known
 * (`fromBy`, `toBy`), so that a page can say "joined" only where a source dates the join.
 */

/**
 * Who says a player was in a team: the line-ups of the events they played (PandaScore), the
 * matches Valve's ranking counts, Leaguepedia's dated roster changes, or the team's roster now
 * as PandaScore lists it.
 */
export type RosterSource = "events" | "valve" | "leaguepedia" | "roster";

/** Whether a source's days are the days a player joined and left, not days they played. */
export function isDated(source: RosterSource | undefined): boolean {
  return source === "leaguepedia";
}

/** One event, or one match, a team played, and who played it for the team. */
export interface Played {
  /** Its first and last day; a match is one day. */
  from: string;
  to: string;
  /** The players, by id. */
  who: string[];
  /** Their roles, in the order of `who`; empty where not known. */
  roles?: string[];
  src: "events" | "valve";
  /** An event of tier C or D. */
  minor?: boolean;
}

/** A stretch in a team as a source dates it. */
export interface Dated {
  player: string;
  from?: string;
  to?: string;
  /** The source says the player is in the team now. */
  open?: boolean;
  role?: string;
  /** What the source says of the stretch: "Loan", "Inactive". */
  note?: string;
  /** Where the player went next, by the source's own name for the team. */
  next?: string;
  src: RosterSource;
}

/** A player on the team's roster now, and since when where a source has dated it. */
export interface Current {
  player: string;
  role?: string;
  since?: string;
  by?: RosterSource;
}

/** One stretch of one player in one team. */
export interface Tenure {
  /** `<team>|<player>|<n>`: the n-th stretch of the player in the team, from 0. */
  id: string;
  team: string;
  player: string;
  game: DisciplineId;
  role?: string;
  from?: string;
  /** Absent while the player is in the team. */
  to?: string;
  fromBy?: RosterSource;
  /** How the end is known; on a stretch still open, who says the player is still there. */
  toBy?: RosterSource;
  /** The last day the player is known to have played for the team, and who says so. */
  last?: string;
  lastBy?: RosterSource;
  sources: RosterSource[];
  note?: string;
  next?: string;
  /** Every event of the stretch was of tier C or D, and nothing else speaks of it. */
  minor?: boolean;
}

/** A join or a leave, worked out from the stretches. */
export interface Move {
  id: string;
  kind: "join" | "leave";
  date: string;
  team: string;
  player: string;
  game: DisciplineId;
  role?: string;
  /** How the day is known: a dated source, or the first or last day played. */
  by: RosterSource;
  /** Where the player came from on a join, or went to on a leave, by team id. */
  other?: string;
  /** The other team by a source's name, where Kiming does not have it. */
  otherName?: string;
  /** A spell away from, or back to, a team the player stayed signed to. */
  loan?: boolean;
  minor?: boolean;
}

const DAY = 86_400_000;
/** A dated stretch takes in the runs that begin or end this close to it. */
const SLACK = 45;
/** A run is broken by at least this many events or matches missed… */
const BREAK_MISSED = 2;
/** …over at least this many days. A stand-in for a week is not a departure. */
const BREAK_DAYS = 30;
/** Valve's or a source's day for the start of a run is taken when this close to the events'. */
const SAME_START = 120;
/** How far apart two stretches in other teams may be and still be where a player came from. */
const NEAR = 365;

const ms = (day: string) => Date.parse(`${day}T00:00:00Z`);
const shift = (day: string, days: number) =>
  new Date(ms(day) + days * DAY).toISOString().slice(0, 10);
const apart = (a: string, b: string) => Math.abs(ms(b) - ms(a)) / DAY;
const later = (a: string | undefined, b: string | undefined) =>
  a === undefined ? b : b === undefined ? a : a > b ? a : b;

interface Run {
  from: string;
  fromBy: RosterSource;
  to: string;
  toBy: RosterSource;
  role?: string;
  sources: Set<RosterSource>;
  minor: boolean;
}

/**
 * Each player's runs in one team, from what the team played: a run goes on while the player
 * plays, and ends where they missed at least two of the team's events or matches over a month
 * or more. Nothing later than `today` counts: an event under way has been played up to today.
 */
export function runsOf(played: Played[], today: string): Map<string, Run[]> {
  const sessions = played
    .filter((s) => s.from <= today)
    .map((s) => (s.to > today ? { ...s, to: today } : s))
    .sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
  const out = new Map<string, Run[]>();
  for (const player of new Set(sessions.flatMap((s) => s.who))) {
    const runs: Run[] = [];
    let missed = 0;
    // The first and last event and Valve day of the run in progress: Valve's days are the days
    // matches were played, finer than an event's first and last day.
    let open:
      | {
          events?: [Played, Played];
          valve?: [string, string];
          role?: string;
          minor: boolean;
          sources: Set<RosterSource>;
        }
      | undefined;
    const close = () => {
      if (!open) return;
      const { events, valve } = open;
      const first = events?.[0];
      const last = events?.[1];
      const startByValve = valve && (!first || valve[0] <= shift(first.to, 3));
      const endByValve = valve && (!last || valve[1] >= shift(last.from, -3));
      runs.push({
        from: startByValve ? valve[0] : first!.from,
        fromBy: startByValve ? "valve" : "events",
        to: endByValve ? valve[1] : last!.to,
        toBy: endByValve ? "valve" : "events",
        role: open.role,
        sources: open.sources,
        minor: open.minor,
      });
      open = undefined;
    };
    let lastDay = "";
    for (const s of sessions) {
      const at = s.who.indexOf(player);
      if (at < 0) {
        if (open) missed++;
        continue;
      }
      if (open && missed >= BREAK_MISSED && apart(lastDay, s.from) >= BREAK_DAYS) close();
      missed = 0;
      open ??= { minor: true, sources: new Set() };
      open.sources.add(s.src);
      if (s.src === "events") {
        open.events = open.events ? [open.events[0], s] : [s, s];
        if (!s.minor) open.minor = false;
      } else {
        open.valve = open.valve ? [open.valve[0], s.to] : [s.from, s.to];
        open.minor = false;
      }
      open.role = s.roles?.[at] || open.role;
      lastDay = later(lastDay, s.to)!;
    }
    close();
    out.set(player, runs);
  }
  return out;
}

/** A player's dated stretches in one team, with those that touch or overlap made one. */
function joined(spans: Dated[]): Dated[] {
  const sorted = [...spans].sort((a, b) => (a.from ?? "").localeCompare(b.from ?? ""));
  const out: Dated[] = [];
  for (const d of sorted) {
    const prev = out.at(-1);
    const touches =
      prev &&
      (prev.open || prev.to === undefined || (d.from !== undefined && d.from <= shift(prev.to, 3)));
    if (!prev || !touches) {
      out.push({ ...d });
      continue;
    }
    out[out.length - 1] = {
      ...prev,
      to: prev.open || d.open || !prev.to || !d.to ? undefined : later(prev.to, d.to),
      open: prev.open || d.open,
      role: d.role ?? prev.role,
      note: prev.note ?? d.note,
      next: d.next ?? prev.next,
    };
  }
  return out;
}

/**
 * One team's roster history: every player's stretches in it, from what the team played, what
 * sources date, and who is on its roster now.
 *
 * - Where a dated stretch and runs of play overlap (give or take six weeks), they are one
 *   stretch, with the dated days.
 * - A run that no dated stretch speaks of stands as it is, with the days played.
 * - A player on the roster now has their latest stretch left open, unless a source dates its end.
 */
export function mergeTenures(input: {
  team: string;
  game: DisciplineId;
  played: Played[];
  dated?: Dated[];
  current?: Current[];
  today: string;
}): Tenure[] {
  const { team, game, today } = input;
  const runs = runsOf(input.played, today);
  const dated = new Map<string, Dated[]>();
  // A stretch that ends before it begins is a slip of the source, and says nothing.
  for (const d of (input.dated ?? []).filter((x) => !(x.from && x.to && x.from > x.to)))
    dated.set(d.player, [...(dated.get(d.player) ?? []), d]);
  type Draft = Omit<Tenure, "id">;
  const out: Draft[] = [];
  const fromRun = (r: Run): Draft => ({
    team,
    player: "",
    game,
    role: r.role,
    from: r.from,
    to: r.to,
    fromBy: r.fromBy,
    toBy: r.toBy,
    last: r.to,
    lastBy: r.toBy,
    sources: [...r.sources],
    minor: r.minor || undefined,
  });

  for (const player of new Set([...runs.keys(), ...dated.keys()])) {
    const mine = runs.get(player) ?? [];
    const used = new Set<Run>();
    for (const d of joined(dated.get(player) ?? [])) {
      const lo = d.from ? shift(d.from, -SLACK) : "0000";
      const hi = d.to ? shift(d.to, SLACK) : "9999";
      const inside = mine.filter((r) => r.from <= hi && r.to >= lo);
      for (const r of inside) used.add(r);
      const first = inside[0];
      const last = inside.at(-1);
      const sources = new Set<RosterSource>([d.src, ...inside.flatMap((r) => [...r.sources])]);
      const end = d.to
        ? { to: d.to, toBy: d.src }
        : d.open
          ? { toBy: d.src }
          : last
            ? { to: last.to, toBy: last.toBy }
            : {};
      out.push({
        team,
        player,
        game,
        role: last?.role ?? d.role,
        from: d.from ?? first?.from,
        fromBy: d.from ? d.src : first?.fromBy,
        ...end,
        last: last?.to,
        lastBy: last?.toBy,
        sources: [...sources],
        note: d.note,
        next: d.next,
      });
    }
    for (const r of mine) if (!used.has(r)) out.push({ ...fromRun(r), player });
  }

  for (const c of input.current ?? []) {
    const theirs = out
      .filter((t) => t.player === c.player)
      .sort((a, b) => (a.from ?? "").localeCompare(b.from ?? ""));
    const latest = theirs.at(-1);
    if (!latest) {
      out.push({
        team,
        player: c.player,
        game,
        role: c.role || undefined,
        from: c.since,
        fromBy: c.since ? c.by : undefined,
        toBy: "roster",
        sources: c.by && c.since ? ["roster", c.by] : ["roster"],
      });
      continue;
    }
    // A leave a source dates beats a roster that may not have caught up with it.
    if (latest.to && isDated(latest.toBy)) continue;
    if (!latest.sources.includes("roster")) latest.sources.push("roster");
    latest.role = c.role || latest.role;
    latest.minor = undefined;
    if (!(latest.to === undefined && isDated(latest.toBy))) {
      latest.to = undefined;
      latest.toBy = "roster";
    }
    // A day a source gives for the start of the stretch, where it is about the same start.
    if (
      c.since &&
      c.by &&
      !isDated(latest.fromBy) &&
      (!latest.from || apart(c.since, latest.from) <= SAME_START)
    ) {
      latest.from = c.since;
      latest.fromBy = c.by;
      if (!latest.sources.includes(c.by)) latest.sources.push(c.by);
    }
  }

  const count = new Map<string, number>();
  return out
    .sort((a, b) => a.player.localeCompare(b.player) || (a.from ?? "").localeCompare(b.from ?? ""))
    .map((t) => {
      const n = count.get(t.player) ?? 0;
      count.set(t.player, n + 1);
      const tenure: Tenure = { id: `${team}|${t.player}|${n}`, ...t };
      for (const key of Object.keys(tenure) as (keyof Tenure)[])
        if (tenure[key] === undefined) delete tenure[key];
      return tenure;
    })
    .sort((a, b) => (a.from ?? "").localeCompare(b.from ?? "") || a.id.localeCompare(b.id));
}

/**
 * One player's stretches across teams, put right where they disagree: a stretch that only the
 * roster keeps open ends where the player has since played for another team of the same game,
 * on the last day they played for this one.
 */
export function settle(tenures: Tenure[]): Tenure[] {
  const sorted = [...tenures].sort((a, b) => (a.from ?? "").localeCompare(b.from ?? ""));
  return sorted.map((t) => {
    if (t.to || t.toBy !== "roster") return t;
    const since = t.last ?? t.from;
    if (!since) return t;
    const next = sorted.find(
      (u) => u.team !== t.team && u.game === t.game && u.from !== undefined && u.from > since,
    );
    if (!next) return t;
    return t.last
      ? { ...t, to: t.last, toBy: t.lastBy }
      : { ...t, to: next.from, toBy: next.fromBy };
  });
}

/** Whether a stretch in another team lies inside a dated stretch of this one: a loan. */
function holder(t: Tenure, all: Tenure[]): Tenure | undefined {
  if (!t.from || !t.to) return undefined;
  return all.find(
    (o) =>
      o.team !== t.team &&
      o.game === t.game &&
      isDated(o.fromBy) &&
      !!o.from &&
      o.from < t.from! &&
      (o.to ? o.to > t.to! : isDated(o.toBy)),
  );
}

/**
 * The joins and leaves of some stretches (`main`), the latest first, each with where the player
 * came from or went to as far as `around` (the players' other stretches) tells it.
 */
export function movesOf(main: Tenure[], around: Tenure[] = []): Move[] {
  const byId = new Map<string, Tenure>();
  for (const t of [...around, ...main]) byId.set(t.id, t);
  const byPlayer = new Map<string, Tenure[]>();
  for (const t of byId.values()) byPlayer.set(t.player, [...(byPlayer.get(t.player) ?? []), t]);
  const settled = new Map<string, Tenure>();
  for (const list of byPlayer.values()) for (const t of settle(list)) settled.set(t.id, t);

  const moves: Move[] = [];
  for (const id of new Set(main.map((t) => t.id))) {
    const t = settled.get(id)!;
    const others = (byPlayer.get(t.player) ?? [])
      .map((x) => settled.get(x.id)!)
      .filter((x) => x.team !== t.team && x.game === t.game);
    const loanFrom = holder(t, others);
    const base = {
      team: t.team,
      player: t.player,
      game: t.game,
      role: t.role,
      minor: t.minor,
    };
    if (t.from && t.fromBy) {
      const before = others
        .filter((o) => o.to && o.to <= shift(t.from!, SLACK) && apart(o.to, t.from!) <= NEAR)
        .sort((a, b) => b.to!.localeCompare(a.to!))[0];
      moves.push({
        id: `${t.id}|join`,
        kind: "join",
        date: t.from,
        by: t.fromBy,
        ...base,
        ...(loanFrom ? { other: loanFrom.team, loan: true } : before ? { other: before.team } : {}),
      });
    }
    if (t.to && t.toBy) {
      const after = others
        .filter((o) => o.from && o.from >= shift(t.to!, -SLACK) && apart(o.from, t.to!) <= NEAR)
        .sort((a, b) => a.from!.localeCompare(b.from!))[0];
      moves.push({
        id: `${t.id}|leave`,
        kind: "leave",
        date: t.to,
        by: t.toBy,
        ...base,
        ...(loanFrom
          ? { other: loanFrom.team, loan: true }
          : after
            ? { other: after.team }
            : t.next
              ? { otherName: t.next }
              : {}),
      });
    }
  }
  for (const m of moves)
    for (const key of Object.keys(m) as (keyof Move)[]) if (m[key] === undefined) delete m[key];
  return moves.sort(
    (a, b) =>
      b.date.localeCompare(a.date) || a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id),
  );
}

/** A player's career: their stretches put right, the latest first. */
export function careerOf(tenures: Tenure[]): Tenure[] {
  return settle(tenures).sort(
    (a, b) =>
      (b.from ?? "9999").localeCompare(a.from ?? "9999") ||
      (b.to ?? "9999").localeCompare(a.to ?? "9999"),
  );
}

/** Whether two lists of stretches say the same thing, field by field. */
export function sameTenure(a: Tenure, b: Tenure): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof Tenure>;
  for (const key of keys) {
    const x = a[key];
    const y = b[key];
    if (Array.isArray(x) || Array.isArray(y)) {
      if (JSON.stringify(x) !== JSON.stringify(y)) return false;
    } else if (x !== y) return false;
  }
  return true;
}
