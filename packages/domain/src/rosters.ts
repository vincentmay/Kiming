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
 *
 * A start is never guessed. `from` is the day a source dates the join, and nothing else; the
 * first day the player is seen playing for the team is `first`, and where that is also the
 * first day Kiming has any line-up of the team at all (`firstEdge`), the player may well have
 * been there long before, and nothing is said of when they came.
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

/**
 * A player on the team's roster now, and since when where a source says so: a dated join
 * (Leaguepedia), or the first match of an unbroken run in Valve's files, which is a day played.
 */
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
  /** The day the player joined, only where a source dates it (`fromBy`); never a day played. */
  from?: string;
  /** Absent while the player is in the team. */
  to?: string;
  fromBy?: RosterSource;
  /** The first day the player is known to have played for the team in this stretch, and who says so. */
  first?: string;
  firstBy?: RosterSource;
  /**
   * `first` is also the first day Kiming has any line-up of the team: the player may have been
   * in it long before, so the start of the stretch is not known.
   */
  firstEdge?: boolean;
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

/** The earliest day a stretch speaks of: its join where dated, else its first day played. */
export function startOf(t: Pick<Tenure, "from" | "first">): string | undefined {
  return t.from ?? t.first;
}

/** Whether the start of a stretch is known at all: dated, or a first day played that is not the edge of the record. */
export function startKnown(t: Pick<Tenure, "from" | "first" | "firstEdge">): boolean {
  return !!t.from || (!!t.first && !t.firstEdge);
}

interface Run {
  first: string;
  firstBy: RosterSource;
  /** The run begins with the first line-up Kiming has of the team. */
  edge: boolean;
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
  // The first day Kiming has any line-up of the team: a run that begins there may have begun
  // long before.
  const edgeDay = sessions[0]?.from;
  for (const player of new Set(sessions.flatMap((s) => s.who))) {
    const runs: Run[] = [];
    let missed = 0;
    // The first and last event and Valve day of the run in progress: Valve's days are the days
    // matches were played, finer than an event's first and last day.
    let open:
      | {
          events?: [Played, Played];
          valve?: [string, string];
          opened: string;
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
        first: startByValve ? valve[0] : first!.from,
        firstBy: startByValve ? "valve" : "events",
        edge: open.opened === edgeDay,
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
      open ??= { minor: true, sources: new Set(), opened: s.from };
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
 * - A run that no dated stretch speaks of stands as it is, with the days played: its start is
 *   `first`, never `from`.
 * - A player on the roster now has their latest stretch left open, unless a source dates its end.
 *   A dated join of theirs (`since` by Leaguepedia) is a dated stretch, however long before
 *   Kiming's record it lies: Faker in T1 since 2019, not since the first match Kiming has.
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
  // A dated join of someone on the roster now is a dated stretch still open: it takes in every
  // run of play since, however long before Kiming's own record it began. Where the source's
  // own stretches already have the player in the team now, those are the fresher word.
  const openDated = new Set(
    (input.dated ?? []).filter((d) => d.open || (d.from && !d.to)).map((d) => d.player),
  );
  const fromRoster: Dated[] = (input.current ?? []).flatMap((c) =>
    c.since && isDated(c.by) && !openDated.has(c.player)
      ? [{ player: c.player, from: c.since, open: true, role: c.role || undefined, src: c.by! }]
      : [],
  );
  const dated = new Map<string, Dated[]>();
  // A stretch that ends before it begins is a slip of the source, and says nothing.
  for (const d of [...(input.dated ?? []), ...fromRoster].filter(
    (x) => !(x.from && x.to && x.from > x.to),
  ))
    dated.set(d.player, [...(dated.get(d.player) ?? []), d]);
  type Draft = Omit<Tenure, "id">;
  const out: Draft[] = [];
  const fromRun = (r: Run): Draft => ({
    team,
    player: "",
    game,
    role: r.role,
    first: r.first,
    firstBy: r.firstBy,
    firstEdge: r.edge || undefined,
    to: r.to,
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
      const inside = mine.filter((r) => r.first <= hi && r.to >= lo);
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
        ...(d.from && { from: d.from, fromBy: d.src }),
        ...(first && {
          first: first.first,
          firstBy: first.firstBy,
          // Dated, the stretch's start is known whatever Kiming's record says.
          firstEdge: (!d.from && first.edge) || undefined,
        }),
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
      .sort((a, b) => (startOf(a) ?? "").localeCompare(startOf(b) ?? ""));
    const latest = theirs.at(-1);
    const dayPlayed = c.since && c.by && !isDated(c.by) ? { day: c.since, by: c.by } : undefined;
    if (!latest) {
      out.push({
        team,
        player: c.player,
        game,
        role: c.role || undefined,
        ...(dayPlayed && { first: dayPlayed.day, firstBy: dayPlayed.by }),
        toBy: "roster",
        sources: dayPlayed ? ["roster", dayPlayed.by] : ["roster"],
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
    // Valve's first match of the unbroken run that reaches today, where it is about the same
    // start: it is finer than the events' first day, and it is not the edge of the record.
    if (
      dayPlayed &&
      !latest.from &&
      (!latest.first || apart(dayPlayed.day, latest.first) <= SAME_START)
    ) {
      latest.first = dayPlayed.day;
      latest.firstBy = dayPlayed.by;
      latest.firstEdge = undefined;
      if (!latest.sources.includes(dayPlayed.by)) latest.sources.push(dayPlayed.by);
    }
  }

  const count = new Map<string, number>();
  return out
    .sort(
      (a, b) =>
        a.player.localeCompare(b.player) || (startOf(a) ?? "").localeCompare(startOf(b) ?? ""),
    )
    .map((t) => {
      const n = count.get(t.player) ?? 0;
      count.set(t.player, n + 1);
      const tenure: Tenure = { id: `${team}|${t.player}|${n}`, ...t };
      for (const key of Object.keys(tenure) as (keyof Tenure)[])
        if (tenure[key] === undefined) delete tenure[key];
      return tenure;
    })
    .sort((a, b) => (startOf(a) ?? "").localeCompare(startOf(b) ?? "") || a.id.localeCompare(b.id));
}

/**
 * One player's stretches across teams, put right where they disagree: a stretch that only the
 * roster keeps open ends where the player has since played for another team of the same game,
 * on the last day they played for this one.
 */
export function settle(tenures: Tenure[]): Tenure[] {
  const sorted = [...tenures].sort((a, b) => (startOf(a) ?? "").localeCompare(startOf(b) ?? ""));
  return sorted.map((t) => {
    if (t.to || t.toBy !== "roster") return t;
    const since = t.last ?? startOf(t);
    if (!since) return t;
    const next = sorted.find((u) => {
      const start = startOf(u);
      return u.team !== t.team && u.game === t.game && start !== undefined && start > since;
    });
    if (!next) return t;
    return t.last
      ? { ...t, to: t.last, toBy: t.lastBy }
      : { ...t, to: startOf(next), toBy: next.fromBy ?? next.firstBy };
  });
}

/** Whether a stretch in another team lies inside a dated stretch of this one: a loan. */
function holder(t: Tenure, all: Tenure[]): Tenure | undefined {
  const start = startOf(t);
  if (!start || !t.to) return undefined;
  return all.find(
    (o) =>
      o.team !== t.team &&
      o.game === t.game &&
      isDated(o.fromBy) &&
      !!o.from &&
      o.from < start &&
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
    // A join is the day a source dates, or the first day played; never the first day of
    // Kiming's own record, which says nothing of when the player came.
    const join =
      t.from && t.fromBy
        ? { date: t.from, by: t.fromBy }
        : t.first && t.firstBy && !t.firstEdge
          ? { date: t.first, by: t.firstBy }
          : undefined;
    if (join) {
      const before = others
        .filter((o) => o.to && o.to <= shift(join.date, SLACK) && apart(o.to, join.date) <= NEAR)
        .sort((a, b) => b.to!.localeCompare(a.to!))[0];
      moves.push({
        id: `${t.id}|join`,
        kind: "join",
        date: join.date,
        by: join.by,
        ...base,
        ...(loanFrom ? { other: loanFrom.team, loan: true } : before ? { other: before.team } : {}),
      });
    }
    if (t.to && t.toBy) {
      const after = others
        .filter((o) => {
          const start = startOf(o);
          return !!start && start >= shift(t.to!, -SLACK) && apart(start, t.to!) <= NEAR;
        })
        .sort((a, b) => startOf(a)!.localeCompare(startOf(b)!))[0];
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
      (startOf(b) ?? "9999").localeCompare(startOf(a) ?? "9999") ||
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
