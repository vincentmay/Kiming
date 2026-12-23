import { Atlas, type Match, type Tournament } from "@bearing/domain";
import { gameOf } from "./games";

/** A list without one of its entries, as an address writes it. */
export function without(list: string[], id: string): string | undefined {
  return list.filter((x) => x !== id).join(",") || undefined;
}

/** In the view of everything being played, a round of chess shows its top boards only. */
const TOP_BOARDS = 12;

const TIERS = { S: 0, A: 1, B: 2, C: 3, D: 4 } as const;

/** A part of the screen: the games of one event (of one round, for chess). */
export interface Section {
  key: string;
  t: Tournament;
  /** The round, for chess; otherwise empty. */
  round: string;
  matches: Match[];
  /** Every game of the round, for chess, shown here or not: what the count of it goes by. */
  whole: Match[];
  /** Games of the same round that are not shown here. */
  more: number;
}

export function isChess(atlas: Atlas, m: Match): boolean {
  return atlas.tournamentOf(m).discipline === "chess";
}

/** Where a match stands in its round: a board's number, in chess. */
export function boardOf(atlas: Atlas, m: Match): number {
  const at = atlas.roundOf(m)?.matchIds.indexOf(m.id) ?? -1;
  return at < 0 ? 999 : at;
}

/**
 * The games this view can show. A round of chess is watched whole, so the boards already
 * decided stay in it; of a team game, the matches being played.
 */
export function candidatesOf(atlas: Atlas, e: string | undefined): Match[] {
  const out = new Map<string, Match>();
  for (const m of atlas.live()) {
    if (e && m.tournamentId !== e) continue;
    out.set(m.id, m);
    if (!isChess(atlas, m)) continue;
    for (const id of atlas.roundOf(m)?.matchIds ?? []) {
      const x = atlas.match(id);
      if (x && x.status !== "scheduled") out.set(x.id, x);
    }
  }
  return [...out.values()];
}

/** The order of the screen: what the viewer follows, then the higher events, then the rest. */
export function sectionsOf(atlas: Atlas, matches: Match[], all: Match[]): Section[] {
  const by = new Map<string, Section>();
  for (const m of matches) {
    const chess = isChess(atlas, m);
    const key = chess ? `${m.tournamentId}/${m.roundId}` : m.tournamentId;
    const section = by.get(key) ?? {
      key,
      t: atlas.tournamentOf(m),
      round: chess ? (atlas.roundOf(m)?.name ?? "") : "",
      matches: [],
      whole: chess ? (atlas.roundOf(m)?.matchIds ?? []).flatMap((id) => atlas.match(id) ?? []) : [],
      more: 0,
    };
    section.matches.push(m);
    by.set(key, section);
  }
  for (const s of by.values()) {
    const chess = s.t.discipline === "chess";
    s.matches.sort(
      (x, y) =>
        // What is being played comes before what has ended, in a round of chess as anywhere.
        Number(y.status === "live") - Number(x.status === "live") ||
        (chess
          ? boardOf(atlas, x) - boardOf(atlas, y)
          : x.scheduledAt.localeCompare(y.scheduledAt) || x.id.localeCompare(y.id)),
    );
    const shown = new Set(s.matches.map((m) => m.id));
    s.more = all.filter(
      (m) =>
        !shown.has(m.id) && (chess ? `${m.tournamentId}/${m.roundId}` : m.tournamentId) === s.key,
    ).length;
  }
  const followed = (s: Section) => s.matches.some((m) => atlas.isFollowed(m));
  return [...by.values()].sort(
    (x, y) =>
      Number(followed(y)) - Number(followed(x)) ||
      TIERS[x.t.tier] - TIERS[y.t.tier] ||
      y.matches.length - x.matches.length ||
      x.t.name.localeCompare(y.t.name),
  );
}

/**
 * What is shown when the viewer has not chosen: everything of one event; of everything being
 * played, a round of chess by its top boards and the boards of anyone the viewer follows.
 */
export function defaultsOf(atlas: Atlas, candidates: Match[], e: string | undefined): Match[] {
  if (e) return candidates;
  return candidates.filter(
    (m) => !isChess(atlas, m) || boardOf(atlas, m) < TOP_BOARDS || atlas.isFollowed(m),
  );
}

/** A side's points in a game of chess that is over: 1, ½ or 0. */
export function pointsOf(match: Match, seat: number): string | undefined {
  const { game } = gameOf(match);
  if (!game || game.status !== "finished" || game.winner === undefined) return undefined;
  if (game.winner === "draw") return "½";
  return game.winner === seat ? "1" : "0";
}
