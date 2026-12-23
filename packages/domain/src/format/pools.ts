import { DAY } from "../days.ts";
import type { Match, Stage } from "../model.ts";
import { commonName, count, TEAM_WORD } from "./names.ts";
import { looksSwiss, recordsOf, swissRounds } from "./records.ts";
import { groupsOf, officialRows, tableOf } from "./table.ts";
import { roundsOf, treeFromLinks, treesFromPairings } from "./tree.ts";
import type { Pool, RecordsRead, TableRead, TreeRead } from "./types.ts";
import { byTime, paired, sidesOf, type Unit } from "./units.ts";

/** How long after its last day a stage still counts as being played, for games late to end. */
const LATE = 2 * DAY;

const HALF_DAY = DAY / 2;

function stateOf(matches: Match[], stage: Stage, now: number): Pool["state"] {
  // Days after its last day a stage is over, whatever its source last said of a game: one still
  // "being played" or "to come" then is one whose end the source never told.
  // After its last day, a game still "to come" is one that was never played.
  const end = Date.parse(`${stage.end}T23:59:59Z`);
  // Unless its source moved a game past the stage's last day: the stage then goes on with it.
  const moved = matches.some((m) => Date.parse(m.scheduledAt) > end);
  if (matches.length && !moved && now > end + LATE) return "done";
  if (matches.some((m) => m.status === "live")) return "now";
  // Half a day after it, a game late to begin would have begun.
  if (
    matches.length &&
    now > end + HALF_DAY &&
    !matches.some((m) => Date.parse(m.scheduledAt) > now)
  )
    return "done";
  // Rounds that are listed with nothing in them yet are still to be played.
  const more =
    stage.rounds.some((r) => !r.matchIds.length) && now <= Date.parse(`${stage.end}T23:59:59Z`);
  if (matches.length && matches.every((m) => m.status === "finished")) return more ? "now" : "done";
  if (matches.some((m) => m.status === "finished")) return "now";
  if (!matches.length && now > Date.parse(`${stage.end}T23:59:59Z`)) return "done";
  return now >= Date.parse(`${stage.start}T00:00:00Z`) && matches.length ? "now" : "later";
}

export function basePool(unit: Unit, now: number): Pool {
  return {
    key: `${unit.tournament.id}/${unit.stage.id}`,
    tournament: unit.tournament,
    stage: unit.stage,
    name: unit.name,
    shape: "list",
    matches: unit.matches,
    field: unit.field,
    size: unit.field.length,
    trees: [],
    state: stateOf(unit.matches, unit.stage, now),
    fates: {},
    kind: "Rounds",
    how: unit.stage.rounds.length > 1 ? `${unit.stage.rounds.length} rounds` : "",
    partial: unit.matches.length < unit.listed * 0.95,
  };
}

export function asTree(pool: Pool, trees: TreeRead[], team: boolean): Pool {
  const double = trees.some((t) => t.lower.length);
  const first = trees.reduce((n, t) => n + (t.upper[0]?.matchIds.length ?? 0), 0);
  const size = pool.field.length || first * 2;
  const who = team ? "teams" : "players";
  // A group of four played as a bracket, five matches: two go on, two go out. With a grand
  // final it is a bracket like any other.
  const small =
    double && size <= 4 && trees.every((t) => roundsOf(t).flatMap((r) => r.matchIds).length <= 5);
  return {
    ...pool,
    shape: "tree",
    trees,
    size,
    kind: trees.length > 1 ? "Brackets" : small ? "Group" : "Bracket",
    how:
      trees.length > 1
        ? `${trees.length} brackets of ${count(Math.round(size / trees.length))}`
        : double
          ? trees[0]?.mid
            ? "triple elimination, out after three defeats"
            : "double elimination"
          : trees[0]?.upper.length === 1 && first > 1
            ? `${first} matches, the winners go on`
            : size
              ? `${size} ${who}, single elimination`
              : "single elimination",
  };
}

/** The days from the first of some matches to the last. */
function spanOf(matches: Match[]): number {
  const at = matches.map((m) => Date.parse(m.scheduledAt));
  return at.length ? (Math.max(...at) - Math.min(...at)) / DAY : 0;
}

function asTable(
  pool: Pool,
  kind: TableRead["kind"],
  times: number,
  team: boolean,
  field = pool.field,
): Pool {
  const matches = pool.matches.filter((m) => sidesOf(m).every((id) => field.includes(id)));
  const counted = tableOf(matches, field, team);
  // Where the organiser publishes a table, its points and places are the ones that stand: it
  // decides what a game is worth and how level players are told apart.
  const official = !team
    ? officialRows(counted, pool.tournament.standings, pool.state === "done")
    : undefined;
  const rows = official ?? counted;
  const rounds = Math.max(
    ...rows.map((r) => r.results.length),
    // A play-off the source keeps ready for a tie is no round until it is needed.
    kind === "round-robin"
      ? (field.length - 1) * times
      : pool.stage.rounds.filter((r) => r.matchIds.length || !/play.?off|tie.?break/i.test(r.name))
          .length,
  );
  const who = team ? "teams" : "players";
  return {
    ...pool,
    shape: "table",
    matches,
    field,
    size: field.length,
    table: { kind, times, by: team ? "wins" : "points", rows, rounds, official: !!official },
    kind:
      kind === "round-robin"
        ? "Round robin"
        : kind === "swiss"
          ? "Swiss"
          : // A Swiss is told by its results where the source does not say it is one: with them
            // kept back a few days of rounds are no more than that.
            matches.some((m) => m.veiled) && spanOf(matches) < 14
            ? "Rounds"
            : "League",
    how:
      kind === "round-robin"
        ? `${field.length} ${who}, everyone plays everyone${times === 2 ? " twice" : times > 2 ? ` ${count(times)} times` : ""}`
        : kind === "swiss"
          ? `${field.length} ${who}, ${pool.stage.rounds.length} rounds`
          : `${field.length} ${who}`,
  };
}

/**
 * Groups whose results count on from an earlier stage, as one table: the LCK's Rounds 3–4 are
 * played in two groups, but every team keeps its record of Rounds 1–2 and all ten are placed in
 * one order. The records are of both stages; the results shown are the groups' own.
 */
export function carriedOn(pools: Pool[], units: Unit[], from: Unit[], team: boolean): Pool {
  const first = pools[0]!;
  const field = [...new Set(pools.flatMap((p) => p.field))];
  const own = pools.flatMap((p) => p.matches).sort(byTime);
  const earlier = from.flatMap((u) => u.matches);
  const results = new Map(tableOf(own, field, team).map((r) => [r.competitorId, r.results]));
  const rows = tableOf([...earlier, ...own], field, team).map((r) => ({
    ...r,
    results: results.get(r.competitorId) ?? [],
  }));
  // Groups of one long round each are one long round.
  const all = pools.flatMap((p) => p.stage.rounds);
  const rounds =
    all.length === pools.length ? [{ ...all[0]!, matchIds: own.map((m) => m.id) }] : all;
  const groups = pools.length > 1 ? `, in ${count(pools.length)} groups` : "";
  const name = commonName(units.map((u) => u.name)) || first.name;
  // "Round 3-4 Rise Group" beside "Round 3-4 Legend Group": what is left of each is its group.
  const called = (p: Pool) =>
    p.stage.name
      .slice(p.stage.name.startsWith(name) ? name.length : 0)
      .replace(/\bgroup\b/i, "")
      .trim();
  return {
    ...first,
    key: pools.map((p) => p.key).join(","),
    name,
    stage: { ...first.stage, rounds },
    matches: own,
    field,
    size: field.length,
    table: {
      kind: "league",
      times: 1,
      by: team ? "wins" : "points",
      rows,
      rounds: Math.max(...rows.map((r) => r.results.length)),
      ...(pools.length > 1 && pools.every(called)
        ? {
            groups: Object.fromEntries(pools.flatMap((p) => p.field.map((id) => [id, called(p)]))),
          }
        : {}),
    },
    kind: "League",
    how: `${field.length} ${team ? "teams" : "players"}${groups}, with the results of ${from[0]!.name}`,
  };
}

/**
 * One stage read into the shape it is played in; several pools where it is really groups.
 * `last`: the stage is the last step of its competition, alone in it.
 */
export function readUnit(
  unit: Unit,
  team: boolean,
  now: number,
  like?: Pool,
  last = false,
): Pool[] {
  const pool = basePool(unit, now);
  const { stage, matches } = unit;
  const who = team ? "teams" : "players";
  if (stage.format === "cup" || matches.some((m) => m.sides.length > 2)) {
    const through = stage.rules?.advancePerMatch ?? 1;
    const race = stage.rules?.race;
    const field = Math.max(0, ...matches.map((m) => m.sides.length));
    // The competition's last step, one match: whoever wins it wins the event, and nobody goes
    // on. Not the last stage of one part of several: the part after it decides.
    const final = matches.length === 1 && last;
    return [
      {
        ...pool,
        shape: "heats",
        kind: race === "time-attack" ? "Time attack" : race === "knockout" ? "Knockout" : "Heats",
        how:
          race === "time-attack"
            ? `the ${count(through)} fastest go through`
            : race === "knockout"
              ? `${count(field)} ${who}, the slowest out after each round`
              : final
                ? `${count(field)} ${who}, the winner takes the event`
                : through === 1
                  ? "the winner of each match goes through"
                  : `the top ${count(through)} of each match go through`,
      },
    ];
  }
  const swiss = (records: RecordsRead): Pool => ({
    ...pool,
    shape: "records",
    records,
    size: records.lines.length,
    kind: "Swiss",
    how: `${records.lines.length} ${who}, ${count(records.wins)} wins go through, ${count(records.losses)} losses go out`,
  });
  if (stage.format === "swiss") {
    const records = recordsOf({
      ...unit,
      field: unit.field.length ? unit.field : unit.tournament.participantIds,
    });
    if (records) return [swiss(records)];
  }
  const linked = matches.some((m) => m.next);
  if (linked || stage.format === "single-elim" || stage.format === "double-elim") {
    return [asTree(pool, [treeFromLinks(stage, matches)], team)];
  }
  if (!matches.some(paired)) {
    // Nothing drawn yet: a stage named like the one before it, with as many matches, is
    // played the same way.
    if (like?.records && unit.listed === like.matches.length) {
      const records = recordsOf(unit, like.records);
      if (records) return [{ ...swiss(records), size: like.size }];
    }
    return [pool];
  }
  if (matches.length === 1 && paired(matches[0]!)) {
    const games = Math.max(matches[0]!.bestOf, matches[0]!.games.length);
    return [
      {
        ...pool,
        shape: "duel",
        kind: "Match",
        how: games > 1 ? `a match of ${games} ${team ? "games" : "games"}` : "one game",
      },
    ];
  }
  // A chess event played by teams is known here only by its boards: who sat at them is not
  // who was competing, so nothing is counted from them.
  // Its teams' table, most of its boards' teams, or its name say so; never one that says
  // "individual" (club tags on the boards of a national championship make no team match).
  const named = `${stage.explainer} ${unit.tournament.name}`;
  const boards =
    !team &&
    !/\bindividual\b/i.test(named) &&
    (!!unit.tournament.teams?.length ||
      matches.filter((m) => m.teams?.length).length * 2 > matches.length ||
      TEAM_WORD.test(named));
  if (boards) pool.opaque = true;
  // Matches of several games each, with nothing to link them: a knockout, if they read as one.
  const series = stage.id === "matches" || (team && stage.format === "rounds");
  const everyoneOnce =
    matches.every(paired) && new Set(matches.flatMap(sidesOf)).size === matches.length * 2;
  if (!pool.partial && !boards && (stage.id === "matches" || everyoneOnce)) {
    const trees = series ? treesFromPairings(matches, unit.name) : undefined;
    if (trees) return [asTree(pool, trees, team)];
  }
  if (pool.partial) return [pool];
  const groups = groupsOf(matches, unit.field);
  if (groups && (team || stage.format === "round-robin" || groups.length > 1)) {
    return groups.map((g, i) => ({
      ...asTable(pool, "round-robin", g.times, team, g.field),
      key: groups.length > 1 ? `${pool.key}#${i}` : pool.key,
      name: groups.length > 1 ? "" : pool.name,
    }));
  }
  if (team) {
    if (looksSwiss(unit)) {
      const records = recordsOf(unit, like?.records);
      if (records) return [swiss(records)];
    }
    const rounds = swissRounds(unit);
    if (rounds)
      return [
        {
          ...asTable(pool, "swiss", 1, team),
          how: `${unit.field.length} ${who}, ${rounds} rounds`,
        },
      ];
    return [asTable(pool, "league", 1, team)];
  }
  // Players, a game a round. A round robin has a round fewer than players (or twice that);
  // with more players than that it is a Swiss, whatever its description says.
  const n = unit.field.length;
  const rounds = stage.rounds.length;
  if (boards) return [pool];
  const every = [n - 1, n, 2 * (n - 1), 2 * n].includes(rounds);
  // Every round up to the latest one played has to be on hand, or the points are not the points.
  const played = stage.rounds.map((r) => r.matchIds.length > 0);
  const whole = played.lastIndexOf(true) === played.filter(Boolean).length - 1;
  // With rounds missing the points are not the points, unless the organiser's table gives them.
  if (!whole && !unit.tournament.standings?.length) return [pool];
  if (stage.format === "round-robin" && every)
    return [asTable(pool, "round-robin", rounds >= 2 * (n - 1) ? 2 : 1, team)];
  if (matches.every((m) => m.bestOf === 1) && rounds > 1) return [asTable(pool, "swiss", 1, team)];
  return [pool];
}
