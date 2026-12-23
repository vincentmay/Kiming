/// <reference types="vite/client" />
import { type TestConvex, convexTest } from "convex-test";
import { afterEach, describe, expect, test, vi } from "vite-plus/test";
import { api, internal } from "./_generated/api";
import { nextProgress, progressOf } from "./lib/ratings/progress";
import { mondayOf } from "@bearing/domain/predict";
import { HISTORY_WEEKS, mergeCopy, walkWeeks } from "./lib/ratings/walk";
import schema from "./schema";
import { DAY } from "@bearing/domain/days";

const modules = import.meta.glob("./**/*.ts");

/** The daily job, with the run of each game it schedules and the runs those go on in. */
async function recompute(t: TestConvex<typeof schema>) {
  await t.action(internal.ratingsNode.recompute, {});
  await t.finishAllScheduledFunctions(vi.runAllTimers);
}
const NOW = Date.UTC(2026, 10, 28, 12);

/** A store on real data, as the jobs that read PandaScore need. */
async function live() {
  const t = convexTest(schema, modules);
  await t.run(async (ctx) => {
    await ctx.db.insert("source", { kind: "live", loadedAt: NOW, generation: 1, loading: false });
  });
  return t;
}

/** A finished match as PandaScore lists it, `days` before now. */
function past(id: number, days: number, a: number, b: number, won: number, extra = {}) {
  const end = new Date(NOW - days * DAY).toISOString();
  return {
    id,
    status: "finished",
    forfeit: false,
    draw: false,
    begin_at: end,
    end_at: end,
    winner_id: won,
    opponents: [
      { type: "Team", opponent: { id: a, name: `Team ${a}` } },
      { type: "Team", opponent: { id: b, name: `Team ${b}` } },
    ],
    results: [
      { team_id: a, score: won === a ? 2 : 1 },
      { team_id: b, score: won === b ? 2 : 1 },
    ],
    tournament: { tier: "c" },
    ...extra,
  };
}

/** Run an action whose requests wait a second apart, with the clock moved on for it. */
async function settle<T>(run: Promise<T>): Promise<T> {
  let done = false;
  void run.finally(() => (done = true)).catch(() => undefined);
  while (!done) await vi.advanceTimersByTimeAsync(1000);
  return run;
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("where the reading of results stands", () => {
  test("a first pass reads back two years, then each pass stops where the last one began", () => {
    const start = progressOf(undefined, NOW);
    expect(start).toEqual({ page: 1, mark: NOW - 730 * DAY, top: 0 });
    const full = Array.from({ length: 100 }, (_, i) => NOW - i * 60_000);
    const one = nextProgress(start, full);
    expect(one.over).toBe(false);
    expect(one.progress).toEqual({ page: 2, mark: start.mark, top: NOW });
    // A short page is the last there is.
    const two = nextProgress(one.progress, [NOW - 800 * DAY]);
    expect(two.over).toBe(true);
    expect(two.progress).toEqual({ page: 1, mark: NOW - DAY, top: 0 });
  });

  test("a page that reaches past the mark ends the pass, and so does a refused one", () => {
    const at = { page: 4, mark: NOW - 10 * DAY, top: NOW };
    const crossing = Array.from({ length: 100 }, (_, i) => NOW - i * DAY);
    expect(nextProgress(at, crossing)).toEqual({
      over: true,
      progress: { page: 1, mark: NOW - DAY, top: 0 },
    });
    expect(nextProgress(at, null).over).toBe(true);
  });

  test("what is kept is read back, and never reaches further than two years", () => {
    const kept = JSON.stringify({ page: 7, mark: 0, top: 5 });
    expect(progressOf(kept, NOW)).toEqual({ page: 7, mark: NOW - 730 * DAY, top: 5 });
    expect(progressOf("not ours", NOW).page).toBe(1);
  });
});

describe("the backfill", () => {
  test("pages of results are written once each, forfeits and odd matches left out", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.stubEnv("PANDASCORE_TOKEN", "test");
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        asked.push(url);
        const page = Number(new URL(url).searchParams.get("page"));
        if (!url.includes("/csgo/") || page > 1) return Response.json([]);
        return Response.json([
          past(1, 1, 10, 11, 10, {
            league_id: 77,
            serie_id: 88,
            tournament_id: 99,
            tournament: { tier: "c", type: "offline" },
            league: {
              id: 77,
              name: "CCT Europe",
              image_url: "https://x/images/league/image/77/a.png",
            },
          }),
          past(2, 2, 11, 12, 12),
          past(3, 3, 10, 12, 10, { forfeit: true }),
          past(4, 4, 10, 13, 10, { opponents: [{ type: "Team", opponent: { id: 10 } }] }),
          past(5, 900, 10, 11, 11),
        ]);
      }),
    );
    const t = await live();
    await settle(t.action(internal.ratings.backfill, {}));
    const rows = await t.run((ctx) => ctx.db.query("results").collect());
    // The match from two and a half years ago is out of reach.
    expect(rows.map((r) => r.key).sort()).toEqual(["ps-match-1", "ps-match-2"]);
    expect(rows.find((r) => r.key === "ps-match-2")).toMatchObject({
      game: "cs2",
      teams: ["ps-team-11", "ps-team-12"],
      names: ["Team 11", "Team 12"],
      winner: 1,
      score: [1, 2],
      tier: "c",
    });
    expect(rows.find((r) => r.key === "ps-match-1")).toMatchObject({
      league: "ps-league-77",
      event: "ps-serie-88",
      stage: "ps-stage-99",
      lan: true,
    });
    expect(await t.query(internal.ratings.leaguesOf, { game: "cs2" })).toMatchObject([
      { key: "ps-league-77", name: "CCT Europe" },
    ]);
    // One short page per game ends its first pass; the next pass begins where it did.
    expect(asked).toHaveLength(6);
    expect(asked[0]).toContain(
      "/csgo/matches/past?filter[status]=finished&sort=-begin_at&per_page=100&page=1",
    );
    const digests = Object.fromEntries(
      (await t.query(internal.ingest.digestList, { scope: "results" })).map((d) => [d.key, d.hash]),
    );
    expect(JSON.parse(digests["results:csgo"]!)).toEqual({ page: 1, mark: NOW - 2 * DAY, top: 0 });

    // A second run reads the same page again and writes nothing new.
    await settle(t.action(internal.ratings.backfill, {}));
    const again = await t.run((ctx) => ctx.db.query("results").collect());
    expect(again.map((r) => [r._id, r._creationTime])).toEqual(
      rows.map((r) => [r._id, r._creationTime]),
    );
  });

  // Eighteen pages of results written: some seconds when every test runs at once.
  test("a run spends no more than its allowance, and stops at a refusal", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.stubEnv("PANDASCORE_TOKEN", "test");
    let calls = 0;
    // Full pages for ever: a game with more to read than one run can take.
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        calls++;
        const page = Number(new URL(url).searchParams.get("page"));
        return Response.json(
          Array.from({ length: 100 }, (_, i) =>
            past(page * 1000 + i, (page * 100 + i) / 1000, 1, 2, 1),
          ),
        );
      }),
    );
    const t = await live();
    await settle(t.action(internal.ratings.backfill, { budget: 18 }));
    expect(calls).toBe(18);
    const digests = Object.fromEntries(
      (await t.query(internal.ingest.digestList, { scope: "results" })).map((d) => [d.key, d.hash]),
    );
    // Three pages each, and the fourth is where each game carries on.
    expect(JSON.parse(digests["results:lol"]!).page).toBe(4);

    calls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        calls++;
        return new Response("", { status: 429 });
      }),
    );
    await settle(t.action(internal.ratings.backfill, {}));
    expect(calls).toBe(1);
    const after = Object.fromEntries(
      (await t.query(internal.ingest.digestList, { scope: "results" })).map((d) => [d.key, d.hash]),
    );
    expect(after).toEqual(digests);
  }, 20_000);

  test("nothing is asked on sample data or without a token", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const t = convexTest(schema, modules);
    vi.stubEnv("PANDASCORE_TOKEN", "test");
    await t.action(internal.ratings.backfill, {});
    vi.stubEnv("PANDASCORE_TOKEN", "");
    const real = await live();
    await real.action(internal.ratings.backfill, {});
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("the ratings", () => {
  /**
   * A season of results: team 1 beats everyone, team 2 everyone but team 1, and so on. With
   * `renamed`, team 4 plays its last 20 weeks as "Team Five", under a new id (`ps-team-5`).
   */
  async function season({ renamed = false } = {}) {
    const t = await live();
    await t.run(async (ctx) => {
      let id = 0;
      for (let week = 40; week > 0; week--)
        for (const [a, b] of [
          [1, 2],
          [1, 3],
          [2, 3],
          [3, 4],
          [1, 4],
          [2, 4],
        ] as const) {
          // The winner is listed second now and then, so that sides do not decide anything.
          const turn = (week + a) % 2 === 0;
          const five = renamed && b === 4 && week <= 20;
          const [idB, nameB] = five ? ["ps-team-5", "Team Five"] : [`ps-team-${b}`, `Team ${b}`];
          await ctx.db.insert("results", {
            key: `ps-match-${++id}`,
            game: "lol",
            at: NOW - week * 7 * DAY + id * 60_000,
            teams: turn ? [idB, `ps-team-${a}`] : [`ps-team-${a}`, idB],
            names: turn ? [nameB, `Team ${a}`] : [`Team ${a}`, nameB],
            winner: turn ? 1 : 0,
            score: turn ? [1, 2] : [2, 1],
          });
        }
      // A team long gone: rated, but not placed.
      await ctx.db.insert("results", {
        key: "ps-match-old",
        game: "lol",
        at: NOW - 400 * DAY,
        teams: ["ps-team-8", "ps-team-9"],
        names: ["Team 8", "Old name"],
        winner: 0,
        score: [2, 0],
      });
    });
    return t;
  }

  test("every team is rated from its results, and the sure and recent ones are placed", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const t = await season();
    await recompute(t);
    const top = await t.query(api.ratings.top, { game: "lol" });
    expect(top.map((r) => [r.team, r.rank])).toEqual([
      ["ps-team-1", 1],
      ["ps-team-2", 2],
      ["ps-team-3", 3],
      ["ps-team-4", 4],
    ]);
    expect(top[0]).toMatchObject({ name: "Team 1", game: "lol", series: 120 });
    expect(top[0]!.rating).toBeGreaterThan(top[1]!.rating);
    expect(Number.isInteger(top[0]!.rating)).toBe(true);
    expect(top.every((r) => r.deviation < 110)).toBe(true);
    const named = await t.query(api.ratings.of, { ids: ["ps-team-9", "ps-team-4", "nobody"] });
    expect(named.map((r) => r.team)).toEqual(["ps-team-9", "ps-team-4"]);
    expect(named[0]).toMatchObject({ name: "Old name", series: 1 });
    expect(named[0]!.rank).toBeUndefined();
    expect(await t.query(api.ratings.top, { game: "cs2" })).toEqual([]);
  });

  test("past League's 120 days a team is listed greyed, without a number, until 180", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW + 100 * DAY);
    const t = await season();
    await recompute(t);
    const active = await t.query(api.ratings.top, { game: "lol" });
    expect(active.map((r) => [r.rank, r.listed, !!r.idle])).toEqual([
      [1, 1, false],
      [2, 2, false],
      [3, 3, false],
      [4, 4, false],
    ]);
    vi.setSystemTime(NOW + 130 * DAY);
    await recompute(t);
    const idle = await t.query(api.ratings.top, { game: "lol" });
    expect(idle.map((r) => r.team)).toEqual(["ps-team-1", "ps-team-2", "ps-team-3", "ps-team-4"]);
    expect(idle.every((r) => r.idle && r.rank === undefined)).toBe(true);
  });

  test("a renamed team is rated as one under its new id; the old id points to it", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const t = await season({ renamed: true });
    // Leaguepedia's renames, a page as full as the wiki's real table and an empty one after.
    const day = new Date(NOW - 20.5 * 7 * DAY).toISOString().slice(0, 10);
    const filler = Array.from({ length: 499 }, (_, i) => ({
      title: { day: "2015-01-01", oldName: `Old ${i}`, newName: `New ${i}`, verb: "Rename" },
    }));
    const pages = [
      [{ title: { day, oldName: "Team 4", newName: "Team Five", verb: "Rename" } }, ...filler],
      [],
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ cargoquery: pages.shift() ?? [] })),
    );
    await settle(t.action(internal.leaguepedia.renames, {}));
    await recompute(t);
    const top = await t.query(api.ratings.top, { game: "lol" });
    expect(top.map((r) => r.team)).toEqual(["ps-team-1", "ps-team-2", "ps-team-3", "ps-team-5"]);
    expect(top[3]).toMatchObject({ name: "Team Five", series: 120, rank: 4 });
    const [old] = await t.query(api.ratings.of, { ids: ["ps-team-4"] });
    expect(old).toMatchObject({ name: "Team 4", into: { team: "ps-team-5", name: "Team Five" } });
    expect(old!.rank).toBeUndefined();
    expect(old!.rating).toBe(top[3]!.rating);
  });

  test("a day on which nothing changed writes nothing", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const t = await season();
    await recompute(t);
    const before = await t.run((ctx) => ctx.db.query("ratings").collect());
    // The same week: no new results, and no week has passed for anyone's deviation to grow.
    vi.setSystemTime(NOW + 60_000);
    await recompute(t);
    const after = await t.run((ctx) => ctx.db.query("ratings").collect());
    expect(after).toEqual(before);
    // A team that does not play for half a year loses its place.
    vi.setSystemTime(NOW + 200 * DAY);
    await recompute(t);
    expect(await t.query(api.ratings.top, { game: "lol" })).toEqual([]);
  });

  test("a day reads only what changed; the copy is built afresh once a month or when stale", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const t = await season();
    await recompute(t);
    const copy = await t.run((ctx) =>
      ctx.db
        .query("ratingMeta")
        .withIndex("by_key", (q) => q.eq("key", "history:lol"))
        .first(),
    );
    // Built by the game's own run, which the daily job schedules a little later.
    expect(copy!.at).toBeGreaterThanOrEqual(NOW);
    expect(copy!.mark).toBe(copy!.at);
    expect(copy!.file).toBeDefined();
    const series = async () => (await t.query(api.ratings.of, { ids: ["ps-team-4"] }))[0]!.series;
    const was = await series();
    // A row that no write stamped is not read by a daily run: the table is not read again.
    const row = {
      game: "lol" as const,
      at: NOW - DAY,
      teams: ["ps-team-4", "ps-team-3"],
      names: ["Team 4", "Team 3"],
      winner: 0,
      score: [2, 0],
    };
    await t.run((ctx) => ctx.db.insert("results", { ...row, key: "ps-match-quiet" }));
    // One written as every writer writes is.
    await t.mutation(internal.ratings.putResults, {
      results: [{ ...row, key: "ps-match-new" }],
      digest: { key: "results:x", hash: "x" },
    });
    vi.setSystemTime(NOW + DAY);
    await recompute(t);
    expect(await series()).toBe(was + 1);
    // Marked stale (a result removed), the copy is read afresh from the whole table.
    await t.run(async (ctx) => {
      const meta = await ctx.db
        .query("ratingMeta")
        .withIndex("by_key", (q) => q.eq("key", "history:lol"))
        .first();
      await ctx.db.patch("ratingMeta", meta!._id, { at: 0 });
    });
    vi.setSystemTime(NOW + 2 * DAY);
    await recompute(t);
    expect(await series()).toBe(was + 2);
  });

  test("the copy: what changed laid over it by key, without what grew too old", () => {
    const copy = [
      { key: "a", at: 5 },
      { key: "b", at: 10 },
    ];
    expect(
      mergeCopy(
        copy,
        [
          { key: "b", at: 11 },
          { key: "c", at: 7 },
          { key: "old", at: 1 },
        ],
        3,
      ),
    ).toEqual([
      { key: "a", at: 5 },
      { key: "c", at: 7 },
      { key: "b", at: 11 },
    ]);
  });

  describe("start.gg's sets (RATINGS.md §15)", () => {
    /** The season, and a side known only from start.gg that beat team 4 every week. */
    async function withStartgg() {
      const t = await season();
      await t.run(async (ctx) => {
        for (let week = 40; week > 0; week--)
          await ctx.db.insert("results", {
            key: `sgg-set-${week}`,
            game: "lol",
            at: NOW - week * 7 * DAY + 3_600_000,
            teams: ["sgg-roster-1-2-3", "ps-team-4"],
            names: ["Roster", "TEAM FOUR"],
            winner: 0,
            score: [3, 0],
            tier: "c",
            source: "start.gg",
          });
      });
      return t;
    }
    const rows = (t: Awaited<ReturnType<typeof season>>) =>
      t.run(async (ctx) =>
        (await ctx.db.query("ratings").collect()).map(({ team, series, name, rank }) => ({
          team,
          series,
          name,
          rank,
        })),
      );

    test("they count for nothing until switched on", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(NOW);
      const plain = await season();
      await recompute(plain);
      const t = await withStartgg();
      await recompute(t);
      expect(await rows(t)).toEqual(await rows(plain));
    });

    test("switched on, they count; a side only start.gg knows is neither written nor placed", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(NOW);
      vi.stubEnv("STARTGG_RATINGS", "on");
      const t = await withStartgg();
      await recompute(t);
      const all = await rows(t);
      expect(all.some((r) => r.team.startsWith("sgg-"))).toBe(false);
      // Team 4 has its forty series more, under the name PandaScore gives it.
      expect(all.find((r) => r.team === "ps-team-4")).toMatchObject({
        series: 160,
        name: "Team 4",
      });
      const top = await t.query(api.ratings.top, { game: "lol" });
      expect(top.map((r) => [r.team, r.rank])).toEqual([
        ["ps-team-1", 1],
        ["ps-team-2", 2],
        ["ps-team-3", 3],
        ["ps-team-4", 4],
      ]);
      const history = await t.run((ctx) => ctx.db.query("ratingLines").collect());
      expect(history.some((p) => p.key.startsWith("sgg-"))).toBe(false);
      const seasons = await t.run((ctx) => ctx.db.query("ratingSeasons").collect());
      expect(seasons.some((s) => s.team.startsWith("sgg-"))).toBe(false);
    });
  });

  test("a page asks about at most sixty teams", async () => {
    const t = await season();
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    await recompute(t);
    const many = [...Array.from({ length: 60 }, (_, i) => `nobody-${i}`), "ps-team-1"];
    expect(await t.query(api.ratings.of, { ids: many })).toEqual([]);
  });
  test("the history keeps a point a match day and an idle week for half a year, the groups, seasons and last series beside", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const t = await season();
    await recompute(t);
    const [one] = await t.query(api.ratings.history, { keys: ["ps-team-1"] });
    expect(one!.points.length).toBeGreaterThan(5);
    // Every point is a day's end (the fit after a day played, or a Monday while idle), oldest
    // first, within the half year before this Monday; a day whose figures did not move has none.
    const monday = mondayOf(NOW);
    expect(one!.points.every((p) => p.at % DAY === 0)).toBe(true);
    expect(one!.points.every((p, i) => i === 0 || p.at > one!.points[i - 1]!.at)).toBe(true);
    expect(one!.points.at(-1)!.at).toBeLessThanOrEqual(monday);
    expect(
      one!.points.every(
        (p, i) =>
          i === 0 ||
          p.rating !== one!.points[i - 1]!.rating ||
          p.deviation !== one!.points[i - 1]!.deviation,
      ),
    ).toBe(true);
    expect(one!.points[0]!.at).toBeGreaterThanOrEqual(monday - (HISTORY_WEEKS - 1) * 7 * DAY);
    // Both parts beside the shown rating, and the model they came from.
    expect(one!.points.every((p) => p.smoother !== undefined && p.elo !== undefined)).toBe(true);
    expect(one!.model).toMatch(/^strengths-elo-/);
    // The last ten series against what the rating said: the best team won them all.
    const last = await t.query(api.ratings.recent, { team: "ps-team-1" });
    expect(last!.length).toBeGreaterThan(0);
    expect(last!.length).toBeLessThanOrEqual(10);
    expect(last!.every((x) => x.won === 1 && x.p > 0 && x.p < 1)).toBe(true);
    // The tiers' middles, with the teams that play mostly at each (no tier given reads as D).
    const groups = await t.query(api.ratings.groups, { game: "lol" });
    expect(groups.map((g) => g.key).sort()).toEqual([
      "tier:a",
      "tier:b",
      "tier:c",
      "tier:d",
      "tier:s",
    ]);
    const d = groups.find((g) => g.key === "tier:d")!;
    expect(d).toMatchObject({
      kind: "tier",
      teams: 4,
      best: ["ps-team-1", "ps-team-2", "ps-team-3"],
    });
    const [mid] = await t.query(api.ratings.history, { keys: ["group:lol:tier:d"] });
    expect(mid!.points.length).toBeGreaterThan(0);
    const top = await t.query(api.ratings.top, { game: "lol" });
    expect(top.every((r) => r.league === "tier:d")).toBe(true);
    expect((await t.query(api.ratings.group, { game: "lol", league: "tier:d" })).length).toBe(4);
    // The season so far: the best team won all it played, more than its strength said.
    const year = await t.query(api.ratings.season, { team: "ps-team-1" });
    expect(year).toMatchObject({ season: "2026" });
    expect(year!.won).toBe(year!.played);
    expect(year!.expected).toBeLessThan(year!.won);
    expect(year!.expected).toBeGreaterThan(year!.played / 2);
    expect(year!.peak!.rating).toBeGreaterThan(1500);

    // The same week again: nothing more is written to the history or the seasons.
    const before = await t.run((ctx) => ctx.db.query("ratingLines").collect());
    vi.setSystemTime(NOW + 60_000);
    await recompute(t);
    expect(await t.run((ctx) => ctx.db.query("ratingLines").collect())).toEqual(before);
    expect(await t.query(api.ratings.season, { team: "ps-team-1" })).toEqual(year);
    // A week on, with one more series: counted once, however often the job runs.
    await t.run((ctx) =>
      ctx.db.insert("results", {
        key: "ps-match-next",
        game: "lol",
        at: NOW + DAY,
        teams: ["ps-team-1", "ps-team-4"],
        names: ["Team 1", "Team 4"],
        winner: 0,
        score: [2, 0],
        // Stamped as `results.writeResult` stamps every write: the daily run reads only these.
        seen: NOW + DAY,
      }),
    );
    vi.setSystemTime(NOW + 7 * DAY);
    await recompute(t);
    await recompute(t);
    const [later] = await t.query(api.ratings.history, { keys: ["ps-team-1"] });
    expect(later!.points.at(-1)!.at).toBeLessThanOrEqual(monday + 7 * DAY);
    const next = await t.query(api.ratings.season, { team: "ps-team-1" });
    expect(next!.played).toBe(year!.played + 1);
    expect(next!.won).toBe(year!.won + 1);
  });

  test("line-ups are read once, and after that only where they changed", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const t = await season();
    const who = (team: number) => [1, 2, 3, 4, 5].map((i) => `ps-player-${team}${i}`);
    await t.run(async (ctx) => {
      for (const team of [1, 2, 3, 4])
        await ctx.db.insert("lineups", {
          key: `e|ps-1|ps-team-${team}`,
          team: `ps-team-${team}`,
          game: "lol",
          src: "events",
          played: [{ from: "2025-06-01", to: "2026-12-31", who: who(team) }],
          at: NOW - 30 * DAY,
        });
      // Another source's line-up names players otherwise, and is left alone.
      await ctx.db.insert("lineups", {
        key: "valve|ps-team-1",
        team: "ps-team-1",
        game: "cs2",
        src: "valve",
        played: [{ from: "2025-06-01", to: "2026-12-31", who: ["a", "b", "c", "d", "e"] }],
        at: NOW - 30 * DAY,
      });
    });
    await recompute(t);
    const metaOf = (key: string) =>
      t.run((ctx) =>
        ctx.db
          .query("ratingMeta")
          .withIndex("by_key", (q) => q.eq("key", key))
          .first(),
      );
    const first = await metaOf("lol");
    expect((await metaOf("lineups"))!.mark).toBe(NOW - 30 * DAY);
    const kept = await t.run(async (ctx) =>
      JSON.parse(await (await ctx.storage.get(first!.file!))!.text()),
    );
    expect(Object.keys(kept).sort()).toEqual([1, 2, 3, 4].map((n) => `e|ps-1|ps-team-${n}`));
    expect((await metaOf("cs2"))?.file).toBeUndefined();

    // Nothing changed: the same file.
    vi.setSystemTime(NOW + 60_000);
    await recompute(t);
    expect((await metaOf("lol"))!.file).toBe(first!.file);

    // One line-up changed: a new file with it, and the old one gone.
    await t.run(async (ctx) => {
      const row = await ctx.db
        .query("lineups")
        .withIndex("by_key", (q) => q.eq("key", "e|ps-1|ps-team-4"))
        .first();
      await ctx.db.patch("lineups", row!._id, {
        played: [{ from: "2025-06-01", to: "2026-12-31", who: who(9) }],
        at: NOW,
      });
    });
    vi.setSystemTime(NOW + 120_000);
    await recompute(t);
    const second = await metaOf("lol");
    expect(second!.file).not.toBe(first!.file);
    expect(await t.run((ctx) => ctx.storage.get(first!.file!))).toBeNull();
    const now = await t.run(async (ctx) =>
      JSON.parse(await (await ctx.storage.get(second!.file!))!.text()),
    );
    expect(now["e|ps-1|ps-team-4"].spans[0][2]).toEqual(who(9));
  });
});

describe("a season, week by week", () => {
  test("every series counts once for each side, and the chances add up to the series", () => {
    const results = Array.from({ length: 60 }, (_, i) => ({
      at: NOW - (60 - i) * 2 * DAY,
      teams: [`t${i % 3}`, `t${(i % 3) + 3}`] as const,
      score: i % 4 ? [2, 1] : [1, 2],
      winner: i % 4 ? 0 : 1,
      tier: "a",
    }));
    const from = mondayOf(Date.UTC(2026, 0, 1));
    const { seasons, points } = walkWeeks("cs2", results, { from, to: mondayOf(NOW) });
    const counted = results.filter((r) => r.at >= from && r.at < mondayOf(NOW));
    const played = seasons.reduce((n, s) => n + s.played, 0);
    expect(played).toBe(2 * counted.length);
    const won = seasons.reduce((n, s) => n + s.won, 0);
    const expected = seasons.reduce((n, s) => n + s.expected, 0);
    expect(won).toBe(counted.length);
    expect(expected).toBeCloseTo(counted.length, 9);
    expect(points.some((p) => p.key === "group:cs2:tier:a")).toBe(true);
  });

  test("a walk cut short and carried on from where it stopped adds up to the whole walk", () => {
    const results = Array.from({ length: 60 }, (_, i) => ({
      at: NOW - (60 - i) * 2 * DAY,
      teams: [`t${i % 3}`, `t${(i % 3) + 3}`] as const,
      score: i % 4 ? [2, 1] : [1, 2],
      winner: i % 4 ? 0 : 1,
      tier: "a",
    }));
    const from = mondayOf(Date.UTC(2026, 0, 1));
    const to = mondayOf(NOW);
    const whole = walkWeeks("cs2", results, { from, to });
    expect(whole.through).toBe(to);
    // Out of time from the start: each run still gets a week further.
    const parts = [];
    let at = from;
    for (let run = 0; at < to && run < 100; run++) {
      const part = walkWeeks("cs2", results, {
        from: at,
        to,
        keep: run ? at + DAY : from,
        seasons: from,
        until: 0,
      });
      expect(part.through).toBe(at + 7 * DAY);
      parts.push(part);
      at = part.through;
    }
    expect(at).toBe(to);
    const sum = (list: { played: number; won: number }[]) =>
      list.reduce((n, s) => [n[0]! + s.played, n[1]! + s.won], [0, 0]);
    expect(sum(parts.flatMap((p) => p.seasons))).toEqual(sum(whole.seasons));
    expect(parts.flatMap((p) => p.points)).toEqual(whole.points);
  });
});

describe("leagues (RATINGS.md §11)", () => {
  /** Two League leagues a logit apart, meeting at a few cross matches, as the store keeps them. */
  async function twoLeagues() {
    const t = await live();
    await t.run(async (ctx) => {
      let id = 0;
      const strength = (team: number) => (team < 6 ? 0.6 : -0.6) + ((team % 6) - 2.5) / 6;
      // The same made-up results every run: a fixed sequence, no randomness.
      const play = async (a: number, b: number, at: number, league: string, tier: string) => {
        const p = 1 / (1 + Math.exp(-(strength(a) - strength(b))));
        const wins = p > 0.5 ? [2, (id % 3) % 2] : [(id % 3) % 2, 2];
        await ctx.db.insert("results", {
          key: `ps-match-${++id}`,
          game: "lol",
          at,
          teams: [`ps-team-${a}`, `ps-team-${b}`],
          names: [`Team ${a}`, `Team ${b}`],
          winner: wins[0]! > wins[1]! ? 0 : 1,
          score: wins,
          tier,
          league,
        });
      };
      for (let week = 30; week > 0; week--)
        for (const base of [0, 6])
          for (let i = 0; i < 6; i++)
            await play(
              base + i,
              base + ((i + week) % 6 === i ? (i + 1) % 6 : (i + week) % 6),
              NOW - week * 7 * DAY + i * 60_000,
              base ? "ps-league-2" : "ps-league-1",
              "c",
            );
      for (let k = 0; k < 10; k++)
        await play(
          k % 6,
          6 + ((k * 5) % 6),
          NOW - (25 - 2 * k) * 7 * DAY + 3_600_000,
          "ps-league-9",
          "b",
        );
      await ctx.db.insert("leagues", { key: "ps-league-1", game: "lol", name: "Strong League" });
      await ctx.db.insert("leagues", { key: "ps-league-2", game: "lol", name: "Weak League" });
    });
    return t;
  }

  test("League's leagues are ranked, with their names, a chance above the next, and a history", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const t = await twoLeagues();
    await recompute(t);
    const groups = await t.query(api.ratings.groups, { game: "lol" });
    const leagues = groups.filter((g) => g.kind === "league").sort((x, y) => x.rank! - y.rank!);
    expect(leagues.map((l) => [l.key, l.name, l.rank])).toEqual([
      ["ps-league-1", "Strong League", 1],
      ["ps-league-2", "Weak League", 2],
    ]);
    expect(leagues[0]!.rating).toBeGreaterThan(leagues[1]!.rating);
    expect(leagues[0]!.above).toBeGreaterThan(0.5);
    expect(leagues[1]!.above).toBeUndefined();
    expect(leagues[0]!.teams).toBe(6);
    expect(leagues[0]!.deviation).toBeLessThan(120);
    // The cup the two leagues met in is open: nobody's league, never shown.
    expect(groups.some((g) => g.key === "ps-league-9")).toBe(false);
    // Each team is tagged with its league, and a league's table is its own teams.
    const one = await t.query(api.ratings.group, { game: "lol", league: "ps-league-1" });
    expect(one.length).toBeGreaterThan(0);
    expect(one.every((r) => r.league === "ps-league-1")).toBe(true);
    const [history] = await t.query(api.ratings.history, { keys: ["group:lol:ps-league-1"] });
    expect(history!.points.length).toBeGreaterThan(0);
  });

  test("CS2 keeps its tiers: no league rows, whatever the results say", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const t = await live();
    await t.run(async (ctx) => {
      for (let i = 0; i < 40; i++)
        await ctx.db.insert("results", {
          key: `ps-match-${i}`,
          game: "cs2",
          at: NOW - (i + 1) * DAY,
          teams: [`ps-team-${i % 5}`, `ps-team-${(i % 5) + 1}`],
          names: ["A", "B"],
          winner: 0,
          score: [2, 1],
          tier: "c",
          league: "ps-league-5",
        });
    });
    await recompute(t);
    const groups = await t.query(api.ratings.groups, { game: "cs2" });
    expect(groups.every((g) => g.kind === "tier")).toBe(true);
    const rows = await t.query(api.ratings.of, { ids: ["ps-team-1"] });
    expect(rows[0]!.league).toMatch(/^tier:/);
  });

  test("results kept before get their league, event and stage from the events, once", async () => {
    const t = await live();
    await t.run(async (ctx) => {
      await ctx.db.insert("results", {
        key: "ps-match-77",
        game: "lol",
        at: NOW,
        teams: ["ps-team-1", "ps-team-2"],
        names: ["A", "B"],
        winner: 0,
        score: [2, 0],
      });
      const doc = {
        id: "ps-serie-500",
        discipline: "lol" as const,
        name: "LCK Challengers League 2026 Rounds 1-2",
        short: "LCK CL",
        series: "LCK Challengers League",
        image: "https://cdn.pandascore.co/images/league/image/4106/lck-cl.png",
        tier: "C" as const,
        organizer: "",
        location: null,
        start: "2026-04-01",
        end: "2026-05-31",
        participantIds: [],
        stages: [
          {
            id: "ps-stage-9",
            name: "Regular season",
            format: "round-robin" as const,
            start: "2026-04-01",
            end: "2026-05-31",
            explainer: "",
            rounds: [
              { id: "r1", name: "Week 1", short: "W1", matchIds: ["ps-match-77", "ps-match-78"] },
            ],
          },
        ],
        provenance: { source: "PandaScore", checkedAt: "2026-11-28T00:00:00Z" },
      };
      await ctx.db.insert("tournaments", { key: doc.id, end: doc.end, doc });
    });
    expect(await t.action(internal.ratings.fillLeagues, {})).toBe(1);
    const row = await t.run((ctx) =>
      ctx.db
        .query("results")
        .withIndex("by_key", (q) => q.eq("key", "ps-match-77"))
        .first(),
    );
    expect(row).toMatchObject({
      league: "ps-league-4106",
      event: "ps-serie-500",
      stage: "ps-stage-9",
    });
    expect(await t.query(internal.ratings.leaguesOf, { game: "lol" })).toEqual([
      {
        key: "ps-league-4106",
        game: "lol",
        name: "LCK Challengers League",
        image: "https://cdn.pandascore.co/images/league/image/4106/lck-cl.png",
      },
    ]);
    // Run again: nothing more to write.
    expect(await t.action(internal.ratings.fillLeagues, {})).toBe(0);
  });
});
