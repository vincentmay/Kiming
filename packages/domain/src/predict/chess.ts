/**
 * The chances of a game of chess from the two players' FIDE ratings: a win, a draw or a loss.
 *
 * Research: docs/research/RATINGS.md, §8. FIDE's ratings already are Elo ratings, so Kiming does
 * not rate chess players itself; what a rating difference does not say is how likely a draw is.
 * Davidson's (1970) extension of Bradley–Terry gives a draw its own share: with the stronger
 * side's edge a = 10^(Δ/2k) and the weaker's b = 1/a, a win comes with chance a/(a+b+ν), a loss
 * b/(a+b+ν) and a draw ν/(a+b+ν). How drawish games are (ν) grows with the players' level and
 * shrinks with faster clocks, and White has a small edge, as every large study of master games
 * finds (Sonas 2011; Haworth et al. 2010). The constants are fitted to Kiming's own games (§8.2).
 */

export type Speed = "standard" | "rapid" | "blitz";

/**
 * Fitted by maximum likelihood on the first half of Kiming's games (2,112 games, October to
 * November 2026) and checked on the second (RATINGS.md §8.2), rounded.
 */
export const CHESS_MODEL = {
  /**
   * Points per factor of ten in the odds. FIDE's own is 400; Kiming's games fit 320 best, so a
   * rating gap says a little more than FIDE's table would (many of the games are juniors').
   */
  scale: 320,
  /** White's edge, in rating points. */
  white: 40,
  /** ln ν at a mean rating of 2300 in a standard game. */
  drawBase: 0.08,
  /** How ln ν moves per hundred points of mean rating: stronger players draw more. */
  drawPerHundred: 0.15,
  /** How ln ν moves in a rapid or blitz game against a standard one: faster games draw less. */
  drawSpeed: { standard: 0, rapid: -0.26, blitz: -0.52 } as Record<Speed, number>,
};

export interface ChessOutcome {
  /** For the player with White. */
  win: number;
  draw: number;
  loss: number;
  /** White's expected score: a win and half a draw. */
  score: number;
}

/** The chances of a game, from White's rating and Black's, and how fast it is played. */
export function chessOutcome(
  white: number,
  black: number,
  speed: Speed = "standard",
  model = CHESS_MODEL,
): ChessOutcome {
  const delta = white - black + model.white;
  const a = 10 ** (delta / (2 * model.scale));
  const b = 1 / a;
  const mean = (white + black) / 2;
  const nu = Math.exp(
    model.drawBase + (model.drawPerHundred * (mean - 2300)) / 100 + model.drawSpeed[speed],
  );
  const total = a + b + nu;
  const win = a / total;
  const draw = nu / total;
  return { win, draw, loss: 1 - win - draw, score: win + draw / 2 };
}

/** How fast an event is played, from its name where nothing better is known. */
export function speedOf(name: string, said?: Speed): Speed {
  if (said) return said;
  if (/blitz|bullet|armageddon/i.test(name)) return "blitz";
  if (/rapid|tie-?break/i.test(name)) return "rapid";
  return "standard";
}
