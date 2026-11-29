import type { DisciplineId, GameResult, Match, PlayerLine } from "./model.ts";

/**
 * Kiming's own rating of a player, from nothing but the lines of the games Kiming keeps.
 *
 * Team ratings (`rating.ts`) are read off who beat whom. A player does not win or lose alone,
 * so a player's rating is read off what they did in each game, measured against the others in
 * the same game, which needs no table of averages and no data Kiming does not have:
 *
 * - **A game's score.** Each measure of the player is set against the same measure of whom they
 *   are compared with, as a share: `x / (x + y)`, a half when they are level. The game's score
 *   is twice the average of those shares, so that **1.00 is level**, above it better, below it
 *   worse, and it cannot run past 0 or 2.
 *   - League: against the opponent in the same role (lane against lane) on kills-and-assists per
 *     death, gold, minions and damage to champions, where both lines have them. Without a role,
 *     against the average of the other nine.
 *   - Counter-Strike: the source's own rating where the line has one (1.00 is average there
 *     too); otherwise against the average of the other nine on kills per death and damage per
 *     round.
 *   - Rocket League: against the average of the other five on the game's own score, or, where
 *     the line has none, on goals and assists, saves and shots.
 * - **Form.** The scores of the player's games, the latest weighing most: a game counts half as
 *   much as one ten games later. With few games the rating is drawn towards 1.00, as if three
 *   level games had been played besides, so that one good game is not a star. A rating over ten
 *   games or more is `sure`.
 *
 * Nothing here reads or writes anything; a page works it out from the matches it shows.
 */

/** A game counts half as much as one this many games later. */
export const HALF_LIFE = 10;
/** Level games the form is drawn towards, as if they had been played besides. */
export const PRIOR = 3;
/** Games after which a rating is sure enough to show without a word of caution. */
export const SURE = 10;

const share = (x: number, y: number) => (x + y > 0 ? x / (x + y) : 0.5);
const kda = (l: PlayerLine) => (l.kills + l.assists) / Math.max(1, l.deaths);
const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
const round = (n: number) => Math.round(n * 100) / 100;

/** The average of a measure over some lines, over those that have it. */
function averageOf(lines: PlayerLine[], f: (l: PlayerLine) => number | undefined) {
  const values = lines.map(f).filter((x): x is number => x !== undefined && Number.isFinite(x));
  return values.length ? mean(values) : undefined;
}

/** Twice the average share over the measures both sides have; 1.00 is level. */
function scored(
  measures: ((l: PlayerLine) => number | undefined)[],
  mine: PlayerLine,
  against: (f: (l: PlayerLine) => number | undefined) => number | undefined,
): number | undefined {
  const shares = measures.flatMap((f) => {
    const x = f(mine);
    const y = against(f);
    return x === undefined || y === undefined ? [] : [share(x, y)];
  });
  return shares.length ? round(2 * mean(shares)) : undefined;
}

/** One game's score for one of its lines; undefined where the game says too little. */
export function gameScore(
  game: Pick<GameResult, "lines">,
  line: PlayerLine,
  discipline: DisciplineId,
): number | undefined {
  const lines = game.lines ?? [];
  const others = lines.filter((l) => l !== line);
  if (!others.length) return undefined;
  const vsAverage = (f: (l: PlayerLine) => number | undefined) => averageOf(others, f);
  if (discipline === "lol") {
    const role = line.role?.toLowerCase();
    const opposite = role
      ? lines.find((l) => l.side !== line.side && l.role?.toLowerCase() === role)
      : undefined;
    const vs = opposite ? (f: (l: PlayerLine) => number | undefined) => f(opposite) : vsAverage;
    return scored([kda, (l) => l.gold, (l) => l.cs, (l) => l.damage], line, vs);
  }
  if (discipline === "cs2") {
    if (line.rating !== undefined) return round(line.rating);
    return scored([(l) => l.kills / Math.max(1, l.deaths), (l) => l.adr], line, vsAverage);
  }
  if (discipline === "rocket-league") {
    if (line.score !== undefined) return scored([(l) => l.score], line, vsAverage);
    return scored(
      [
        (l) => (l.goals === undefined ? undefined : l.goals + l.assists),
        (l) => l.saves,
        (l) => l.shots,
      ],
      line,
      vsAverage,
    );
  }
  return undefined;
}

/** A player's form: Kiming's rating of their latest games. */
export interface PlayerForm {
  /** 1.00 is level with whom they played against; see the top of this file. */
  rating: number;
  /** Games with a score. */
  games: number;
  /** Ten games or more. */
  sure: boolean;
  /** The scores of the latest games, the latest first, ten at most. */
  recent: number[];
  /** Counter-Strike: some scores are the source's own rating of the player. */
  bySource?: boolean;
}

/**
 * A player's form from the matches at hand: every finished game with a line of theirs that can
 * be scored, the latest weighing most, drawn towards 1.00 while the games are few.
 */
export function playerForm(
  matches: Match[],
  playerId: string,
  discipline: DisciplineId,
): PlayerForm | undefined {
  const games: { at: string; n: number; score: number; source: boolean }[] = [];
  for (const m of matches) {
    m.games.forEach((g, n) => {
      if (g.status !== "finished") return;
      const line = g.lines?.find((l) => l.playerId === playerId);
      if (!line) return;
      const score = gameScore(g, line, discipline);
      if (score !== undefined)
        games.push({ at: m.scheduledAt, n, score, source: line.rating !== undefined });
    });
  }
  if (!games.length) return undefined;
  games.sort((a, b) => b.at.localeCompare(a.at) || b.n - a.n);
  let weighted = 0;
  let weights = 0;
  games.forEach((g, i) => {
    const w = 0.5 ** (i / HALF_LIFE);
    weighted += w * g.score;
    weights += w;
  });
  return {
    rating: round((weighted + PRIOR) / (weights + PRIOR)),
    games: games.length,
    sure: games.length >= SURE,
    recent: games.slice(0, 10).map((g) => g.score),
    ...(games.some((g) => g.source) && { bySource: true }),
  };
}
