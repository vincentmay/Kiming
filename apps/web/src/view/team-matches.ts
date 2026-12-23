import type { Match, Pool, Tournament } from "@bearing/domain";
import { boardPoints, repeated } from "./standings";

/** Who plays for which team, by competitor id: from the teams' own table, the organiser's, then the boards. */
function teamsOf(
  tournament: Tournament,
  matches: Match[],
): (m: Match, side: number) => string | undefined {
  const by = new Map<string, string>();
  for (const t of tournament.teams ?? []) for (const id of t.playerIds) by.set(id, t.name);
  for (const s of tournament.standings ?? [])
    if (s.team && !by.has(s.competitorId)) by.set(s.competitorId, s.team);
  for (const m of matches)
    m.sides.forEach((s, i) => {
      const team = m.teams?.[i];
      if (team && s.competitorId && !by.has(s.competitorId)) by.set(s.competitorId, team);
    });
  return (m, side) => m.teams?.[side] ?? by.get(m.sides[side]?.competitorId ?? "");
}

/** A team event's teams, where most of its boards are known to be between two of them. */
export function teamsIn(pool: Pool): ((m: Match, side: number) => string | undefined) | undefined {
  if (!pool.opaque) return undefined;
  const teamOf = teamsOf(pool.tournament, pool.matches);
  const known = pool.matches.filter((m) => teamOf(m, 0) && teamOf(m, 1)).length;
  return known >= pool.matches.length * 0.8 ? teamOf : undefined;
}

export interface TeamMatch {
  key: string;
  teams: [string, string];
  boards: Match[];
  score: [number, number];
  /** Boards still to be played or being played. */
  open: number;
  /** Boards with a result. The rest ended without one: forfeits, results never entered. */
  scored: number;
  live: number;
}

/** The boards of a round of a team event, as the matches between teams they make up. */
export function teamMatchesOf(
  matches: Match[],
  teamOf: (m: Match, side: number) => string | undefined,
): { matches: TeamMatch[]; loose: Match[] } {
  const found = new Map<string, TeamMatch>();
  const loose: Match[] = [];
  const twice = new Set(repeated(matches));
  for (const m of matches) {
    if (twice.has(m)) continue;
    const a = teamOf(m, 0);
    const b = teamOf(m, 1);
    if (!a || !b || a === b) {
      loose.push(m);
      continue;
    }
    const key = [a, b].sort().join("\u0000");
    const tm = found.get(key) ?? {
      key,
      teams: [a, b],
      boards: [],
      score: [0, 0],
      open: 0,
      scored: 0,
      live: 0,
    };
    const flip = tm.teams[0] !== a;
    const pts = boardPoints(m);
    if (pts) {
      tm.score[0] += pts[flip ? 1 : 0];
      tm.score[1] += pts[flip ? 0 : 1];
      tm.scored += 1;
    } else if (m.status !== "finished" && !m.lapsed && !m.withdrawn) tm.open += 1;
    if (m.status === "live") tm.live += 1;
    tm.boards.push(m);
    found.set(key, tm);
  }
  return { matches: [...found.values()], loose };
}
