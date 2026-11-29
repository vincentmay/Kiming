import type { Atlas, Match } from "@bearing/domain";
import { seriesScore, winnerOf } from "@bearing/domain";

export interface Upcoming {
  match: Match;
  /** Set when the viewer's interest depends on another result: "If Vitality beat Aurora". */
  conditional?: { competitorId: string; via: Match };
}

const TIER = { S: 0, A: 1, B: 2, C: 3, D: 4 } as const;

/** The better of two live matches to lead with: a team game before a single player, then the higher tier. */
function byWeight(atlas: Atlas) {
  return (a: Match, b: Match) => {
    const ta = atlas.tournamentOf(a);
    const tb = atlas.tournamentOf(b);
    const teamA = atlas.discipline(ta.discipline).competitor === "team" ? 0 : 1;
    const teamB = atlas.discipline(tb.discipline).competitor === "team" ? 0 : 1;
    // Of two matches of the same standing, the one further into its event counts for more:
    // a final before a quarterfinal.
    const depth = (m: Match) => {
      const rounds = atlas.stageOf(m).rounds;
      const at = rounds.findIndex((r) => r.id === m.roundId);
      return at < 0 ? 0 : rounds.length - at;
    };
    return teamA - teamB || TIER[ta.tier] - TIER[tb.tier] || depth(a) - depth(b);
  };
}

/**
 * The games the viewer cares for: those of everything they follow. Empty when they follow
 * nothing, and then every game counts the same.
 */
export function gamesOf(atlas: Atlas): Set<string> {
  const games = new Set<string>();
  for (const f of atlas.world.follows) {
    if (f.kind === "discipline") games.add(f.id);
    else if (f.kind === "tournament") {
      const t = atlas.tournament(f.id);
      if (t) games.add(t.discipline);
    } else if (f.kind === "organization") {
      for (const c of atlas.world.competitors)
        if (c.kind === "team" && c.orgId === f.id) games.add(c.discipline);
    } else {
      const c = atlas.competitor(f.id);
      if (c) games.add(c.discipline);
    }
  }
  return games;
}

/**
 * Of two matches, the one of a game the viewer follows comes first, as their own leagues come
 * first in a football app; then the better of the two (`byWeight`).
 */
export function byInterest(atlas: Atlas) {
  const games = gamesOf(atlas);
  const weight = byWeight(atlas);
  const theirs = (m: Match) => (!games.size || games.has(atlas.tournamentOf(m).discipline) ? 0 : 1);
  return (a: Match, b: Match) =>
    Number(atlas.isFollowed(b)) - Number(atlas.isFollowed(a)) ||
    theirs(a) - theirs(b) ||
    weight(a, b);
}

/**
 * The match to look at first. Something the viewer follows that is live; failing that, a live
 * match at the very top of a game they follow; failing that, the next thing the viewer follows;
 * then a live match at the top of any game; and only then whatever else is live or coming.
 */
export function leadMatch(atlas: Atlas, mine: Upcoming[]): Match | undefined {
  const live = atlas.live();
  const followed = live.filter((m) => atlas.isFollowed(m)).sort(byWeight(atlas))[0];
  if (followed) return followed;
  const games = gamesOf(atlas);
  const tops = live.filter((m) => atlas.tournamentOf(m).tier === "S").sort(byWeight(atlas));
  const ours = tops.find((m) => !games.size || games.has(atlas.tournamentOf(m).discipline));
  if (ours) return ours;
  const next = mine.find((u) => !u.conditional)?.match;
  if (next) return next;
  const top = tops[0];
  if (top) return top;
  if (live.length) return [...live].sort(byWeight(atlas))[0];
  // Nothing is on: of what begins within a day of the next match, the one that matters most.
  const coming = atlas.upcoming().filter((m) => m.sides.every((s) => s.competitorId));
  const first = coming[0];
  if (!first) return undefined;
  const until = Date.parse(first.scheduledAt) + 24 * 60 * 60 * 1000;
  return coming.filter((m) => Date.parse(m.scheduledAt) <= until).sort(byWeight(atlas))[0];
}

/** One line of a list: a match, or a whole round of an event when it has too many games to list. */
export type Listed =
  | { kind: "match"; match: Match }
  | { kind: "round"; key: string; matches: Match[] };

/**
 * A round of forty chess games is one line, not forty. Matches of the same round of the same
 * event are folded together once there are too many of them: more than three for a game played
 * one against one, more than eight for teams, whose matches are each worth a line for longer.
 * A match the viewer follows always keeps its own line.
 */
export function bundle(atlas: Atlas, matches: Match[]): Listed[] {
  const limitOf = (m: Match) =>
    atlas.discipline(atlas.tournamentOf(m).discipline).competitor === "team" ? 8 : 3;
  const groups = new Map<string, Match[]>();
  for (const m of matches) {
    if (atlas.isFollowed(m)) continue;
    const key = `${m.tournamentId}|${m.roundId}`;
    groups.set(key, [...(groups.get(key) ?? []), m]);
  }
  const out: Listed[] = [];
  const done = new Set<string>();
  for (const m of matches) {
    const key = `${m.tournamentId}|${m.roundId}`;
    const group = groups.get(key);
    if (atlas.isFollowed(m) || !group || group.length <= limitOf(m)) {
      out.push({ kind: "match", match: m });
    } else if (!done.has(key)) {
      done.add(key);
      out.push({ kind: "round", key, matches: group });
    }
  }
  return out;
}

/**
 * Matches gathered under a key (their event, or their event on one day), each group in the order
 * its first match comes in the list given, and the matches of a group in that order too.
 */
export function gather(
  matches: Match[],
  key: (m: Match) => string,
): { key: string; matches: Match[] }[] {
  const groups = new Map<string, Match[]>();
  for (const m of matches) {
    const k = key(m);
    const group = groups.get(k);
    if (group) group.push(m);
    else groups.set(k, [m]);
  }
  return [...groups].map(([k, list]) => ({ key: k, matches: list }));
}

/** The place of a match in its round: a chess board's number, a Trackmania division's. */
export function boardOf(atlas: Atlas, match: Match): number {
  const at = atlas.roundOf(match)?.matchIds.indexOf(match.id) ?? -1;
  return at < 0 ? Number.MAX_SAFE_INTEGER : at;
}

/** What is coming up that the viewer does not follow: the top of each game first, then by time. */
export function elsewhere(atlas: Atlas, skip: Set<string>, limit: number): Match[] {
  // The viewer's own games first, then the top of every game.
  const games = gamesOf(atlas);
  const theirs = (m: Match) => (!games.size || games.has(atlas.tournamentOf(m).discipline) ? 0 : 1);
  return atlas
    .upcoming()
    .filter((m) => !skip.has(m.id) && !atlas.isFollowed(m) && m.sides.every((s) => s.competitorId))
    .sort(
      (a, b) =>
        theirs(a) - theirs(b) ||
        TIER[atlas.tournamentOf(a).tier] - TIER[atlas.tournamentOf(b).tier] ||
        a.scheduledAt.localeCompare(b.scheduledAt),
    )
    .slice(0, limit * 6)
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
}

/** Matches whose winner feeds into `match`. */
function feeders(atlas: Atlas, match: Match): Match[] {
  return atlas.world.matches.filter((m) => m.next?.winner === match.id);
}

/** Followed upcoming matches, plus matches a followed competitor reaches by winning a pending one. */
export function upcomingForYou(atlas: Atlas): Upcoming[] {
  const out: Upcoming[] = [];
  for (const m of atlas.upcoming()) {
    if (atlas.isFollowed(m)) {
      out.push({ match: m });
      continue;
    }
    if (m.sides.some((s) => !s.competitorId)) {
      for (const f of feeders(atlas, m)) {
        if (f.status === "finished") continue;
        const side = f.sides.find((s) => atlas.followsCompetitor(s.competitorId));
        if (side?.competitorId)
          out.push({ match: m, conditional: { competitorId: side.competitorId, via: f } });
      }
    }
  }
  return out;
}

/** Results for followed things, newest first. */
export function recentForYou(atlas: Atlas, limit = 6): Match[] {
  return atlas
    .recent()
    .filter((m) => atlas.isFollowed(m))
    .slice(0, limit);
}

export function scoreLine(match: Match): string {
  return seriesScore(match)
    .map((n) => (n % 1 ? (n < 1 ? "½" : `${Math.floor(n)}½`) : String(n)))
    .join("–");
}

export function didWin(match: Match, competitorId: string): boolean | "draw" | undefined {
  const w = winnerOf(match);
  if (w === undefined) return undefined;
  if (w === "draw") return "draw";
  return match.sides[w]?.competitorId === competitorId;
}

/** Placements a competitor has earned across all events, best first. */
export function achievements(atlas: Atlas, competitorId: string) {
  return atlas.world.tournaments
    .flatMap((t) =>
      (t.placements ?? [])
        .filter((p) => p.competitorIds.includes(competitorId))
        .map((p) => ({ t, p })),
    )
    .sort((x, y) => x.p.rank - y.p.rank || y.t.end.localeCompare(x.t.end));
}
