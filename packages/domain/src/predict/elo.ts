/**
 * The online player rating that Kiming's forecast blends with the strengths (RATINGS-V2.md
 * §4.10.3, §11.1; the method of PLAYER-RATINGS.md §5.1). An Elo per player, from results alone:
 * a side is the mean of its line-up's ratings, and after every map each of its players moves by
 * K · (result − forecast), the update FIDE uses for a game of chess (Elo 1978). A side whose
 * line-up is not known is rated by its team's id instead, an Elo of its own with the same K.
 *
 * Why beside the strengths: the strengths (`strength.ts`) fit every map at once and are the
 * better single model, but an online rating of the players carries a team's level across roster
 * moves sooner than the strengths' 180-day players' parts do. Their chances blended on the
 * log-odds, 0.7 the strengths and 0.3 this, beat either alone in all six games (§4.10, §4.11).
 *
 * Points are on the same scale as the strengths': 400 / ln 10 = 173.7 points to one logit of a
 * map, and a newcomer at 1500. Results must be added in the order they were played.
 */

import type { SeriesPlayed } from "./strength.ts";

export interface EloOptions {
  /** Points a player moves per map at a surprise of one (RATINGS-V2.md §4.10.3: 24 in every game). */
  k: number;
  /** Where a player never seen starts. */
  start: number;
}

export const PLAYER_ELO: EloOptions = { k: 24, start: 1500 };

/** The chance to win one map at a gap of `gap` Elo points. */
export function eloMap(gap: number): number {
  return 1 / (1 + 10 ** (-gap / 400));
}

/** Player Elo ratings of one game. */
export class PlayerElo {
  readonly options: EloOptions;
  private rating = new Map<string, number>();
  /** Each team's last side (its line-up, or its own id), and when it played with it. */
  private last = new Map<string, { at: number; ids: readonly string[] }>();

  constructor(options: Partial<EloOptions> = {}) {
    this.options = { ...PLAYER_ELO, ...options };
  }

  private idsOf(team: string, lineup: readonly string[] | undefined): readonly string[] {
    return lineup?.length ? lineup : [`team:${team}`];
  }

  private mean(ids: readonly string[]): number {
    let sum = 0;
    for (const id of ids) sum += this.rating.get(id) ?? this.options.start;
    return sum / ids.length;
  }

  /**
   * A side's rating: the mean of the given line-up's players, or of the team's last side where
   * no line-up is given; the start for a team never seen.
   */
  sideOf(team: string, lineup?: readonly string[]): number {
    if (lineup?.length) return this.mean(lineup);
    const last = this.last.get(team);
    return last ? this.mean(last.ids) : this.options.start;
  }

  /**
   * A side of a series whose line-up is known or not: its players' mean, or its team's own Elo
   * where no line-up is known, as the study rated a series (and as `add` updates it).
   */
  seriesSide(team: string, lineup?: readonly string[]): number {
    return this.mean(this.idsOf(team, lineup));
  }

  /** A team's rating as of the last result added (its last side), or undefined if never seen. */
  teamRating(team: string): number | undefined {
    const last = this.last.get(team);
    return last ? this.mean(last.ids) : undefined;
  }

  /** One finished series: its maps taken one by one, the two sides' wins alternating. */
  add(s: SeriesPlayed): void {
    const [ta, tb] = s.teams;
    if (ta === tb) return;
    let [x = 0, y = 0] = s.score ?? [];
    if (x + y === 0) {
      if (s.winner === 0) x = 1;
      else if (s.winner === 1) y = 1;
      else return;
    }
    const A = this.idsOf(ta, s.lineups?.[0]);
    const B = this.idsOf(tb, s.lineups?.[1]);
    const k = this.options.k;
    while (x + y > 0) {
      const seq: (0 | 1)[] = [];
      if (x > 0 && (x >= y || y === 0)) {
        seq.push(0);
        x--;
      }
      if (y > 0) {
        seq.push(1);
        y--;
      }
      for (const w of seq) {
        const move = k * ((w === 0 ? 1 : 0) - eloMap(this.mean(A) - this.mean(B)));
        for (const p of A) this.rating.set(p, (this.rating.get(p) ?? this.options.start) + move);
        for (const p of B) this.rating.set(p, (this.rating.get(p) ?? this.options.start) - move);
      }
    }
    for (const [team, ids] of [
      [ta, A],
      [tb, B],
    ] as const) {
      const was = this.last.get(team);
      if (!was || s.at >= was.at) this.last.set(team, { at: s.at, ids });
    }
  }
}

/** Player Elo ratings from results in any order (sorted here by time). */
export function playerEloOf(results: Iterable<SeriesPlayed>, options?: Partial<EloOptions>) {
  const elo = new PlayerElo(options);
  for (const r of [...results].sort((x, y) => x.at - y.at)) elo.add(r);
  return elo;
}
