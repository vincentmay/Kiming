import {
  type Atlas,
  type Match,
  isTopEvent,
  matchProminence,
  seriesScore,
  winnerOf,
} from "@bearing/domain";
import { DAY, HOUR } from "@bearing/domain/days";

export interface Upcoming {
  match: Match;
  /** Set when the viewer's interest depends on another result: "If Vitality beat Aurora". */
  conditional?: { competitorId: string; via: Match };
}

/**
 * The better of two matches: the one that matters more (`matchProminence`: its event, and how
 * late in it the match is), so a World Championship game comes before a group-stage series.
 * Of two that matter alike, a team game before a single player's board, then the one further
 * into its stage.
 */
export function byWeight(atlas: Atlas) {
  return (a: Match, b: Match) => {
    const team = (m: Match) =>
      atlas.discipline(atlas.tournamentOf(m).discipline).competitor === "team" ? 0 : 1;
    const depth = (m: Match) => {
      const rounds = atlas.stageOf(m).rounds;
      const at = rounds.findIndex((r) => r.id === m.roundId);
      return at < 0 ? 0 : rounds.length - at;
    };
    return (
      matchProminence(atlas, b) - matchProminence(atlas, a) ||
      team(a) - team(b) ||
      depth(a) - depth(b)
    );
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
 * How close a match is to the viewer: 0 a team or player they follow, 1 an event they follow, 2 one
 * of My games, 3 a game they only care for through what they follow (`gamesOf`), 4 anything else.
 * With nothing followed every match is as close as any other.
 */
export function closeness(atlas: Atlas, match: Match, games = gamesOf(atlas)): number {
  const { follows } = atlas.world;
  if (!follows.length) return 0;
  if (follows.some((f) => f.kind !== "tournament" && atlas.touches(match, f))) return 0;
  if (atlas.isFollowed(match)) return 1;
  const game = atlas.tournamentOf(match).discipline;
  if (follows.some((f) => f.kind === "discipline" && f.id === game)) return 2;
  return games.has(game) ? 3 : 4;
}

/**
 * Whether a match is the viewer's own: of something they follow, or of one of My games. A team
 * followed does not make every match of its game theirs. With nothing followed, every match is.
 */
export function forYou(atlas: Atlas, match: Match, games = gamesOf(atlas)): boolean {
  return closeness(atlas, match, games) < 3;
}

/** One thing being played, as a viewer counts it, and how many boards of its round it stands for. */
export interface LiveOne {
  match: Match;
  /** The other boards or divisions of the same round being played, folded into this one. */
  more: number;
}

/**
 * What is live, as a viewer would count it: a team match is one, and a round of forty chess
 * boards (or a cup's divisions) is one too, told by its top board. A board the viewer follows
 * keeps a place of its own. The viewer's own come first, then the rest by how much they matter.
 */
export function liveNow(atlas: Atlas): LiveOne[] {
  const out: LiveOne[] = [];
  const rounds = new Map<string, LiveOne>();
  const live = [...atlas.live()].sort(
    (a, b) =>
      Number(atlas.isFollowed(b)) - Number(atlas.isFollowed(a)) ||
      byWeight(atlas)(a, b) ||
      boardOf(atlas, a) - boardOf(atlas, b),
  );
  for (const m of live) {
    const boards =
      atlas.discipline(atlas.tournamentOf(m).discipline).competitor !== "team" ||
      m.sides.length > 2;
    if (!boards || atlas.isFollowed(m)) {
      out.push({ match: m, more: 0 });
      continue;
    }
    const key = `${m.tournamentId}|${m.roundId}`;
    const had = rounds.get(key);
    if (!had) {
      const one = { match: m, more: 0 };
      rounds.set(key, one);
      out.push(one);
    } else {
      had.more++;
      if (boardOf(atlas, m) < boardOf(atlas, had.match)) had.match = m;
    }
  }
  return out;
}

/**
 * The tiles under Live's card: what is being played (`liveNow`), the closest to the viewer first
 * (`closeness`). The page's own match (`auto`) always has a tile, the way back to it: being
 * played, it stands for its round where the round is folded into one tile; still to come, it
 * goes first.
 */
export function liveTiles(atlas: Atlas, auto: Match | undefined): LiveOne[] {
  const games = gamesOf(atlas);
  const near = new Map(liveNow(atlas).map((o) => [o, closeness(atlas, o.match, games)]));
  const out = [...near.keys()].sort((a, b) => near.get(a)! - near.get(b)!);
  if (auto && !out.some((o) => o.match.id === auto.id)) {
    const at =
      auto.status === "live"
        ? out.findIndex(
            (o) => o.match.tournamentId === auto.tournamentId && o.match.roundId === auto.roundId,
          )
        : -1;
    if (at >= 0) out[at] = { ...out[at]!, match: auto };
    else if (auto.status === "scheduled") out.unshift({ match: auto, more: 0 });
  }
  return out;
}

/**
 * The match to look at first:
 * 1. something the viewer follows that is live, a team or player before an event;
 * 2. a live match at the very top of one of their games (My games, and the games of what they
 *    follow);
 * 3. the next thing they follow, where it begins within twelve hours; then any live match of My
 *    games, or of the one game looked at (`chosen`);
 * 4. a match at the very top of one of their games that begins within twelve hours: the World
 *    Championship game this afternoon before a starred team's match on Friday;
 * 5. the next thing they follow, however far off;
 * 6. a live match at the top of any game; then whatever else is live or coming.
 */
export function leadMatch(
  atlas: Atlas,
  mine: Upcoming[],
  now = Date.parse(atlas.world.now),
  chosen = false,
): Match | undefined {
  const live = atlas.live();
  const games = gamesOf(atlas);
  const followed = live
    .filter((m) => atlas.isFollowed(m))
    .sort(
      (a, b) => closeness(atlas, a, games) - closeness(atlas, b, games) || byWeight(atlas)(a, b),
    )[0];
  if (followed) return followed;
  const ourGame = (m: Match) => !games.size || games.has(atlas.tournamentOf(m).discipline);
  const top = (m: Match) => isTopEvent(atlas, atlas.tournamentOf(m));
  const tops = live.filter(top).sort(byWeight(atlas));
  const ours = tops.find(ourGame);
  if (ours) return ours;
  const soon = now + 12 * HOUR;
  const next = mine.find((u) => !u.conditional)?.match;
  if (next && Date.parse(next.scheduledAt) <= soon) return next;
  // A game asked for by name comes first with whatever it has on, however small.
  const asked = new Set(
    atlas.world.follows.filter((f) => f.kind === "discipline").map((f) => f.id as string),
  );
  const on = live
    .filter((m) => chosen || asked.has(atlas.tournamentOf(m).discipline))
    .sort(byWeight(atlas))[0];
  if (on) return on;
  const big = atlas
    .upcoming()
    .filter(
      (m) =>
        Date.parse(m.scheduledAt) <= soon &&
        m.sides.every((s) => s.competitorId) &&
        top(m) &&
        ourGame(m),
    )
    .sort(byWeight(atlas))[0];
  if (big) return big;
  if (next) return next;
  if (tops[0]) return tops[0];
  if (live.length) return [...live].sort(byWeight(atlas))[0];
  // Nothing is on: of what begins within a day of the next match, the one that matters most.
  const coming = atlas.upcoming().filter((m) => m.sides.every((s) => s.competitorId));
  const first = coming[0];
  if (!first) return undefined;
  const until = Date.parse(first.scheduledAt) + DAY;
  return coming.filter((m) => Date.parse(m.scheduledAt) <= until).sort(byWeight(atlas))[0];
}

/** One line of a list: a match, or a whole round of an event when it has too many games to list. */
export type Listed =
  | { kind: "match"; match: Match }
  | { kind: "round"; key: string; matches: Match[] };

/** The matches one list line holds: one match, or a whole round. */
export const matchesOf = (item: Listed): Match[] =>
  item.kind === "match" ? [item.match] : item.matches;

/**
 * A round of forty chess games is one line, not forty. Matches of the same round of the same
 * event are folded together once there are too many of them: more than three for a game played
 * one against one, more than eight for teams, whose matches are each worth a line for longer.
 * An afternoon of blitz is ten rounds of three games: with more than eight games of an event in
 * the list every round of it is a line.
 * A match the viewer follows always keeps its own line.
 */
export function bundle(atlas: Atlas, matches: Match[]): Listed[] {
  const perEvent = new Map<string, number>();
  for (const m of matches) perEvent.set(m.tournamentId, (perEvent.get(m.tournamentId) ?? 0) + 1);
  const limitOf = (m: Match) =>
    atlas.discipline(atlas.tournamentOf(m).discipline).competitor === "team"
      ? 8
      : (perEvent.get(m.tournamentId) ?? 0) > 8
        ? 1
        : 3;
  const groups = new Map<string, Match[]>();
  // The whole round counts towards the limit, the followed board with it: a round of four with
  // one of them followed is that one and the other three on one line.
  const size = new Map<string, number>();
  for (const m of matches) {
    const key = `${m.tournamentId}|${m.roundId}`;
    size.set(key, (size.get(key) ?? 0) + 1);
    if (atlas.isFollowed(m)) continue;
    groups.set(key, [...(groups.get(key) ?? []), m]);
  }
  const out: Listed[] = [];
  const done = new Set<string>();
  for (const m of matches) {
    const key = `${m.tournamentId}|${m.roundId}`;
    const group = groups.get(key);
    if (atlas.isFollowed(m) || !group || group.length < 2 || (size.get(key) ?? 0) <= limitOf(m)) {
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

/**
 * What a match coming up is worth now: how much it matters, less the longer it is off. Past
 * the first twelve hours, each hour costs 4, so a Major's quarterfinal in three days still
 * comes before a group-stage series today, and a league in a month does not crowd out the week.
 */
export function soonWeight(atlas: Atlas, m: Match, now = Date.parse(atlas.world.now)): number {
  const hours = (Date.parse(m.scheduledAt) - now) / HOUR;
  return matchProminence(atlas, m) - 4 * Math.max(0, hours - 12);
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

/**
 * The match a team or player may be in, where the viewer hides who came through to it: the one
 * being played, or the first one coming up. Without it their page would say nothing is on.
 */
export function mayPlay(atlas: Atlas, id: string): Match | undefined {
  const open = atlas.world.matches.filter(
    (m) =>
      (m.status === "live" || (m.status === "scheduled" && m.scheduledAt >= atlas.world.now)) &&
      m.sides.some((s) => !s.competitorId && s.maybe?.includes(id)),
  );
  return open.sort(
    (a, b) =>
      Number(b.status === "live") - Number(a.status === "live") ||
      a.scheduledAt.localeCompare(b.scheduledAt),
  )[0];
}

/** The nearer of a match that names them (`next`) and one they may be in. */
export function nearest(atlas: Atlas, id: string, next?: Match): Match | undefined {
  const may = mayPlay(atlas, id);
  if (!may || !next || may.status === "live") return may ?? next;
  return may.scheduledAt < next.scheduledAt ? may : next;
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
