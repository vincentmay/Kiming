/// <reference types="vite/client" />
import type { OdMatch, OdPro } from "@bearing/domain/opendota";
import { convexTest } from "convex-test";
import { afterEach, describe, expect, test, vi } from "vite-plus/test";
import heroes from "../../../packages/domain/tests/fixtures/opendota-heroes.json";
import matches from "../../../packages/domain/tests/fixtures/opendota-matches.json";
import { internal } from "./_generated/api";
import schema from "./schema";

/**
 * OpenDota's record of finished Dota 2 games (`opendota.ts`): found by teams, day and winners,
 * written into the store's match once, credited, and left alone where the maps disagree.
 *
 * The two maps are the first and the last of BLAST Slam IX's grand final (2026-11-29), as
 * OpenDota answered on 2026-11-30; here they stand for a best of three Team Liquid won 2–0.
 * Team Yandex played Radiant in both.
 */

const modules = import.meta.glob("./**/*.ts");
const NOW = Date.UTC(2026, 10, 30, 12);
const [first, last] = matches as unknown as OdMatch[];
const asPro = (m: OdMatch): OdPro => ({
  match_id: m.match_id,
  start_time: m.start_time,
  duration: m.duration,
  radiant_name: m.radiant_name,
  dire_name: m.dire_name,
  series_id: 1,
  radiant_win: m.radiant_win,
});
/** The list of professional maps: the two, newest first, and a map of an amateur league. */
const PRO: OdPro[] = [
  asPro(last!),
  asPro(first!),
  { match_id: 9110000000, start_time: first!.start_time - 3600, radiant_win: true },
];

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Run an action whose requests wait a breath apart, with the clock moved on for it. */
async function settle<T>(run: Promise<T>): Promise<T> {
  let done = false;
  void run.finally(() => (done = true)).catch(() => undefined);
  while (!done) await vi.advanceTimersByTimeAsync(1100);
  return run;
}

const team = (id: string, name: string, short: string) => ({
  kind: "team" as const,
  id,
  discipline: "dota2" as const,
  name,
  short,
  region: "",
});

const series = (winners: number[], tournamentId = "ps-serie-1") => ({
  id: "ps-match-1",
  tournamentId,
  stageId: "ps-stage-1",
  roundId: "",
  scheduledAt: "2026-11-29T15:00:00Z",
  bestOf: 3,
  status: "finished" as const,
  sides: [{ competitorId: "ps-team-liquid" }, { competitorId: "ps-team-yandex" }],
  games: winners.map((winner, i) => ({
    label: `Game ${i + 1}`,
    status: "finished" as const,
    winner,
  })),
});

/** A store on real data with the series, its teams, a player of each, and its event named. */
async function store(winners = [0, 0], tier: "A" | "C" = "A") {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  const t = convexTest(schema, modules);
  await t.run(async (ctx) => {
    await ctx.db.insert("source", { kind: "live", loadedAt: NOW, generation: 1, loading: false });
    // `pandascore.store` names the Dota 2 events of tiers S to B it follows.
    if (tier === "A")
      await ctx.db.insert("digests", { key: "dota:ps-serie-1", hash: "2026-11-29" });
  });
  await t.mutation(internal.ingest.put, {
    competitors: [
      team("ps-team-liquid", "Team Liquid", "TL"),
      team("ps-team-yandex", "Team Yandex", "TY"),
      {
        kind: "player" as const,
        id: "ps-player-boxi",
        discipline: "dota2" as const,
        handle: "Boxi",
        country: "SE",
      },
    ],
    stints: [{ id: "s1", playerId: "ps-player-boxi", teamId: "ps-team-liquid", role: "" }],
    matches: [series(winners)],
  });
  return t;
}

/** OpenDota, and what it was asked. */
function opendota() {
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    asked.push(url);
    if (url.includes("/proMatches")) return Response.json(url.includes("less_than") ? [] : PRO);
    if (url.endsWith("/heroes")) return Response.json(heroes);
    const id = Number(url.split("/").at(-1));
    const m = (matches as unknown as OdMatch[]).find((x) => x.match_id === id);
    return m ? Response.json(m) : new Response("not found", { status: 404 });
  });
  return asked;
}

const match = (t: Awaited<ReturnType<typeof store>>) =>
  t.run(async (ctx) =>
    ctx.db
      .query("matches")
      .withIndex("by_key", (q) => q.eq("key", "ps-match-1"))
      .first(),
  );

describe("OpenDota", () => {
  test("fills in each game of a series it finds whole, once, and names itself", async () => {
    const t = await store();
    const asked = opendota();
    const run = await settle(t.action(internal.opendota.enrich, {}));
    expect(run).toMatchObject({ series: 1, filled: 1 });
    // Two pages of the list, the heroes, and the two maps.
    expect(asked).toHaveLength(5);
    const row = await match(t);
    expect(row?.doc.also).toEqual(["OpenDota"]);
    const [one, two] = row!.doc.games;
    // Team Yandex, the second side, played Radiant; Liquid's kills come first.
    expect(one).toMatchObject({ firstSide: 1, scores: [31, 28], clock: 3294, ref: "9110755125" });
    expect(two?.ref).toBe("9111239590");
    expect(one?.lines).toHaveLength(10);
    expect(one?.draft?.picks.map((p) => p.length)).toEqual([5, 5]);
    // A line of a player the store knows leads to their page.
    expect(two?.lines?.filter((l) => l.playerId === "ps-player-boxi")).toMatchObject([
      { handle: "Boxi", side: 0 },
    ]);
    // Heroes are named and filed, never copied.
    expect(one?.draft?.picks[0]?.[0]).toEqual({
      name: expect.any(String),
      key: expect.stringMatching(/^[a-z_]+$/),
    });

    // Nothing is left to fill: the next run asks nothing at all.
    asked.length = 0;
    const again = await settle(t.action(internal.opendota.enrich, {}));
    expect(again).toEqual({ series: 0, filled: 0, requests: 0 });
    expect(asked).toHaveLength(0);
  });

  test("leaves a series alone where the winners of its games disagree", async () => {
    const t = await store([0, 1]);
    opendota();
    const run = await settle(t.action(internal.opendota.enrich, {}));
    expect(run.filled).toBe(0);
    expect((await match(t))?.doc.games.every((g) => !g.lines)).toBe(true);
    expect((await match(t))?.doc.also).toBeUndefined();
  });

  test("asks nothing for the series of the lower tiers", async () => {
    const t = await store([0, 0], "C");
    const asked = opendota();
    expect(await settle(t.action(internal.opendota.enrich, {}))).toEqual({
      series: 0,
      filled: 0,
      requests: 0,
    });
    expect(asked).toHaveLength(0);
  });

  test("keeps each parsed map for the performance statistics, at its event's level", async () => {
    const t = await store();
    await t.run(async (ctx) => {
      await ctx.db.insert("tournaments", {
        key: "ps-serie-1",
        doc: {
          id: "ps-serie-1",
          discipline: "dota2",
          name: "BLAST Slam IX",
          short: "BLAST Slam",
          tier: "S",
          organizer: "",
          location: null,
          start: "2026-11-20",
          end: "2026-11-29",
          participantIds: [],
          stages: [],
          provenance: { source: "test", checkedAt: "2026-11-30T00:00:00Z" },
        },
      });
    });
    // As a parsed map has them: each player's lane and the values of every minute.
    const parsed = (matches as unknown as OdMatch[]).map((m) => ({
      ...m,
      players: m.players!.map((p, i) => ({
        ...p,
        lane_role: [1, 2, 3, 1, 3][i % 5],
        gold_t: Array.from({ length: 12 }, (_, k) => k * 400 + i),
        xp_t: Array.from({ length: 12 }, (_, k) => k * 500),
        lh_t: Array.from({ length: 12 }, (_, k) => k * 6),
      })),
    }));
    vi.stubGlobal("fetch", async (url: string) => {
      if (url.includes("/proMatches")) return Response.json(url.includes("less_than") ? [] : PRO);
      if (url.endsWith("/heroes")) return Response.json(heroes);
      const id = Number(url.split("/").at(-1));
      const m = parsed.find((x) => x.match_id === id);
      return m ? Response.json(m) : new Response("not found", { status: 404 });
    });
    await settle(t.action(internal.opendota.enrich, {}));
    const kept = await t.run((ctx) => ctx.db.query("perfMaps").collect());
    expect(kept.map((m) => m.key).sort()).toEqual(["od-9110755125", "od-9111239590"]);
    const map = kept.find((m) => m.key === "od-9110755125")!;
    expect(map).toMatchObject({ game: "dota2", level: 1 });
    expect(map.lines).toHaveLength(10);
    expect(map.lines.every((l) => l.g10 !== undefined && l.role >= 0 && l.role <= 4)).toBe(true);
    // Each side has its five positions.
    for (const side of [0, 1])
      expect(
        map.lines
          .filter((l) => l.side === side)
          .map((l) => l.role)
          .sort((a, b) => a - b),
      ).toEqual([0, 1, 2, 3, 4]);
  });

  test("the next write from PandaScore keeps what OpenDota gave", async () => {
    const t = await store();
    opendota();
    await settle(t.action(internal.opendota.enrich, {}));
    await t.mutation(internal.ingest.put, { matches: [series([0, 0])] });
    const row = await match(t);
    expect(row?.doc.games[0]?.lines).toHaveLength(10);
    expect(row?.doc.games[0]?.ref).toBe("9110755125");
    expect(row?.doc.also).toEqual(["OpenDota"]);
  });
});
