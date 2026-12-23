import { DAY, WEEK } from "../src/days.ts";
import { describe, expect, test } from "vite-plus/test";
import {
  type NowMonth,
  type SeriesPlayed,
  type ThenPoint,
  erasOf,
  mondayOf,
  monthEnds,
  nowMonths,
  peakOf,
  strengthOptionsFor,
  teamModelOf,
  walkDays,
} from "../src/predict/index.ts";
import {
  RATINGS_ROOT,
  type RatingsEras,
  type RatingsManifest,
  type RatingsTeams,
  type RatingsYear,
  buildRatingFiles,
  quickHash,
  ratingShardOf,
  shardsFor,
  teamKeys,
} from "../src/ratings-history.ts";
import { sampleRatingHistory } from "../src/sample/rating-history.ts";

/** A Monday. */
const START = Date.UTC(2024, 0, 1);

/** Four teams, A strongest: a round robin every Saturday for `weeks` weeks, best of three. */
function world(weeks: number): SeriesPlayed[] {
  const teams = ["a", "b", "c", "d"];
  const out: SeriesPlayed[] = [];
  for (let w = 0; w < weeks; w++)
    for (let i = 0; i < teams.length; i++)
      for (let j = i + 1; j < teams.length; j++) {
        // The better side (lower index) wins, except one upset in four.
        const upset = (w + i + j) % 4 === 0;
        out.push({
          at: START + w * WEEK + 5 * DAY + (i * 4 + j) * 60_000,
          teams: [teams[i]!, teams[j]!],
          score: upset ? [1, 2] : [2, 1],
          winner: upset ? 1 : 0,
          tier: "s",
        });
      }
  return out;
}

describe("the walk as known then (RATINGS-V2.md §9.3)", () => {
  test("mondayOf gives the Monday 00:00 UTC of the week", () => {
    const wed = Date.UTC(2026, 11, 2, 15, 30);
    expect(new Date(mondayOf(wed)).toISOString()).toBe("2026-11-30T00:00:00.000Z");
    expect(mondayOf(Date.UTC(2026, 10, 30))).toBe(Date.UTC(2026, 10, 30));
    expect(new Date(mondayOf(Date.UTC(2026, 10, 29, 23))).getUTCDay()).toBe(1);
  });

  test("a point at each match day's end for those who played, and every series before it is added", () => {
    const results = world(20);
    const points: ThenPoint[] = [];
    const seen: number[] = [];
    const through = walkDays(
      results,
      strengthOptionsFor("cs2"),
      { from: START + 2 * WEEK, to: START + 20 * WEEK },
      {
        point: (p) => points.push(p),
        series(r, f) {
          seen.push(r.at);
          expect(f.win + f.draw + f.loss).toBeCloseTo(1, 6);
        },
      },
    );
    expect(through).toBe(START + 20 * WEEK);
    // Each series after the start once, in order.
    expect(seen).toEqual(results.filter((r) => r.at >= START + 2 * WEEK).map((r) => r.at));
    for (const p of points) expect(p.at % DAY).toBe(0);
    // Match days are Saturdays: their points stand at Sunday 00:00.
    const sundays = points.filter((p) => new Date(p.at).getUTCDay() === 0);
    expect(sundays.length).toBe(18 * 4);
    const last = new Map<string, ThenPoint>();
    for (const p of points) last.set(p.team, p);
    expect(last.get("a")!.rating).toBeGreaterThan(last.get("d")!.rating);
    for (const p of last.values()) {
      expect(p.deviation).toBeGreaterThan(0);
      expect(typeof p.smoother).toBe("number");
      expect(p.elo).toBeDefined();
    }
  });

  test("an idle team gets a point each Monday, and none after the recent window", () => {
    const results = world(8);
    const points: ThenPoint[] = [];
    walkDays(
      results,
      {},
      { from: START + 2 * WEEK, to: START + 30 * WEEK },
      { point: (p) => points.push(p) },
    );
    const a = points.filter((p) => p.team === "a" && p.at > START + 8 * WEEK);
    expect(a.length).toBeGreaterThan(5);
    for (const p of a) expect(new Date(p.at).getUTCDay()).toBe(1);
    expect(Math.max(...a.map((p) => p.at))).toBeLessThanOrEqual(START + 30 * WEEK);
  });

  test("a walk cut into stretches gives the points of the walk whole", () => {
    const results = world(16);
    const options = strengthOptionsFor("lol");
    const whole: ThenPoint[] = [];
    walkDays(
      results,
      options,
      { from: START + WEEK, to: START + 16 * WEEK },
      { point: (p) => whole.push(p) },
    );
    const parts: ThenPoint[] = [];
    walkDays(
      results,
      options,
      { from: START + WEEK, to: START + 8 * WEEK },
      { point: (p) => parts.push(p) },
    );
    // The second stretch starts with a point for every team; the first ended on that Monday.
    walkDays(
      results,
      options,
      { from: START + 8 * WEEK, to: START + 16 * WEEK },
      { point: (p) => p.at > START + 8 * WEEK && parts.push(p) },
    );
    const key = (p: ThenPoint) => `${p.team}@${p.at}`;
    expect(parts.map(key)).toEqual(whole.map(key));
    for (const [i, p] of parts.entries()) {
      expect(Math.abs(p.rating - whole[i]!.rating)).toBeLessThanOrEqual(1);
      expect(Math.abs(p.deviation - whole[i]!.deviation)).toBeLessThanOrEqual(1);
    }
  });
});

describe("as known now (RATINGS-V2.md §7.3, §7.5)", () => {
  test("monthEnds gives 00:00 of each month's last day", () => {
    const ends = monthEnds(Date.UTC(2024, 0, 15), Date.UTC(2024, 3, 30));
    expect(ends.map((t) => new Date(t).toISOString().slice(0, 10))).toEqual([
      "2024-01-31",
      "2024-02-29",
      "2024-03-31",
      "2024-04-30",
    ]);
  });

  test("a month reads the results after it as well, and the line-up of the time", () => {
    const results = world(40);
    const months = monthEnds(START + 60 * DAY, START + 40 * WEEK);
    const lineups: string[] = [];
    const now = nowMonths(
      results,
      {},
      (team, day) => (lineups.push(`${team}@${day}`), null),
      months,
    );
    expect(now.map((m) => m.at)).toEqual(months);
    for (const m of now) {
      expect(m.teams.map((t) => t.team)).toEqual(["a", "b", "c", "d"]);
      for (const t of m.teams) expect(t.placed).toBe(t.deviation < 75);
    }
    expect(lineups.length).toBeGreaterThan(0);
  });

  test("a peak is the best twelve months placed in at least nine", () => {
    const months = Array.from({ length: 24 }, (_, i) => Date.UTC(2020, i + 1, 0));
    const points = months.map((at, i) => ({
      at,
      rating: 1600 + (i >= 6 && i < 18 ? 100 : 0),
      placed: i !== 3 && i !== 20,
    }));
    const peak = peakOf(points, months)!;
    expect(peak.from).toBe(months[6]);
    expect(peak.to).toBe(months[17]);
    expect(peak.rating).toBe(1700);
    // Placed in fewer than nine of any twelve: none.
    expect(
      peakOf(
        points.map((p, i) => ({ ...p, placed: i % 2 === 0 })),
        months,
      ),
    ).toBeUndefined();
  });

  test("eras: dominance, runs at #1 and leads over #2, each team once", () => {
    const teams = Array.from({ length: 11 }, (_, i) => `t${i}`);
    const months: NowMonth[] = Array.from({ length: 24 }, (_, k) => {
      // t0 leads the first fifteen months by 120 points, t1 the rest by 40.
      const lead = k < 15 ? "t0" : "t1";
      const at = Date.UTC(2020, k + 1, 0);
      return {
        at,
        month: new Date(at).toISOString().slice(0, 7),
        teams: teams
          .map((team, i) => ({
            team,
            rating: team === lead ? 1800 + (k < 15 ? 120 : 40) : 1800 - i * 10,
            deviation: 50,
            placed: true,
          }))
          .sort((x, y) => y.rating - x.rating),
      };
    });
    const eras = erasOf(months);
    expect(eras.spans[0]!.team).toBe("t0");
    expect(eras.spans[0]!.dominance).toBeGreaterThan(0.6);
    expect(new Set(eras.spans.map((s) => s.team)).size).toBe(eras.spans.length);
    expect(eras.runs.map((r) => [r.team, r.months])).toEqual([
      ["t0", 15],
      ["t1", 9],
    ]);
    expect(eras.leads[0]).toMatchObject({ team: "t0", lead: 130 });
    expect(eras.leads[0]!.chance).toBeGreaterThan(0.5);
  });
});

describe("the files (RATINGS-V2.md §9.3)", () => {
  const results = world(80);
  const options = strengthOptionsFor("cs2");
  const then: ThenPoint[] = [];
  walkDays(
    results,
    options,
    { from: START + WEEK, to: START + 80 * WEEK },
    { point: (p) => then.push(p) },
  );
  const now = nowMonths(
    results,
    options,
    () => null,
    monthEnds(START + 60 * DAY, START + 80 * WEEK),
  );
  const teams = new Map(
    ["a", "b", "c", "d"].map((t) => [
      t,
      { name: t.toUpperCase(), first: START, last: START + 80 * WEEK },
    ]),
  );
  const built = buildRatingFiles({
    game: "cs2",
    model: teamModelOf(true, options),
    built: START + 81 * WEEK,
    through: START + 80 * WEEK,
    teams,
    series: results.length,
    asThen: then,
    asNow: now,
    hash: quickHash,
  });
  const files = new Map(built.files.map((f) => [f.key, f.body]));
  const read = <T>(key: string) => JSON.parse(files.get(key)!) as T;

  test("keys under their own root, named by content, the manifest last", () => {
    // The writer's rule for what may be put (scripts/history/writer/worker.ts).
    const writer =
      /^(?:chess\/[a-z0-9-]+\/v\d+|ratings\/v\d+\/[a-z0-9-]+)\/(?:[a-z]\/)?[A-Za-z0-9._~-]+\.json$/;
    for (const f of built.files) {
      expect(f.key.startsWith(`${RATINGS_ROOT}/cs2/`)).toBe(true);
      expect(f.key).toMatch(writer);
      if (!f.manifest) expect(f.key).toContain(`.${quickHash(f.body)}.json`);
    }
    expect(built.files.at(-1)!.manifest).toBe(true);
    expect(built.files.filter((f) => f.manifest).length).toBe(1);
  });

  test("a team's history reads back from its index and its years", () => {
    const manifest = read<RatingsManifest>(`${RATINGS_ROOT}/cs2/manifest.json`);
    expect(manifest.model).toMatch(/^strengths-elo-/);
    expect(manifest.teams).toBe(4);
    const keys = teamKeys(manifest, "a");
    const entry = read<RatingsTeams>(keys.index).teams.a!;
    expect(entry[0]).toBe("A");
    expect(entry[3]).toEqual([2024, 2025]);
    const rows = entry[3].flatMap((y) => read<RatingsYear>(keys.year(y)!).asThen.a ?? []);
    expect(rows.length).toBe(then.filter((p) => p.team === "a").length);
    expect(rows[0]![0] * DAY).toBe(then.find((p) => p.team === "a")!.at);
    const months = entry[3].flatMap((y) => read<RatingsYear>(keys.year(y)!).asNow.a ?? []);
    expect(months.length).toBe(now.length);
  });

  test("eras and peaks come along", () => {
    const manifest = read<RatingsManifest>(`${RATINGS_ROOT}/cs2/manifest.json`);
    const eras = read<RatingsEras>(`${RATINGS_ROOT}/cs2/eras.${manifest.eras}.json`);
    expect(eras.names.a).toBe("A");
    expect(eras.runs[0]![0]).toBe("a");
    expect(built.peaks.get("a")!.rating).toBeGreaterThan(built.peaks.get("d")!.rating);
  });

  test("shards: a power of two, every team in the one its name gives", () => {
    expect(shardsFor(1)).toBe(1);
    expect(shardsFor(129)).toBe(2);
    expect(shardsFor(5087)).toBe(64);
    const s = ratingShardOf("ps-team-3209", 64);
    expect(s).toBeGreaterThanOrEqual(0);
    expect(s).toBeLessThan(64);
    expect(ratingShardOf("ps-team-3209", 64)).toBe(s);
  });
});

describe("the sample's history", () => {
  test("years back, and eras to show", () => {
    const h = sampleRatingHistory("cs2");
    const manifest = JSON.parse(
      h.files.get(`${RATINGS_ROOT}/cs2/manifest.json`)!,
    ) as RatingsManifest;
    expect(Object.keys(manifest.years).length).toBeGreaterThanOrEqual(6);
    const eras = JSON.parse(
      h.files.get(`${RATINGS_ROOT}/cs2/eras.${manifest.eras}.json`)!,
    ) as RatingsEras;
    expect(eras.spans.length).toBeGreaterThanOrEqual(5);
    expect(eras.runs.length).toBeGreaterThanOrEqual(2);
    expect(h.weeks.size).toBeGreaterThan(0);
    expect([...h.recent.values()].every((l) => l.length <= 10)).toBe(true);
  }, 30_000);
});
