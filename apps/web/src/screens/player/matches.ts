import { type Match, ordinal, type Player } from "@bearing/domain";
import type { Board } from "~/view/board";
import { nearest, scoreLine } from "~/view/live";
import { fieldPlace } from "~/view/match";
import { points } from "~/view/past-events";
import { plainName } from "~/view/side";
import type { Place } from "./place";

const TIERS = ["S", "A", "B", "C", "D"];

/** A player's matches: their team's where they are in one. */
export function matchesOf(board: Board, player: Player, { team, stint, joined, atlas }: Place) {
  const own = board.atlas.matchesFor(player.id);
  const all = team ? board.atlas.matchesFor(team.id) : own;
  // In a field of many, a race the player is already out of is over for them, whoever still
  // drives: it is a result with their place, not something they are playing now. And of two
  // things under way at once the bigger event is the one in front.
  const out = (m: Match) => {
    const view = m.sides.length > 2 ? board.view(m) : undefined;
    return view?.race === "knockout" && !!fieldPlace(view, player.id);
  };
  const tier = (m: Match) => {
    const at = TIERS.indexOf(board.atlas.tournamentOf(m).tier);
    return at < 0 ? TIERS.length : at;
  };
  const live = all.filter((m) => m.status === "live" && !out(m)).sort((a, b) => tier(a) - tier(b));
  const next = all.filter((m) => m.status === "scheduled").slice(0, 3);
  // The team's matches from before they joined are not the player's.
  const came = joined ?? (stint?.fromBy === "leaguepedia" ? stint.from : undefined);
  const done = all
    .filter((m) => !came || m.scheduledAt.slice(0, 10) >= came)
    .filter((m) => m.status === "finished" || (m.status === "live" && out(m)))
    .reverse();
  // A race still run, with the player placed in it so far, is in front too: it is what is on.
  const front =
    live[0] ??
    done.find((m) => m.status === "live") ??
    nearest(atlas, team?.id ?? player.id, next[0]);
  return {
    own,
    all,
    live,
    done,
    /** The one on the top card. */
    front,
    /** What comes after it, for someone who plays alone: a team's are on the team's page. */
    later: team ? [] : [...live, ...next].filter((m) => m.id !== front?.id),
  };
}

export type Matches = ReturnType<typeof matchesOf>;

/**
 * For someone who plays alone: how they stand in what they are playing now, or played last. A
 * long match of many games is told by its score; an event of rounds by the points so far; a
 * field of many (a Trackmania cup) by the place, or that they still race.
 */
export function standingOf(board: Board, player: Player, { front, own }: Matches) {
  const current = front ?? own.at(-1);
  if (!current) return undefined;
  if (current.sides.length > 2) return inField(board, player, current);
  if (current.bestOf > 2 && current.sides.length === 2 && !current.veiled) {
    const me = current.sides.findIndex((s) => s.competitorId === player.id);
    const score = scoreLine(current).split("–");
    return {
      value: (me ? score.reverse() : score).join("–"),
      label: `Against ${plainName(board.atlas, current.sides[1 - Math.max(0, me)]?.competitorId)}`,
    };
  }
  const played = own.filter(
    (m) => m.tournamentId === current.tournamentId && m.status === "finished",
  );
  // Points of only some of the games would read as the whole: with one hidden, none are told.
  if (!played.length || played.some((m) => m.veiled)) return undefined;
  return {
    value: `${points(played, player.id)}/${played.length}`,
    label: `In ${board.atlas.tournamentOf(current).short}`,
  };
}

function inField(board: Board, player: Player, match: Match) {
  const view = board.view(match);
  const placed = fieldPlace(view, player.id);
  if (!view.live) {
    if (!placed) return undefined;
    // Which cup and when: a place alone names neither.
    const event = board.atlas.tournamentOf(match);
    const day = board.times.date(match.scheduledAt).replace(/^\S+ /, "");
    return { value: ordinal(placed), label: `${event.short || event.name || view.where}, ${day}` };
  }
  // While it is raced: the place as it stands, of how many.
  const at = view.veiled ? 0 : view.standings.findIndex((s) => s.side.id === player.id) + 1;
  // In a knockout nobody still in has a place yet.
  const stillIn = view.race === "knockout" && !!at && !placed;
  return {
    value: placed ? ordinal(placed) : stillIn ? "Still in" : at ? ordinal(at) : "Racing",
    label: stillIn
      ? `Of ${match.sides.length - (match.ranking?.length ?? 0)} left, ${view.where}`
      : `Of ${view.standings.length} now, ${view.where}`,
  };
}
