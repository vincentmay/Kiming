import {
  type Atlas,
  champion,
  type Follow,
  type Match,
  tournamentStatus,
  winnerOf,
} from "@bearing/domain";
import type { Board } from "~/view/board";
import { heat, inSentence } from "~/view/rounds";
import { plainName } from "~/view/side";
import type { Target } from "./targets";
import type { Times } from "~/view/time";
import { isStale } from "~/view/upcoming";
import { DAY, noonOf } from "@bearing/domain/days";

export function when(times: Times, at: string, now: number): string {
  const day = times.day(at, now);
  return `${/^(Today|Tomorrow)/.test(day) ? day.toLowerCase() : day} at ${times.clock(at)}`;
}

/**
 * What a match is called depends on what is being followed: the opponent for a team, the round
 * for an event, the game and the opponent for an organisation.
 */
export function against(atlas: Atlas, follow: Follow, m: Match): string {
  const t = atlas.tournamentOf(m);
  const names = m.sides.flatMap((s) => (s.competitorId ? [s.competitorId] : []));
  if (follow.kind === "tournament") return inSentence(heat(atlas, m));
  if (m.sides.length !== 2) return `${t.short}, ${inSentence(heat(atlas, m))}`;
  if (follow.kind === "discipline")
    return names.map((id) => plainName(atlas, id)).join(" vs ") || t.short;
  const own = (id: string) =>
    id === follow.id ||
    (follow.kind === "organization" && atlas.team(id)?.orgId === follow.id) ||
    atlas.roster(id).some((r) => r.player.id === follow.id);
  const other = names.filter((id) => !own(id));
  const versus = other.length === 1 ? `vs ${plainName(atlas, other[0])}` : t.short;
  return follow.kind === "organization"
    ? `${atlas.discipline(t.discipline).short} ${versus}`
    : versus;
}

/** One plain sentence on what is next for a followed thing, or that nothing is. */
export function standing(board: Board, follow: Follow): string {
  const { atlas, now, times } = board;
  const relevant = atlas.world.matches.filter((m) => atlas.touches(m, follow));
  const live = relevant.filter((m) => m.status === "live");
  // A match its source never closed is not one to come.
  const next = relevant
    .filter((m) => m.status === "scheduled" && !isStale(m, now))
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))[0];
  const single = follow.kind === "team" || follow.kind === "player";
  // Where the viewer hides who came through, it may be them or the other side of the match before.
  const open = (m: Match) =>
    !atlas.touches({ ...m, sides: m.sides.filter((s) => s.competitorId) }, follow);
  if (live.length) {
    if (follow.kind !== "tournament" && live.every(open))
      return live.length === 1
        ? `May be playing: ${against(atlas, follow, live[0]!)}`
        : "May be playing now";
    return single || live.length === 1
      ? `Live now: ${against(atlas, follow, live[0]!)}`
      : `${live.length} ${atlas.tournamentOf(live[0]!).discipline === "chess" ? "games" : "matches"} live now`;
  }
  if (next)
    return `${follow.kind !== "tournament" && open(next) ? "May play" : "Next"}: ${when(times, next.scheduledAt, now)}, ${against(atlas, follow, next)}`;
  if (follow.kind === "tournament") {
    const t = atlas.tournament(follow.id);
    if (!t) return "";
    const day = DAY;
    if (tournamentStatus(atlas, t, now) === "completed" || Date.parse(t.end) + day < now) {
      const won = champion(t);
      const winner = won && plainName(atlas, won) !== "TBD" ? won : undefined;
      const month = new Date(Date.parse(t.end)).toLocaleDateString("en-GB", {
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      });
      return winner ? `${month}, won by ${plainName(atlas, winner)}` : `Finished ${month}`;
    }
    if (Date.parse(t.start) <= now) return `On now, until ${times.date(noonOf(t.end))}`;
    return `Starts ${times.date(noonOf(t.start))}`;
  }
  const last = relevant
    .filter((m) => m.status === "finished")
    .sort((a, b) => b.scheduledAt.localeCompare(a.scheduledAt))[0];
  const event = last && atlas.tournamentOf(last);
  // The event is over: where they came in it, or against whom they played last.
  if (single && last && event && Date.parse(event.end) + DAY < now) {
    const own = last.sides.find(
      (s) => s.competitorId && atlas.touches({ ...last, sides: [s] }, follow),
    )?.competitorId;
    const row = own ? event.placements?.find((p) => p.competitorIds.includes(own)) : undefined;
    if (row) return `Last: ${event.short}, ${row.place}`;
    return `Last: ${against(atlas, follow, last)}, ${when(times, last.scheduledAt, now)}`;
  }
  if (single && last) {
    const stage = atlas.stageOf(last);
    const w = winnerOf(last);
    const lost = typeof w === "number" && last.sides[w]?.competitorId !== follow.id;
    if (lost && (stage.format === "single-elim" || stage.format === "cup")) {
      const team = atlas.competitor(follow.id)?.kind === "team";
      return `${plainName(atlas, follow.id)} ${team ? "are" : "is"} out of the ${atlas.tournamentOf(last).short}. Nothing else is scheduled.`;
    }
  }
  return "Nothing is scheduled.";
}

// ---------------------------------------------------------------------------------------------
// Following

/** The side of a match that is the followed thing: the team, the player, or the player's team. */
export function ownSide(atlas: Atlas, follow: Follow, m: Match): number {
  return m.sides.findIndex(
    (s) =>
      !!s.competitorId &&
      (s.competitorId === follow.id ||
        (follow.kind === "organization" && atlas.team(s.competitorId)?.orgId === follow.id) ||
        (follow.kind === "player" &&
          atlas.roster(s.competitorId).some((r) => r.player.id === follow.id))),
  );
}

/** How a followed thing stands right now: what it plays, what it played, what comes after. */
export interface Watch {
  item: Target;
  state: "live" | "soon" | "next" | "done" | "none";
  live: Match[];
  /** The match the card is about: the one being played, or else the next. */
  focus?: Match;
  /** What comes after the focus. */
  after?: Match;
  last?: Match;
}
