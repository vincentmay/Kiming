import { ordinal } from "../words.ts";
import { roundsOf } from "./tree.ts";
import type { EventRead, Fate, Pool, Step } from "./types.ts";
import { byTime, sidesOf, wonBy } from "./units.ts";

export interface Stakes {
  /** Where the match sits in its stage: "Round 3 of Stage 2, at 1–1". */
  where?: string;
  /** What the winner gets: "Through to Stage 3", "To the final". */
  win?: string;
  /** What becomes of the loser: "Out", "Plays on at 1–2". */
  lose?: string;
}

/** The pool a match is played in, and the step. */
export function poolOf(event: EventRead, matchId: string): { step: Step; pool: Pool } | undefined {
  for (const step of event.steps)
    for (const pool of step.pools)
      if (pool.matches.some((m) => m.id === matchId)) return { step, pool };
  return undefined;
}

/** What a match decides for its winner and its loser, where the stage says so. */
export function stakesOf(event: EventRead, matchId: string): Stakes {
  const found = poolOf(event, matchId);
  if (!found) return {};
  const { step, pool } = found;
  const next = event.steps[event.steps.indexOf(step) + 1];
  const on = next ? `Through to ${next.name}` : "Through";
  if (pool.records) {
    const { wins, losses, columns } = pool.records;
    const column = columns.find((c) => c.buckets.some((b) => b.matchIds.includes(matchId)));
    const bucket = column?.buckets.find((b) => b.matchIds.includes(matchId));
    // With results kept back nobody's record so far is known, nor what a win made of it.
    if (!column || !bucket || pool.matches.some((m) => m.veiled)) return {};
    return {
      where: `Round ${column.round} of ${step.name}, at ${bucket.wins}–${bucket.losses}`,
      win: bucket.wins + 1 >= wins ? on : `Moves to ${bucket.wins + 1}–${bucket.losses}`,
      lose: bucket.losses + 1 >= losses ? "Out" : `Plays on at ${bucket.wins}–${bucket.losses + 1}`,
    };
  }
  for (const tree of pool.trees) {
    const rounds = roundsOf(tree);
    const roundOf = (id?: string) => rounds.find((r) => id && r.matchIds.includes(id));
    if (tree.third === matchId)
      return next ? {} : { where: "For third place", win: "Third place", lose: "Fourth place" };
    const here = roundOf(matchId);
    if (!here) continue;
    const link = tree.links[matchId];
    const lowerIds = new Set(tree.lower.flatMap((r) => r.matchIds));
    const midIds = new Set(tree.mid?.flatMap((r) => r.matchIds));
    const to = roundOf(link?.winner);
    const last = tree.upper.at(-1);
    const final = !link?.winner && !!last?.matchIds.includes(matchId) && last.matchIds.length === 1;
    const down = !!link?.winner && lowerIds.has(link.winner) && !lowerIds.has(matchId);
    const win = to
      ? `To the ${to.name.toLowerCase().replace(/s$/, "")}${down ? " of the lower bracket" : ""}`
      : final && !next
        ? "Wins the event"
        : !link?.winner
          ? on
          : undefined;
    const lose = link?.loser
      ? link.loser === tree.third
        ? "Plays for third place"
        : `Drops to the ${midIds.has(link.loser) ? "middle" : "lower"} bracket`
      : final && !next
        ? "Second place"
        : tree.lower.length && !lowerIds.has(matchId)
          ? undefined
          : "Out";
    return { win, lose };
  }
  return {};
}

export interface Leg {
  step: Step;
  pool: Pool;
  fate: Fate;
  /** How it went, in a few characters: "3–1", "2nd", "Semifinals". */
  said: string;
}

/** A competitor's way through an event, step by step. */
export function routeOf(event: EventRead, competitorId: string): Leg[] {
  const legs: Leg[] = [];
  for (const step of event.steps) {
    for (const pool of step.pools) {
      if (!pool.field.includes(competitorId)) continue;
      const fate = pool.fates[competitorId] ?? { state: "in" };
      let said = "";
      const line = pool.records?.lines.find((l) => l.competitorId === competitorId);
      const row = pool.table?.rows.find((r) => r.competitorId === competitorId);
      if (line) said = `${line.wins}–${line.losses}`;
      else if (row) said = row.played ? ordinal(row.rank) : "";
      else if (pool.shape === "tree") {
        const mine = pool.matches.filter((m) => sidesOf(m).includes(competitorId)).sort(byTime);
        const lastOne = mine.at(-1);
        const round = pool.trees
          .flatMap(roundsOf)
          .find((r) => lastOne && r.matchIds.includes(lastOne.id));
        // A lower bracket's round is often only called "Round": said with which bracket it is of.
        const lower =
          !!round &&
          pool.trees.some((t) => t.lower.includes(round)) &&
          !/lower|loser/i.test(round.name);
        // Through by winning the last match there is here: that, and not the round it was.
        const won =
          !!lastOne &&
          fate.state === "through" &&
          lastOne.status === "finished" &&
          !pool.trees.some((t) => t.links[lastOne.id]?.winner) &&
          lastOne.sides[wonBy(lastOne) ?? -1]?.competitorId === competitorId;
        // Where several come through, each of their last matches is only the way out of it.
        const ends = pool.trees.reduce(
          (n, t) =>
            n +
            roundsOf(t)
              .flatMap((r) => r.matchIds)
              .filter((id) => id !== t.third && !t.links[id]?.winner).length,
          0,
        );
        said = won
          ? ends > 1
            ? "Through"
            : "Won"
          : (fate.place ?? (lower ? `Lower ${round.name.toLowerCase()}` : (round?.name ?? "")));
      }
      legs.push({ step, pool, fate, said });
    }
  }
  return legs;
}
