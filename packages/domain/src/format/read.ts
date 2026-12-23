import type { Atlas } from "../derive.ts";
import { filled, whereIn, within } from "./fates.ts";
import { commonName, partName } from "./names.ts";
import { asTree, basePool, carriedOn, readUnit } from "./pools.ts";
import { sends } from "./records.ts";
import { treesFromPairings } from "./tree.ts";
import type { EventRead, Pool, Step, TreeRead } from "./types.ts";
import {
  byTime,
  chain,
  overlap,
  shared,
  sidesOf,
  type Unit,
  unitOf,
  withoutCopies,
} from "./units.ts";

/** A step as it is read: its stages, and the pools they play in. */
interface Reading {
  units: Unit[];
  pools: Pool[];
}

/**
 * An event read whole: its competitions, the steps of the one asked for, and what became of
 * everyone in each. `now` in milliseconds.
 */
export function readEvent(
  atlas: Atlas,
  tournamentId: string,
  now: number,
  /** The stages whose results count on in another's table, by that other's id (`carriedInto`). */
  carried?: ReadonlyMap<string, readonly string[]>,
): EventRead | undefined {
  const asked = atlas.tournament(tournamentId);
  if (!asked) return undefined;
  const team = atlas.discipline(asked.discipline).competitor === "team";
  // In chess the series is the event itself, which its source keeps in parts. In a team game it
  // is the league: "VCT EMEA Kickoff 2027" is no part of one event with last year's Champions.
  const family =
    asked.series && !team
      ? atlas.world.tournaments.filter(
          (t) => t.series === asked.series && t.discipline === asked.discipline,
        )
      : [asked];
  const units = withoutCopies(
    family.flatMap((t) => t.stages.map((s) => unitOf(atlas, t, s, family.length === 1))),
  );
  const sections = chain(units);
  const holds = (steps: Unit[][], id: string) =>
    steps.some((step) => step.some((u) => u.tournament.id === id));
  // A part left out as a copy of its sisters is shown as the step its sisters are in.
  const mine =
    sections.find((steps) => holds(steps, asked.id)) ??
    sections.find((steps) =>
      steps.some((step) => step.some((u) => overlap(u, { stage: asked.stages[0]! } as Unit))),
    ) ??
    sections[0];
  if (!mine) return undefined;

  let readSteps: Reading[] = [];
  for (const [i, step] of mine.entries()) {
    const like = readSteps.at(-1)?.pools[0];
    const last = i === mine.length - 1 && step.length === 1;
    readSteps.push({ units: step, pools: step.flatMap((u) => readUnit(u, team, now, like, last)) });
  }
  readSteps = joined(readSteps, team, now);
  for (const step of readSteps) {
    const from = new Set(step.units.flatMap((u) => carried?.get(u.stage.id) ?? []));
    const before = mine.flat().filter((u) => from.has(u.stage.id) && u.matches.length);
    if (before.length && step.pools.every((p) => p.table))
      step.pools = [carriedOn(step.pools, step.units, before, team)];
  }

  namePlaces(readSteps);
  const steps = readSteps.map(stepOf);
  settle(steps, asked.discipline === "chess");

  const at = Math.max(
    0,
    steps.findIndex((s) =>
      s.pools.some((p) => p.key.includes(asked.id) || p.tournament.id === asked.id),
    ),
  );
  return {
    sections: sections.map((s) => {
      const all = s.flat();
      const first = all[0]!;
      const tours = new Set(all.map((u) => u.tournament.id));
      return {
        key: first.tournament.id,
        name: nameOf(all, units.length, family.length),
        tournamentId: (tours.has(asked.id) ? asked : first.tournament).id,
        start: all.map((u) => u.tournament.start).sort()[0]!,
        end: all
          .map((u) => u.tournament.end)
          .sort()
          .at(-1)!,
        current: s === mine,
      };
    }),
    name: nameOf(mine.flat(), units.length, family.length),
    steps,
    at,
  };
}

/**
 * Two steps of one round each, the second played by the first's field, are one knockout that its
 * source keeps in two parts: read as one.
 */
function joined(readSteps: Reading[], team: boolean, now: number): Reading[] {
  const merged: Reading[] = [];
  for (const step of readSteps) {
    const before = merged.at(-1);
    const [a, b] = [before?.pools[0], step.pools[0]];
    const one = (p?: Pool) => !!p && p.shape === "tree" && p.stage.id === "matches";
    const open = (p: Pool) =>
      p.trees.length > 0 &&
      p.trees.every((t) => (t.upper.at(-1)?.matchIds.length ?? 0) > 1 || t.upper.length === 1);
    if (
      before &&
      a &&
      b &&
      before.pools.length === 1 &&
      step.pools.length === 1 &&
      one(a) &&
      one(b) &&
      open(a) &&
      b.field.length > 0 &&
      shared(b.field, new Set(a.field)) === b.field.length
    ) {
      const both: Unit = {
        ...before.units[0]!,
        name: "Knockout",
        matches: [...a.matches, ...b.matches].sort(byTime),
        listed: a.matches.length + b.matches.length,
        field: a.field,
      };
      const trees = treesFromPairings(both.matches, both.name);
      if (trees) {
        const pool = asTree({ ...basePool(both, now), key: `${a.key}+${b.key}` }, trees, team);
        merged[merged.length - 1] = { units: [...before.units, ...step.units], pools: [pool] };
        continue;
      }
    }
    merged.push(step);
  }
  return merged;
}

/** Brackets that play for places, named for where their players stood in the groups before. */
function namePlaces(readSteps: Reading[]): void {
  readSteps.forEach((step, i) => {
    const before = readSteps[i - 1];
    const pool = step.pools[0];
    if (!before || step.pools.length !== 1 || !pool || pool.trees.length < 2) return;
    const tables = before.pools.filter((p) => p.table);
    if (tables.length < 2) return;
    const rankOf = new Map<string, number>();
    for (const p of tables) for (const r of p.table!.rows) rankOf.set(r.competitorId, r.rank);
    const members = (tree: TreeRead) => {
      const ids = new Set([...tree.upper.flatMap((r) => r.matchIds), tree.third ?? ""]);
      return [...new Set(pool.matches.filter((m) => ids.has(m.id)).flatMap(sidesOf))];
    };
    const mean = (tree: TreeRead) => {
      const ranks = members(tree).map((id) => rankOf.get(id) ?? 99);
      return ranks.reduce((a, b) => a + b, 0) / Math.max(1, ranks.length);
    };
    pool.trees.sort((x, y) => mean(x) - mean(y));
    let place = 1;
    for (const tree of pool.trees) {
      const n = members(tree).length;
      tree.title = n > 1 ? `Places ${place} to ${place + n - 1}` : "";
      place += n;
    }
  });
}

/** A step as it is said: its name, when it is played, and how far it is. */
function stepOf({ units: us, pools }: Reading, i: number): Step {
  const names = [...new Set(us.map((u) => u.name))];
  // "Group A" and "Group B" together are "Groups"; "Group Stage: A" and its sisters "Group Stage".
  const name =
    us.length === 1 || pools.length === 1
      ? pools[0]?.name || names[0] || ""
      : names.every((n) => /^(group|pool)\s+\w+$/i.test(n))
        ? "Groups"
        : (names[0]?.replace(/[\s:|–-]+\w+$/, "") ?? "Groups");
  const state: Step["state"] = pools.some((p) => p.state === "now")
    ? "now"
    : pools.every((p) => p.state === "done")
      ? "done"
      : pools.some((p) => p.state === "done")
        ? "now"
        : "later";
  return {
    key: `${i}:${pools.map((p) => p.key).join(",")}`,
    name,
    pools,
    start: us.map((u) => u.stage.start).sort()[0]!,
    end: us
      .map((u) => u.stage.end)
      .sort()
      .at(-1)!,
    state,
    size: pools.reduce((n, p) => n + p.size, 0),
  };
}

/** What became of everyone: said by the pool itself, and by who is in a step after. */
function settle(steps: Step[], chess: boolean): void {
  steps.forEach((step, i) => {
    const later = steps.slice(i + 1);
    const next = later[0];
    const last = !next;
    const where = (id: string) => later.find((s) => s.pools.some((p) => p.field.includes(id)));
    // Whoever is in no later step is out, once every later step has its field.
    const settled = later.length > 0 && later.every((s) => filled(s.pools));
    const here = step.pools.filter((p) => !p.opaque).flatMap((p) => p.field);
    const through = here.filter((id) => where(id)).length;
    // Chess broadcasts put a playoff beside an open (for a title, for a place): where the first of
    // a finished table is in no step after, the table was the decision, and nobody is out by it.
    if (chess && settled && step.state === "done" && through > 0)
      step.whole = step.pools.some((p) => {
        const top = p.table?.rows.filter((r) => r.rank === p.table!.rows[0]!.rank) ?? [];
        return top.length > 0 && !top.some((r) => where(r.competitorId));
      });
    // The whole field in the step after is no selection: a stage played for seeding.
    const sifts = through < here.length && !step.whole;
    // Into steps of their own (the first six into one, the rest into another): the step is what
    // is said, not the round of it.
    const apart = new Set(here.map((id) => where(id)?.key).filter(Boolean)).size > 1;
    for (const pool of step.pools) {
      const own = within(pool, last);
      if (pool.opaque) {
        pool.fates = {};
        continue;
      }
      for (const id of pool.field) {
        const fate = own[id] ?? { state: "in" };
        const to = where(id);
        if (step.whole) own[id] = { state: "in" };
        else if (to) own[id] = { state: "through", to: apart ? to.name : whereIn(to, id) };
        else if (next && settled && pool.state === "done" && sifts)
          own[id] = { ...fate, state: "out" };
        else if (next && fate.state === "through") own[id] = { state: "through", to: next.name };
        else own[id] = fate;
      }
      pool.fates = own;
    }
    if (!next || !here.length || step.whole) return;
    const nextIds = new Set(next.pools.flatMap((p) => p.field));
    if (filled(next.pools) && step.state === "done" && sifts) {
      // Into the very next step; some may be seeded past it.
      const direct = here.filter((id) => nextIds.has(id)).length;
      if (direct) step.through = direct;
      if (nextIds.size > direct && direct > 0) step.joins = nextIds.size - direct;
    } else if (step.pools.every((p) => p.records)) {
      // Not known yet: a Swiss still says how many it sends on.
      step.through = step.pools.reduce(
        (n, p) => n + sends(p.size, p.records!.wins, p.records!.losses),
        0,
      );
    }
  });
}

/** What a competition is called: the event, or the part of it that it is. */
function nameOf(all: Unit[], parts: number, family: number): string {
  const first = all[0]!;
  const tours = new Set(all.map((u) => u.tournament.id));
  if (family === 1) return first.tournament.name;
  if (tours.size === 1) return partName(first.tournament);
  if (all.length === parts) return first.tournament.series ?? first.tournament.name;
  return commonName(all.map((u) => u.name)) || (first.tournament.series ?? first.tournament.name);
}
