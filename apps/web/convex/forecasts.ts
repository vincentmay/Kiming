import {
  CHESS_LIVE_MODEL,
  CHESS_LIVE_MODEL_NAME,
  type End,
  type LiveState,
  liveRating,
  type Summary,
  addTo,
  chessChance,
  coinChance,
  emptySums,
  fideChance,
  isStrength,
  pointsOf,
  scoreOf,
  scoringOf,
  speedOf,
  strengthOptionsFor,
  summarize,
  teamChance,
  teamModelOf,
} from "@bearing/domain/predict";
import { PREDICTED, RATED, type Rated, isPredicted } from "@bearing/domain/rating";
import type { DisciplineId } from "@bearing/domain";
import { type Infer, v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { type MutationCtx, query } from "./_generated/server";
import { mondayOf } from "./ratingsWalk";
import { disciplineId, type match } from "./validators";

/**
 * Kiming's chances, scored as matches are played (docs/research/RATINGS.md, §2.7 and §3.3).
 *
 * The chance a match's page shows before it begins is kept once, when the match begins, and
 * never changed after; once the result is in it is settled: scored against what happened, and
 * added to its game's sums for the week. The scorecard reads those sums, a row per game and
 * week, and never the chances themselves.
 *
 * When to keep it. A chance is worked out from ratings that change once a day and from the
 * match's own facts (its sides, length and tier), never from how it is going, so the last
 * moment before it begins is the moment the store first sees it under way: a match's row turns
 * from scheduled to live there, whichever source wrote it (`ingest.put`, `ingest.refreshMatches`,
 * `lichess.store`). That is also the last chance its page showed: a team match's chance is
 * shown only while it is scheduled. A game of chess first seen already being played counts too,
 * since its page shows the chance while it is played; a match first seen over does not. Nothing
 * is kept for a match whose result Kiming's ratings already hold, nor where the page says "too
 * little known".
 *
 * When to settle it. A PandaScore series when its result enters `results` (`ratings.putResults`):
 * the same results the ratings are worked out from, with forfeits left out. Anything else (chess,
 * start.gg) when its row first says it is over and who won. A chance is settled once; one never
 * settled (a forfeit, a match called off) is simply never scored.
 *
 * Cost: one read of the match's event, two to four of ratings or players (a game of chess: its
 * two players and their two live ratings, `chessLive.ts`) and one write when a match begins; one read and two writes when it is settled. Nothing at all on the writes of a
 * match that neither begins nor ends.
 */

type MatchDoc = Infer<typeof match>;
type Event = Doc<"tournaments">["doc"];

/** A single game of chess between two players, as `ChessChance` shows a chance for. */
export function isBoard(doc: MatchDoc): boolean {
  return (
    doc.sides.length === 2 &&
    doc.bestOf === 1 &&
    doc.games.length === 1 &&
    doc.stageId !== "matches"
  );
}

/**
 * What happened to the first side, once the row says it: a game of chess by its one game, a
 * series once a side has its majority (or, of an even length, once every map is played).
 * Undefined while it is not over, for a forfeit and for a game an organiser took out.
 */
export function endOf(doc: MatchDoc): End | undefined {
  if (doc.status !== "finished" || doc.sides.length !== 2 || doc.withdrawn) return undefined;
  if (doc.games.some((g) => g.detail === "Forfeit")) return undefined;
  if (isBoard(doc)) {
    const w = doc.games[0]?.winner;
    return w === 0 ? "win" : w === 1 ? "loss" : w === "draw" ? "draw" : undefined;
  }
  const won = [0, 0];
  let drawn = 0;
  for (const g of doc.games) {
    if (g.status !== "finished") continue;
    if (g.winner === 0 || g.winner === 1) won[g.winner]! += 1;
    else if (g.winner === "draw") drawn += 1;
  }
  const length = Math.max(1, Math.round(doc.bestOf));
  if (length % 2) {
    const need = (length + 1) / 2;
    return won[0]! >= need ? "win" : won[1]! >= need ? "loss" : undefined;
  }
  if (won[0]! + won[1]! + drawn < length) return undefined;
  return won[0]! > won[1]! ? "win" : won[0]! < won[1]! ? "loss" : "draw";
}

/**
 * Every write of a match's row that may move it on calls this with the row before and after:
 * the chance is kept when the match begins, and settled when it ends (for the matches not
 * settled from `results`). It never stops the write it rides on: anything that goes wrong is
 * logged and left.
 */
export async function noteMatch(
  ctx: MutationCtx,
  before: MatchDoc | undefined,
  after: MatchDoc,
  event?: Event | null,
): Promise<void> {
  try {
    if (after.status === "live" && (!before || before.status === "scheduled"))
      await keep(ctx, after, before !== undefined, event);
    // A chance is kept only for a match whose row was there before it ended: a row first written
    // already over has none, and is not read for one.
    else if (before && !after.id.startsWith("ps-") && !endOf(before) && endOf(after))
      await settle(ctx, after.id, (sides) =>
        sides[0] === after.sides[0]?.competitorId ? endOf(after) : undefined,
      );
  } catch (error) {
    console.error(`forecast of ${after.id}: ${String(error)}`);
  }
}

/** Keep the chance of a match that has just begun, unless one is kept already. */
async function keep(ctx: MutationCtx, doc: MatchDoc, wasScheduled: boolean, given?: Event | null) {
  const [a, b] = doc.sides.map((s) => s.competitorId);
  if (doc.sides.length !== 2 || !a || !b) return;
  const event =
    given?.id === doc.tournamentId
      ? given
      : (
          await ctx.db
            .query("tournaments")
            .withIndex("by_key", (q) => q.eq("key", doc.tournamentId))
            .first()
        )?.doc;
  if (!event) return;
  const chess = event.discipline === "chess";
  // A team match's page shows its chance only while it is scheduled; a game of chess's also
  // while it is played.
  if (chess ? !isBoard(doc) : !wasScheduled || !isPredicted(event.discipline)) return;
  const kept = await ctx.db
    .query("forecasts")
    .withIndex("by_key", (q) => q.eq("key", doc.id))
    .first();
  if (kept) return;
  const now = Date.now();
  const row = chess
    ? await chessForecast(ctx, doc, event, [a, b], now)
    : await teamForecast(ctx, doc, event, [a, b], now);
  if (row) await ctx.db.insert("forecasts", row);
}

type ForecastRow = Omit<Doc<"forecasts">, "_id" | "_creationTime">;

async function teamForecast(
  ctx: MutationCtx,
  doc: MatchDoc,
  event: Event,
  ids: [string, string],
  now: number,
): Promise<ForecastRow | undefined> {
  // A result the ratings already hold could be in the ratings the chance comes from.
  const known = await ctx.db
    .query("results")
    .withIndex("by_key", (q) => q.eq("key", doc.id))
    .first();
  if (known) return undefined;
  const [ra, rb] = await Promise.all(
    ids.map(async (team) => {
      const row = await ctx.db
        .query("ratings")
        .withIndex("by_team", (q) => q.eq("team", team))
        .first();
      if (!row) return undefined;
      const { _id, _creationTime, ...rated } = row;
      return rated;
    }),
  );
  const game = event.discipline as Rated["game"];
  // The tier's middle is wanted only where one side has a rating and the other has none; the
  // page reads the groups whose figure covers any team (`useRatingGroups`).
  let middle: number | undefined;
  if (!ra !== !rb) {
    const group = await ctx.db
      .query("ratingGroups")
      .withIndex("by_game_and_key", (q) =>
        q.eq("game", game).eq("key", `tier:${event.tier.toLowerCase()}`),
      )
      .first();
    if (group && group.teams > 0) middle = group.rating;
  }
  const chance = teamChance(ra, rb, ids, game, middle, doc.bestOf, now);
  if (!chance?.forecast.shown) return undefined;
  const f = chance.forecast;
  const strength = isStrength(chance.sides[0]) && isStrength(chance.sides[1]);
  return {
    key: doc.id,
    game,
    tier: event.tier,
    model: teamModelOf(strength, strength ? strengthOptionsFor(game) : {}),
    keptAt: now,
    at: Date.parse(doc.scheduledAt),
    bestOf: doc.bestOf,
    sides: ids,
    win: f.win,
    draw: f.draw,
    loss: f.loss,
    firm: f.firm,
    inputs: chance.sides.map((r, i) => ({
      rating: r.rating,
      deviation: r.deviation,
      ...(chance.newcomer[i] && { newcomer: true }),
      ...(r.smoother !== undefined && { smoother: r.smoother }),
      ...(r.elo !== undefined && { elo: r.elo }),
    })),
    base: coinChance(doc.bestOf),
  };
}

async function chessForecast(
  ctx: MutationCtx,
  doc: MatchDoc,
  event: Event,
  ids: [string, string],
  now: number,
): Promise<ForecastRow | undefined> {
  const [fa, fb] = await Promise.all(
    ids.map(async (id) => {
      const row = await ctx.db
        .query("competitors")
        .withIndex("by_key", (q) => q.eq("key", id))
        .first();
      const c = row?.doc;
      return c?.kind === "player" && c.rating?.system === "FIDE" ? c.rating.value : undefined;
    }),
  );
  if (!fa || !fb) return undefined;
  const speed = speedOf(event.name, event.timeControl?.speed);
  const white = doc.games[0]?.firstSide;
  // RATINGS-V2.md §8.2: the Kiming live ratings forecast better than FIDE's lists in every time
  // control, so the chance is theirs, with the FIDE rating the event gives each player as their
  // list (`liveRating`): the same the game's page shows (`ChessChance`).
  const [la, lb] = await Promise.all(
    ids.map(async (player, i) => {
      const row = await ctx.db
        .query("chessLive")
        .withIndex("by_player", (q) => q.eq("player", player))
        .first();
      return liveRating((row?.lists as LiveState | undefined) ?? {}, speed, i ? fb : fa)!;
    }),
  );
  const c = chessChance(la!, lb!, speed, white, CHESS_LIVE_MODEL);
  return {
    key: doc.id,
    game: "chess",
    tier: event.tier,
    model: CHESS_LIVE_MODEL_NAME,
    keptAt: now,
    at: Date.parse(doc.scheduledAt),
    bestOf: doc.bestOf,
    sides: ids,
    win: c.win,
    draw: c.draw,
    loss: c.loss,
    firm: true,
    inputs: [{ rating: la! }, { rating: lb! }],
    speed,
    ...(white !== undefined && { white }),
    base: fideChance(fa, fb),
  };
}

/**
 * Settle a kept chance: `endFor` says what happened to the first of the sides it was kept for
 * (undefined where it cannot tell, and nothing is done). A chance is settled once; a second
 * call finds it settled and leaves it, so nothing is ever counted twice.
 */
export async function settle(
  ctx: MutationCtx,
  key: string,
  endFor: (sides: string[]) => End | undefined,
): Promise<void> {
  const row = await ctx.db
    .query("forecasts")
    .withIndex("by_key", (q) => q.eq("key", key))
    .first();
  if (!row || row.end) return;
  const end = endFor(row.sides);
  if (!end) return;
  const scoring = scoringOf(row.game);
  const said = { win: row.win, draw: row.draw, loss: row.loss };
  const score = scoreOf(said, end, scoring);
  const baseScore = scoreOf(row.base, end, scoring);
  await ctx.db.patch("forecasts", row._id, {
    end,
    settledAt: Date.now(),
    ...(score && { score }),
    ...(baseScore && { baseScore }),
  });
  const week = mondayOf(row.keptAt);
  const bucket = await ctx.db
    .query("forecastWeeks")
    .withIndex("by_game_and_week", (q) => q.eq("game", row.game).eq("week", week))
    .unique();
  const sums = bucket
    ? (({ _id, _creationTime, game: _game, week: _week, ...rest }) => rest)(bucket)
    : emptySums();
  const next = addTo(sums, {
    model: score,
    base: baseScore,
    points: pointsOf(said, end, scoring),
    keptAt: row.keptAt,
  });
  if (bucket) await ctx.db.replace("forecastWeeks", bucket._id, { game: row.game, week, ...next });
  else await ctx.db.insert("forecastWeeks", { game: row.game, week, ...next });
}

/** A PandaScore result as it enters `results`: settles the chance kept for its match. */
export async function settleResult(
  ctx: MutationCtx,
  result: { key: string; teams: string[]; winner?: number },
): Promise<void> {
  try {
    await settle(ctx, result.key, (sides) => {
      // The chance is the first side's; the result may name the teams the other way round.
      const flip =
        sides[0] === result.teams[0] && sides[1] === result.teams[1]
          ? false
          : sides[0] === result.teams[1] && sides[1] === result.teams[0]
            ? true
            : undefined;
      if (flip === undefined) return undefined;
      if (result.winner === undefined) return "draw";
      return (result.winner === 0) !== flip ? "win" : "loss";
    });
  } catch (error) {
    console.error(`forecast of ${result.key}: ${String(error)}`);
  }
}

// ---------------------------------------------------------------------------------------------
// The scorecard

const estimate = v.object({ mean: v.number(), half: v.number() });
const summary = v.object({
  n: v.number(),
  unscored: v.number(),
  weeks: v.number(),
  since: v.number(),
  logLoss: estimate,
  brier: estimate,
  accuracy: estimate,
  base: v.object({ logLoss: v.number(), brier: v.number(), accuracy: v.number() }),
  gainLogLoss: estimate,
  gainBrier: estimate,
  bins: v.array(
    v.object({
      n: v.number(),
      said: v.number(),
      seen: v.number(),
      low: v.number(),
      high: v.number(),
    }),
  ),
});

/** The team games are those whose chances are shown, and so kept (`PREDICTED`). */
const TOPICS: Record<"teams" | "chess", readonly DisciplineId[]> = {
  teams: RATED.filter((game) => PREDICTED[game]),
  chess: ["chess"],
};

/** Ten years of weeks: more than any game will have for a long while. */
const WEEKS = 520;

/**
 * How Kiming's chances have done since they began to be kept: for the team games each game and
 * all of them together, or chess. `since` is when the first chance of these games was kept, or
 * else when the first of any was; 0 while none is. A few small rows per game, whatever the
 * number of matches.
 */
export const scorecard = query({
  args: { topic: v.union(v.literal("teams"), v.literal("chess")) },
  returns: v.object({
    since: v.number(),
    games: v.array(v.object({ game: disciplineId, summary })),
    all: summary,
  }),
  handler: async (ctx, { topic }) => {
    const weeks: Doc<"forecastWeeks">[] = [];
    const games: { game: DisciplineId; summary: Summary }[] = [];
    for (const game of TOPICS[topic]) {
      const rows = await ctx.db
        .query("forecastWeeks")
        .withIndex("by_game_and_week", (q) => q.eq("game", game))
        .order("desc")
        .take(WEEKS);
      weeks.push(...rows);
      games.push({ game, summary: summarize(rows) });
    }
    const all = summarize(weeks);
    const first = all.since
      ? undefined
      : await ctx.db.query("forecasts").withIndex("by_keptAt").first();
    return { since: all.since || first?.keptAt || 0, games, all };
  },
});
