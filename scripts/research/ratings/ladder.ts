/**
 * The research ladder (not shipped): Glicko-2 worked out on maps rather than on whole series,
 * with a newcomer starting where teams of its level stand, games of lower tiers counting for
 * less, and the chance of a series worked out from the chance of a map and the series' length.
 *
 * Research: docs/research/RATINGS.md. Every choice below names the section that tested it, and
 * `MAP_MODEL` holds the values the study settled on (section 7). The ladder takes other values
 * too, which is how the backtest (`scripts/research/ratings/`) compares them.
 *
 * Nothing here reads or writes anything.
 */

import type { Glicko } from "../../../packages/domain/src/rating.ts";
import {
  type Forecast,
  type Tier,
  forecastOf,
  tierOf,
} from "../../../packages/domain/src/predict/forecast.ts";
import { type Game, idleFor, updateWeighted } from "./glicko.ts";

const DAY = 24 * 60 * 60 * 1000;
/** 1970-01-01 was a Thursday; periods are counted from the Monday after, as in `rating.ts`. */
const MONDAY = 4 * DAY;

export interface LadderOptions {
  /** Section 4.2: rate each map as a game ("map") or each series as one ("series"). */
  unit: "map" | "series";
  /** Section 4.4: how many days one rating period lasts. */
  periodDays: number;
  /** Section 4.4: Glicko-2's τ, how fast a team's volatility may move. */
  tau: number;
  /** Section 4.6: a newcomer's deviation, and the most any team's deviation may grow to. */
  startDeviation: number;
  startVolatility: number;
  /** Section 4.3: how much a game of each tier counts; 1 where not said. */
  tierWeight: Partial<Record<Tier, number>>;
  /**
   * Section 4.6: where a newcomer starts. "flat": 1500, as Glicko has it. "tier": where the
   * settled teams that play events of the newcomer's first tier stand.
   */
  prior: "flat" | "tier";
  /** Section 5: below which deviation, combined over both sides, a chance is called firm. */
  firm: number;
  /** Section 5: a team that has not played for this long gets no chance shown. */
  recent: number;
}

/** The values the study settled on: docs/research/RATINGS.md, section 7. */
export const MAP_MODEL: LadderOptions = {
  unit: "map",
  periodDays: 7,
  tau: 0.5,
  startDeviation: 350,
  startVolatility: 0.06,
  tierWeight: {},
  prior: "tier",
  firm: 160,
  recent: 180 * DAY,
};

/** One finished series, as the ladder needs it. */
export interface Played {
  at: number;
  teams: readonly [string, string];
  /** 0 or 1; absent for a draw. */
  winner?: number;
  /** Maps won by each side, in the order of `teams`. */
  score?: readonly number[];
  tier?: string;
}

export interface LadderRating extends Glicko {
  team: string;
  /** Series counted. */
  series: number;
  lastPlayed: number;
}

interface Held extends LadderRating {
  /** The last period whose games are in the rating. */
  period: number;
}

/** How settled a team must be to count towards where its tier stands (section 4.6). */
const SETTLED = 150;
/** How much one period moves where a tier stands. */
const TIER_PACE = 0.2;

/**
 * The ratings of one game, built up result by result in the order played. A period's results
 * are rated against the ratings as they stood at its start; until it ends, `rating` gives each
 * team's rating with the period's results so far, which is what a recompute at that moment
 * would give.
 */
export class MapLadder {
  readonly options: LadderOptions;
  private held = new Map<string, Held>();
  private open = new Map<string, { opponent: string; score: number; weight: number }[]>();
  private openTiers = new Map<string, Set<Tier>>();
  private period: number | undefined;
  private tierMean = new Map<Tier, number>();
  private provisional = new Map<string, Held>();

  constructor(options: Partial<LadderOptions> = {}) {
    this.options = { ...MAP_MODEL, ...options };
  }

  periodOf(at: number): number {
    return Math.floor((at - MONDAY) / (this.options.periodDays * DAY));
  }

  /** Where a newcomer of a tier starts. */
  private start(tier: Tier | undefined): Glicko {
    const { prior, startDeviation, startVolatility } = this.options;
    const rating = prior === "tier" && tier ? (this.tierMean.get(tier) ?? 1500) : 1500;
    return { rating, deviation: startDeviation, volatility: startVolatility };
  }

  add(result: Played): void {
    const [a, b] = result.teams;
    if (a === b) return;
    const period = this.periodOf(result.at);
    if (this.period !== undefined && period < this.period)
      throw new Error("Results must be added in the order they were played.");
    if (period !== this.period) this.close();
    this.period = period;
    this.provisional.clear();
    const tier = tierOf(result.tier);
    const weight = (tier && this.options.tierWeight[tier]) ?? 1;
    const games = this.games(result);
    for (const [team, opponent, flip] of [
      [a, b, false],
      [b, a, true],
    ] as const) {
      const held = this.held.get(team);
      if (held) {
        held.series++;
        held.lastPlayed = Math.max(held.lastPlayed, result.at);
      } else {
        this.held.set(team, {
          ...this.start(tier),
          team,
          series: 1,
          lastPlayed: result.at,
          period,
        });
      }
      const list = this.open.get(team) ?? [];
      for (const score of games) list.push({ opponent, score: flip ? 1 - score : score, weight });
      this.open.set(team, list);
      if (tier) {
        const tiers = this.openTiers.get(team) ?? new Set<Tier>();
        tiers.add(tier);
        this.openTiers.set(team, tiers);
      }
    }
  }

  /** The games a series counts as, scored for the first side. */
  private games(result: Played): number[] {
    const [sa = 0, sb = 0] = result.score ?? [];
    if (this.options.unit === "map" && sa + sb > 0)
      return [...Array<number>(sa).fill(1), ...Array<number>(sb).fill(0)];
    return [result.winner === 0 ? 1 : result.winner === 1 ? 0 : 0.5];
  }

  /** A team's rating as it stood at the start of the open period. */
  private before(team: string): Held | undefined {
    const held = this.held.get(team);
    if (!held || this.period === undefined || held.period >= this.period) return held;
    return {
      ...held,
      ...idleFor(held, this.period - held.period - 1, this.options.startDeviation),
    };
  }

  /** A team's rating with the open period's results so far. */
  private withOpen(team: string): Held | undefined {
    const cached = this.provisional.get(team);
    if (cached) return cached;
    const games = this.open.get(team);
    // Not in the open period: as it was last rated; `rating` adds the idle time since.
    if (!games?.length || this.period === undefined) return this.held.get(team);
    const before = this.before(team)!;
    const list: Game[] = games.map(({ opponent, score, weight }) => ({
      opponent: this.before(opponent)!,
      score,
      weight,
    }));
    const rated = updateWeighted(before, list, this.options.tau, this.options.startDeviation);
    const out = { ...before, ...rated, period: this.period };
    this.provisional.set(team, out);
    return out;
  }

  /** Rate the open period for good, and move where each tier stands. */
  private close(): void {
    if (this.period === undefined || !this.open.size) return;
    const after = new Map<string, Held>();
    for (const team of this.open.keys()) after.set(team, this.withOpen(team)!);
    const sums = new Map<Tier, { total: number; n: number }>();
    for (const [team, rated] of after) {
      this.held.set(team, rated);
      if (rated.deviation >= SETTLED) continue;
      for (const tier of this.openTiers.get(team) ?? []) {
        const sum = sums.get(tier) ?? { total: 0, n: 0 };
        sum.total += rated.rating;
        sum.n++;
        sums.set(tier, sum);
      }
    }
    for (const [tier, { total, n }] of sums) {
      const was = this.tierMean.get(tier);
      const now = total / n;
      this.tierMean.set(tier, was === undefined ? now : was + TIER_PACE * (now - was));
    }
    this.open.clear();
    this.openTiers.clear();
    this.provisional.clear();
  }

  /** A team's rating as of `now`, or undefined for a team never seen. */
  rating(team: string, now: number): LadderRating | undefined {
    const held = this.withOpen(team);
    if (!held) return undefined;
    const { period, ...rest } = held;
    const idle = this.periodOf(now) - period - 1;
    return { ...rest, ...idleFor(rest, idle, this.options.startDeviation) };
  }

  /** Every team's rating as of `now`. */
  ratings(now: number): LadderRating[] {
    return [...this.held.keys()].map((team) => this.rating(team, now)!);
  }

  /**
   * Put a team at a rating, as of `at`: a team that took over most of another's players starts
   * from theirs (section 4.7, `roster.ts`). The period's results so far are rated from it.
   */
  seat(team: string, rating: Glicko, at: number): void {
    const held = this.held.get(team);
    const period = this.period ?? this.periodOf(at);
    // Seated as it stands at the start of the open period, so `before` adds no idle time to it.
    const base = held ?? { team, series: 0, lastPlayed: at, period };
    this.held.set(team, { ...base, ...rating, period: Math.max(base.period, period - 1) });
    this.provisional.clear();
  }

  /** Whether the ladder has seen a team. */
  has(team: string): boolean {
    return this.held.has(team);
  }

  /** Where a newcomer at an event of this tier would start. */
  newcomer(tier?: string): Glicko {
    return this.start(tierOf(tier));
  }

  /**
   * The chance before a series of `bestOf` maps between two teams, as of `now`. A team never
   * seen starts where newcomers of the event's tier start, with a newcomer's deviation, so a
   * chance always comes out; `firm` says whether it is sure enough to show plainly.
   */
  forecast(
    a: string,
    b: string,
    { bestOf, now, tier }: { bestOf: number; now: number; tier?: string },
  ): Forecast {
    const ra = this.rating(a, now);
    const rb = this.rating(b, now);
    return forecastOf(ra ?? this.newcomer(tier), rb ?? this.newcomer(tier), bestOf, this.options, {
      a: ra ? now - ra.lastPlayed : Infinity,
      b: rb ? now - rb.lastPlayed : Infinity,
    });
  }
}

/** The ladder fed with results in the order played, as one call. */
export function ladderOf(results: Iterable<Played>, options?: Partial<LadderOptions>): MapLadder {
  const ladder = new MapLadder(options);
  for (const result of results) ladder.add(result);
  return ladder;
}
