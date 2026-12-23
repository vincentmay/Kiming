import type { Atlas, DisciplineId, Tournament } from "@bearing/domain";
import type { HistoryGame } from "@bearing/domain/chess-history";
import type { Meeting } from "~/data/meetings";
import { archivedMeetings } from "~/parts/chess/meetings";
import type { Tally } from "./duel";
import { PACE_NAME } from "~/view/time-control";

// ---------------------------------------------------------------------------------------------
// Head to head

export interface Met extends Meeting {
  tier?: Tournament["tier"];
  eventId?: string;
  /** Between two organisations: the game it was in. */
  game?: DisciplineId;
  /** Between two chess players: the game of the archive it is. */
  archived?: HistoryGame;
}

function enrich(atlas: Atlas, list: Meeting[]): Met[] {
  return list.map((m) => {
    const match = m.matchId ? atlas.match(m.matchId) : undefined;
    const t = match ? atlas.tournament(match.tournamentId) : undefined;
    return { ...m, ...(t && { tier: t.tier, eventId: t.id }) };
  });
}

/**
 * The meetings whose results the viewer keeps back: `useMeetings` leaves them out, but that they
 * met is no secret, only how it went. Without them a hidden meeting would read as none at all.
 */
export function veiledMeetings(atlas: Atlas, a: string | undefined, b: string | undefined): Met[] {
  if (!a || !b) return [];
  return atlas.world.matches
    .filter(
      (m) =>
        m.veiled &&
        m.status === "finished" &&
        m.sides.some((s) => s.competitorId === a) &&
        m.sides.some((s) => s.competitorId === b),
    )
    .map((m) => {
      const t = atlas.tournament(m.tournamentId);
      return {
        matchId: m.id,
        at: m.scheduledAt,
        event: t?.name ?? "",
        score: [],
        ...(t && { tier: t.tier, eventId: t.id }),
      };
    });
}

/**
 * What the events of these weeks have between two chess players, and before them every game of
 * the archive. A day both have is told by the events: the same games would count twice.
 */
export function withArchive(
  met: Met[],
  games: HistoryGame[] | undefined,
  b: string | undefined,
): Met[] {
  if (!games || !b) return met;
  const days = new Set(met.map((m) => m.at.slice(0, 10)));
  return [...met, ...archivedMeetings(games, b, days)].sort((x, y) => y.at.localeCompare(x.at));
}

/** Meetings with their results, and those kept back, the latest first. */
export function allMeetings(atlas: Atlas, list: Meeting[], a?: string, b?: string): Met[] {
  return [...enrich(atlas, list), ...veiledMeetings(atlas, a, b)].sort((x, y) =>
    y.at.localeCompare(x.at),
  );
}

/** How the archive files a game's pace, as FIDE's lists are named. */
export const PACES = Object.entries(PACE_NAME) as [HistoryGame["speed"], string][];

export function tallyOf(met: Met[]): Tally {
  return {
    n: met.length,
    a: met.filter((m) => m.winner === 0).length,
    b: met.filter((m) => m.winner === 1).length,
    unit: "meetings",
  };
}

/** A figure as chess writes it: halves as ½. */
export function half(n: number): string {
  if (n % 1 === 0) return String(n);
  const whole = Math.floor(n);
  return `${whole || ""}½`;
}
