import { type Atlas, lastDayOf, tournamentStatus } from "../derive.ts";
import type { Pool } from "../format/types.ts";
import { readEvent } from "../format/read.ts";
import type { Tournament } from "../model.ts";
import {
  type FilledSlot,
  type Fixture,
  type Status,
  type TableLine,
  cutOf,
  fillBoard,
  finalStatuses,
  leadsOf,
  ordinalOf,
  tableStatuses,
} from "./engine.ts";
import type { Board, Lead, Season, SeasonMark, StepRule } from "./types.ts";
import { DAY, HOUR, noonOf } from "../days.ts";

/**
 * A season as it stands: each step with Kiming's own events for it, who finished where, the
 * table of the step being played and where each team stands in it.
 */

/** A step as it stands. */
export interface StepRead {
  rule: StepRule;
  /** `season/step`: where Kiming's events for it are marked. */
  ref: string;
  events: Tournament[];
  start: string;
  end: string;
  state: "later" | "now" | "done";
  /** The places decided so far, by team: the first and last place of the band each is in. */
  places: Map<string, { from: number; to: number }>;
  /** The step's table, where it is played as one and Kiming has its matches. */
  table?: {
    lines: TableLine[];
    fixtures: Fixture[];
    /** The table's own order, ties shared. */
    ranks: Map<string, number>;
    statuses: Map<string, Status>;
    /** The pool it was read from, to draw. */
    pool: Pool;
  };
  /** Its bracket or Swiss as Kiming reads it, where it is not played as a table. */
  pool?: Pool;
  /** Who won it, where that is decided. */
  winner?: string;
}

export interface SeasonRead {
  season: Season;
  steps: StepRead[];
  /** The step being played now, or the next one; the last once the season is over. */
  at: number;
}

/** `season/step` for a step of a season, the international step it stands for where it does. */
export function refOf(season: Pick<Season, "id">, step: Pick<StepRule, "key" | "ref">): string {
  return step.ref ?? `${season.id}/${step.key}`;
}

/**
 * The parts of an event that are one step: its stages by id, or `null` for the whole event. An
 * event not marked as the step has none.
 */
export function partsOf(
  t: Pick<Tournament, "season">,
  ref: string,
): Set<string> | null | undefined {
  const mark = t.season;
  if (!mark) return undefined;
  const at = ref.lastIndexOf("/");
  if (mark.id !== ref.slice(0, at)) return undefined;
  const step = ref.slice(at + 1);
  if (!mark.stages?.length) return mark.step === step ? null : undefined;
  const ids = mark.stages.filter((s) => s.step === step).map((s) => s.stage);
  return ids.length ? new Set(ids) : undefined;
}

/** Whether a Kiming event, or a part of it, is marked as one step. */
export function marks(t: Pick<Tournament, "season">, ref: string): boolean {
  return partsOf(t, ref) !== undefined;
}

const day = (text: string) => noonOf(text);
/** How far a source's days for a step may stray from the rules' before it is another step. */
const SLACK = 3 * DAY;

/** Whether an event is of a season's league: the LCK's second division has a season of its own. */
const ofLeague = (season: Season, t: Pick<Tournament, "name" | "series">) =>
  !season.league || season.league.test(t.name) || season.league.test(t.series ?? "");

/** The step whose words a name carries and whose days the given days fall in the most. */
function bestStep(
  t: Pick<Tournament, "id" | "discipline" | "name" | "series">,
  text: string,
  from: string,
  to: string,
  seasons: readonly Season[],
): { mark: SeasonMark; overlap: number } | undefined {
  const [start, end] = [day(from), day(to)];
  let best: { mark: SeasonMark; overlap: number } | undefined;
  for (const season of seasons) {
    if (season.game !== "multi" && season.game !== t.discipline) continue;
    if (!ofLeague(season, t)) continue;
    for (const step of season.steps) {
      // A league's view of an international event is not where the event itself is marked.
      if (step.ref || (step.game ?? season.game) !== t.discipline) continue;
      // An event named by its id is that step, whatever its days.
      if (step.events?.includes(t.id))
        return { mark: { id: season.id, step: step.key }, overlap: Infinity };
      if (!step.names?.length || !step.names.some((pattern) => pattern.test(text))) continue;
      const overlap =
        Math.min(end, day(step.end) + SLACK) - Math.max(start, day(step.start) - SLACK);
      if (overlap < 0) continue;
      if (!best || overlap > best.overlap)
        best = { mark: { id: season.id, step: step.key }, overlap };
    }
  }
  return best;
}

/**
 * Where a Kiming event sits in these seasons: the step whose words its name carries and whose
 * days it falls within, give or take three days, since a source dates an event by its first and
 * last match and the rules by the days announced. A league's steps are told apart by the
 * league's name at the start of the event's. A source that keeps two steps as one event (a split
 * and its playoffs as the stages of one) has each stage marked with its own step.
 */
export function placeEvent(
  t: Pick<Tournament, "id" | "discipline" | "name" | "series" | "start" | "end" | "stages">,
  seasons: readonly Season[],
): SeasonMark | undefined {
  const name = `${t.series ?? ""} ${t.name}`.trim();
  const whole = bestStep(t, name, t.start, t.end, seasons)?.mark;
  const parts = t.stages.flatMap((stage) => {
    const found = bestStep(t, `${name} ${stage.name}`, stage.start, stage.end, seasons);
    return found ? [{ stage: stage.id, mark: found.mark }] : [];
  });
  const season = parts[0]?.mark.id;
  const steps = new Set(parts.map((p) => p.mark.step));
  if (season && steps.size > 1 && parts.every((p) => p.mark.id === season))
    return {
      id: season,
      step: parts[0]!.mark.step,
      stages: parts.map((p) => ({ stage: p.stage, step: p.mark.step })),
    };
  return whole ?? parts[0]?.mark;
}

/** Which stages of an event count on in which other's table, as its season's steps say. */
export function carriedInto(
  t: Pick<Tournament, "season">,
  season: Season | undefined,
): Map<string, string[]> {
  const marks = t.season?.stages ?? [];
  return new Map(
    marks.flatMap(({ stage, step }) => {
      const from = season?.steps.find((s) => s.key === step)?.carries;
      const ids = from ? marks.filter((m) => m.step === from).map((m) => m.stage) : [];
      return ids.length ? [[stage, ids] as const] : [];
    }),
  );
}

/** The first number in a place's words: "3rd–4th" is 3, and 4 the last. */
function band(place: string): { from: number; to: number } | undefined {
  const numbers = [...place.matchAll(/\d+/g)].map((m) => Number(m[0]));
  const [from, to] = [numbers[0], numbers[1] ?? numbers[0]];
  return from ? { from, to: to ?? from } : undefined;
}

/** What a source outside the events says of a step's places: Valve's standings, say. */
export interface KnownPlace {
  /** `season/step`. */
  step: string;
  place: number;
  /** The team's id where Kiming knows it, else its name as the source writes it. */
  team: string;
}

/** Whoever played in any of these steps. */
function playedIn(atlas: Atlas, refs: readonly string[]): Set<string> {
  const out = new Set<string>();
  for (const ref of refs)
    for (const t of atlas.world.tournaments) {
      const ids = partsOf(t, ref);
      if (ids === undefined) continue;
      for (const stage of t.stages)
        if (!ids || ids.has(stage.id))
          for (const round of stage.rounds)
            for (const id of round.matchIds)
              for (const side of atlas.match(id)?.sides ?? [])
                if (side.competitorId) out.add(side.competitorId);
    }
  return out;
}

/** A step read from its events. */
function readStep(
  atlas: Atlas,
  season: Season,
  rule: StepRule,
  now: number,
  known: readonly KnownPlace[],
): StepRead {
  const ref = refOf(season, rule);
  const events = atlas.world.tournaments
    // A mark set before the rules knew better does not bring in another league's event.
    // An event the rules name is the step's, whether the daily job has marked it yet or not.
    .filter(
      (t) => rule.events?.includes(t.id) || (marks(t, ref) && (!!rule.ref || ofLeague(season, t))),
    )
    .sort((x, y) => x.start.localeCompare(y.start));
  // The step's own part of each event: its stages, or all of it.
  const parts = events.map((t) => {
    const ids = partsOf(t, ref) ?? null;
    const stages = ids ? t.stages.filter((s) => ids.has(s.id)) : t.stages;
    const read = readEvent(atlas, t.id, now, carriedInto(t, season));
    const pools =
      read?.steps
        .flatMap((s) => s.pools)
        .filter((p) => p.tournament.id === t.id && (!ids || ids.has(p.stage.id))) ?? [];
    // An event's final places are those of its last part.
    const last = !ids || !t.stages.length || ids.has(t.stages.at(-1)!.id);
    return { t, stages, pools, last };
  });
  const days = parts.flatMap((p) =>
    p.stages.length ? p.stages.map((s) => [s.start, s.end]) : [[p.t.start, p.t.end]],
  );
  const start = days.length ? days.map((d) => d[0]!.slice(0, 10)).sort()[0]! : rule.start;
  const end = days.length
    ? days
        .map((d) => d[1]!.slice(0, 10))
        .sort()
        .at(-1)!
    : rule.end;
  const pools = parts.flatMap((p) => p.pools);
  const whole = parts.filter((p) => !partsOf(p.t, ref));
  const statuses = whole.map((p) => tournamentStatus(atlas, p.t, now));
  const byDays: StepRead["state"] =
    now < day(start) - 12 * HOUR ? "later" : now > day(end) + 12 * HOUR ? "done" : "now";
  const state: StepRead["state"] = pools.length
    ? pools.every((p) => p.state === "done") && statuses.every((s) => s === "completed")
      ? "done"
      : pools.every((p) => p.state === "later")
        ? "later"
        : "now"
    : statuses.length
      ? statuses.every((s) => s === "completed")
        ? "done"
        : statuses.every((s) => s === "upcoming")
          ? "later"
          : "now"
      : byDays;

  // Over, whole events end on the day of their last match, as their own pages say.
  const ended =
    state === "done" && parts.length && whole.length === parts.length
      ? parts
          .map((p) => lastDayOf(atlas, p.t))
          .sort()
          .at(-1)!
      : end;

  const places = new Map<string, { from: number; to: number }>();
  for (const k of known) if (k.step === ref) places.set(k.team, { from: k.place, to: k.place });
  for (const { t, last } of parts) {
    if (!last) continue;
    for (const p of t.placements ?? []) {
      const b = band(p.place) ?? { from: p.rank, to: p.rank };
      for (const id of p.competitorIds) places.set(id, b);
    }
  }
  let table: StepRead["table"];
  // The step's table: the regular season of a split, where it is played as one.
  const found = rule.format === "table" ? pools.find((p) => p.table) : undefined;
  if (found?.table) {
    const rows = found.table.rows;
    const lines = rows.map((r) => ({ id: r.competitorId, wins: r.wins, losses: r.losses }));
    const seen = new Set<string>();
    const fixtures: Fixture[] = [];
    for (const row of rows)
      for (const result of row.results) {
        if (result.result !== "next" && result.result !== "live") continue;
        if (seen.has(result.matchId) || !result.opponent) continue;
        seen.add(result.matchId);
        fixtures.push({ a: row.competitorId, b: result.opponent, match: result.matchId });
      }
    const cut = cutOf(rule);
    // Played to its end the table is no longer "as it stands": who went on is settled.
    const settled = !fixtures.length && now > day(end) + 12 * HOUR;
    table = {
      lines,
      fixtures,
      ranks: new Map(rows.map((r) => [r.competitorId, r.rank])),
      statuses: settled
        ? finalStatuses(
            rows.map((r) => ({ id: r.competitorId, rank: r.rank })),
            cut,
            playedIn(
              atlas,
              rule.leads.flatMap((l) =>
                l.step && l.from <= cut
                  ? [l.step.includes("/") ? l.step : `${season.id}/${l.step}`]
                  : [],
              ),
            ),
          )
        : tableStatuses(lines, fixtures, cut),
      pool: found,
    };
    // A table played to its end has its places, where nothing else gave them.
    if (found.state === "done" && !fixtures.length)
      for (const r of rows)
        if (!places.has(r.competitorId)) places.set(r.competitorId, { from: r.rank, to: r.rank });
  }
  // Otherwise its last part: a bracket says the places it has decided.
  const pool = found ? undefined : pools.at(-1);
  for (const [id, fate] of Object.entries(pool?.fates ?? {})) {
    const b = fate.state === "won" ? { from: 1, to: 1 } : fate.place ? band(fate.place) : undefined;
    if (b && !places.has(id)) places.set(id, b);
  }
  const winner = [...places].find(([, b]) => b.from === 1 && b.to === 1)?.[0];
  return {
    rule,
    ref,
    events,
    start,
    end: ended < end ? ended : end,
    state,
    places,
    table,
    pool,
    winner,
  };
}

/**
 * A season read from the events Kiming has marked as its steps, and from what other sources
 * say of places that are not played (`known`).
 */
export function readSeason(
  atlas: Atlas,
  season: Season,
  now: number,
  known: readonly KnownPlace[] = [],
): SeasonRead {
  const steps = season.steps.map((rule) => readStep(atlas, season, rule, now, known));
  const shown = steps.filter((s) => !s.rule.hidden);
  const playing = shown.findIndex((s) => s.state === "now");
  const next = shown.findIndex((s) => s.state === "later");
  const pick = shown[playing >= 0 ? playing : next >= 0 ? next : shown.length - 1];
  return { season, steps, at: pick ? steps.indexOf(pick) : 0 };
}

/** The team in one place, where one team holds it alone. */
export function placeIn(step: StepRead, place: number): string | undefined {
  const found = [...step.places].filter(([, b]) => b.from <= place && b.to >= place);
  return found.length === 1 && found[0]![1].from === found[0]![1].to ? found[0]![0] : undefined;
}

/** What a team's place in a step earned it: the place, and every lead it holds for sure. */
export function earned(step: StepRead, team: string): { place: string; leads: Lead[] } | undefined {
  const b = step.places.get(team);
  if (!b) return undefined;
  // A band split between leads earned only what every place of it earns.
  const all = leadsOf(step.rule, b.from).filter((lead) => lead.to >= b.to);
  return {
    place: b.from === b.to ? ordinalOf(b.from) : `${ordinalOf(b.from)}–${ordinalOf(b.to)}`,
    leads: all,
  };
}

/** A board filled from the steps read, and from the teams the event itself lists. */
export function readBoard(
  board: Board,
  reads: readonly SeasonRead[],
  listed: ReadonlyMap<string, readonly string[]>,
  /** The name of a step of a season that was not read. */
  name: (ref: string) => string,
): FilledSlot[] {
  const byRef = new Map<string, StepRead>();
  for (const read of reads)
    for (const step of read.steps) byRef.set(`${read.season.id}/${step.rule.key}`, step);
  return fillBoard(
    board,
    (ref, place) => {
      const step = byRef.get(ref);
      return step ? placeIn(step, place) : undefined;
    },
    listed,
    (ref) => byRef.get(ref)?.rule.name ?? name(ref),
  );
}
