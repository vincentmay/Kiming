import type { Atlas } from "@bearing/domain";
import { seriesScore, winnerOf } from "@bearing/domain";
import { convexQuery } from "@convex-dev/react-query";
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { api } from "../../convex/_generated/api";
import { reader } from "./backend";

/** One earlier meeting of two sides, seen from the first of them. */
export interface Meeting {
  /** The match, where Bearing has it and it can be opened. */
  matchId?: string;
  at: string;
  event: string;
  score: number[];
  /** 0 when the first side won, 1 when the second did; undefined for a draw. */
  winner?: number;
}

/**
 * Every meeting on record between two sides, the latest first: the matches Bearing has, and
 * whatever the store holds on the pair from further back (`meetings.between`: two years of
 * series, each team's latest hundred, the chess games it has, what was looked up). Two teams
 * the store has not looked up are asked for once (`meetings.want`), within a budget a day.
 */
export function useMeetings(atlas: Atlas, a: string | null, b: string | null, not?: string) {
  const both = !!a && !!b;
  const { data } = useQuery({
    ...convexQuery(api.meetings.between, { a: a ?? "", b: b ?? "" }),
    enabled: both && !!reader,
  });
  useEffect(() => {
    if (!a || !b || !reader || !a.startsWith("ps-team-") || !b.startsWith("ps-team-")) return;
    // Nothing waits on the answer: what is looked up arrives through `between`.
    reader.mutation(api.meetings.want, { a, b }).catch(() => undefined);
  }, [a, b]);
  const pastA = useHistory(both ? a : undefined);
  const pastB = useHistory(both ? b : undefined);
  if (!both) return [];
  const met = atlas.world.matches.filter(
    (m) =>
      m.status === "finished" &&
      m.sides.length === 2 &&
      m.sides.some((s) => s.competitorId === a) &&
      m.sides.some((s) => s.competitorId === b),
  );
  // A meeting kept to watch later is left out, here and as the store has it.
  const own: Meeting[] = met
    .filter((m) => !m.veiled)
    .map((m) => {
      const first = m.sides[0]?.competitorId === a ? 0 : 1;
      const score = seriesScore(m);
      const won = winnerOf(m);
      return {
        matchId: m.id,
        at: m.scheduledAt,
        event: atlas.tournament(m.tournamentId)?.name ?? "",
        score: first === 0 ? score : [...score].reverse(),
        winner: typeof won === "number" ? (won === first ? 0 : 1) : undefined,
      };
    });
  const have = new Set(met.map((m) => m.id));
  const older: Meeting[] = [];
  const add = (id: string, meeting: Meeting) => {
    // The match on the page is not an earlier meeting, however it was found.
    if (have.has(id) || id === not) return;
    have.add(id);
    older.push(meeting);
  };
  for (const g of data ?? [])
    add(g.id, {
      // A match the store has can be opened; its event is named from the atlas where it is there.
      matchId: g.eventId ? g.id : undefined,
      at: g.at,
      event: g.event || (g.eventId ? (atlas.tournament(g.eventId)?.name ?? "") : ""),
      score: g.score,
      winner: g.winner,
    });
  // A team's own series are told from its side: the score turned round where it is `b`'s.
  for (const [past, other, turned] of [
    [pastA, b, false],
    [pastB, a, true],
  ] as const)
    for (const g of past) {
      if (g.opponentId !== other) continue;
      const won = g.won === undefined ? undefined : g.won !== turned;
      add(g.id, {
        at: g.at,
        event: g.event,
        score: turned ? [...g.score].reverse() : g.score,
        winner: won === undefined ? undefined : won ? 0 : 1,
      });
    }
  return (
    [...own, ...older]
      // Only the match on the page is left out: a meeting with no match to open is kept.
      .filter((m) => !not || m.matchId !== not)
      .sort((x, y) => y.at.localeCompare(x.at))
  );
}

/** One earlier series of a team, as far back as was looked up. */
export interface Past {
  id: string;
  at: string;
  event: string;
  opponentId: string;
  opponent: string;
  image?: string;
  score: number[];
  won?: boolean;
}

/** A team's finished series from before the weeks Bearing keeps as matches; newest first. */
export function useHistory(team: string | undefined): Past[] {
  const { data } = useQuery({
    ...convexQuery(api.meetings.history, { team: team ?? "" }),
    enabled: !!team && !!reader,
  });
  return data ?? [];
}
