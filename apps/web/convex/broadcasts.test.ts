/// <reference types="vite/client" />
import type { Match, Recording, Tournament } from "@bearing/domain";
import { convexTest } from "convex-test";
import { describe, expect, test } from "vite-plus/test";
import { api, internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const NOW = Date.parse("2026-11-21T17:00:00Z");

async function live() {
  const t = convexTest(schema, modules);
  await t.run(async (ctx) => {
    await ctx.db.insert("source", { kind: "live", loadedAt: NOW, generation: 1, loading: false });
  });
  return t;
}

const vod = (lang: string, start: number): Recording => ({
  url: `https://www.youtube.com/watch?v=video${lang}&t=${start}s`,
  platform: "youtube",
  id: `video${lang}`,
  startSeconds: start,
  language: lang,
});

/** A finished League series, with every broadcast PandaScore lists. */
const series: Match = {
  id: "ps-match-5",
  tournamentId: "ps-serie-1",
  stageId: "ps-stage-1",
  roundId: "",
  scheduledAt: "2026-11-21T12:00:00Z",
  bestOf: 3,
  status: "finished",
  sides: [{ competitorId: "ps-team-1" }, { competitorId: "ps-team-2" }],
  games: [
    { label: "Game 1", status: "finished", winner: 0 },
    { label: "Game 2", status: "finished", winner: 0 },
  ],
  stream: { label: "Twitch", url: "https://www.twitch.tv/riotgames" },
  streams: [
    {
      url: "https://www.twitch.tv/riotgames",
      label: "riotgames",
      platform: "twitch",
      language: "en",
      official: true,
      main: true,
    },
    { url: "https://www.twitch.tv/caedrel", label: "caedrel", platform: "twitch", language: "en" },
  ],
};

const event: Tournament = {
  id: "ps-serie-1",
  discipline: "lol",
  name: "Worlds 2026",
  short: "Worlds",
  tier: "S",
  organizer: "",
  location: null,
  start: "2026-11-01",
  end: "2026-11-30",
  participantIds: [],
  stages: [],
  provenance: { source: "PandaScore", checkedAt: "2026-11-21T12:00:00Z" },
};

const docOf = (t: Awaited<ReturnType<typeof live>>, key: string) =>
  t.run(async (ctx) => {
    const row = await ctx.db
      .query("matches")
      .withIndex("by_key", (q) => q.eq("key", key))
      .first();
    return row?.doc;
  });

describe("broadcasts and recordings in the store", () => {
  test("recordings are written once, to the games without any", async () => {
    const t = await live();
    await t.mutation(internal.ingest.put, { tournament: event, matches: [series] });
    const games = [
      { index: 0, vods: [vod("en-US", 1)] },
      { index: 1, vods: [vod("en-US", 2855)] },
    ];
    await t.mutation(internal.lolesports.recordings, { key: series.id, games });
    const doc = await docOf(t, series.id);
    expect(doc?.games.map((g) => g.vods?.[0]?.startSeconds)).toEqual([1, 2855]);
    // Asked again with others, what is there stays.
    await t.mutation(internal.lolesports.recordings, {
      key: series.id,
      games: [{ index: 0, vods: [vod("de-DE", 2077)] }],
    });
    expect((await docOf(t, series.id))?.games[0]?.vods?.[0]?.language).toBe("en-US");
  });

  test("the match written again by its source keeps the recordings another source found", async () => {
    const t = await live();
    await t.mutation(internal.ingest.put, { tournament: event, matches: [series] });
    await t.mutation(internal.lolesports.recordings, {
      key: series.id,
      games: [{ index: 0, vods: [vod("en-US", 1)] }],
    });
    await t.mutation(internal.ingest.put, {
      tournament: event,
      matches: [{ ...series, games: series.games.map((g) => ({ ...g, detail: "again" })) }],
    });
    const doc = await docOf(t, series.id);
    expect(doc?.games[0]?.detail).toBe("again");
    expect(doc?.games[0]?.vods).toEqual([vod("en-US", 1)]);
    expect(doc?.streams).toHaveLength(2);
  });

  test("lists carry the main broadcast only; the page about the match gets them all", async () => {
    const t = await live();
    await t.mutation(internal.ingest.put, { tournament: event, matches: [series] });
    await t.mutation(internal.lolesports.recordings, {
      key: series.id,
      games: [{ index: 0, vods: [vod("en-US", 1)] }],
    });
    const listed = (await t.query(api.world.settled, { since: Date.UTC(2026, 10, 1) })).find(
      (m) => m.id === series.id,
    );
    expect(listed?.stream?.url).toBe("https://www.twitch.tv/riotgames");
    expect(listed?.streams).toBeUndefined();
    expect(listed?.games[0]?.vods).toBeUndefined();
    const [whole] = await t.query(api.world.detail, { ids: [series.id] });
    expect(whole?.streams).toHaveLength(2);
    expect(whole?.games[0]?.vods).toHaveLength(1);
  });

  test("a match being played sends its main broadcast with every point, not all of them", async () => {
    const t = await live();
    const playing: Match = {
      ...series,
      id: "ps-match-6",
      status: "live",
      games: [{ label: "Game 1", status: "live" }],
    };
    await t.mutation(internal.ingest.put, { tournament: event, matches: [playing] });
    const [now] = await t.query(api.world.live, {});
    expect(now?.stream?.url).toBe("https://www.twitch.tv/riotgames");
    expect(now && "streams" in now).toBe(false);
  });

  test("start.gg's recording of a set goes to the first game of the match Kiming has", async () => {
    const t = await live();
    await t.mutation(internal.ingest.put, { tournament: event, matches: [series] });
    const recording = {
      url: "https://www.youtube.com/watch?v=abcdefgh",
      platform: "youtube" as const,
    };
    const fills = [{ key: series.id, games: [], vod: recording }];
    const digest = { key: "sgg:1:fill", hash: "a" };
    expect(await t.mutation(internal.startgg.scores, { fills, digest })).toBe(1);
    expect(await t.mutation(internal.startgg.scores, { fills, digest })).toBe(0);
    const doc = await docOf(t, series.id);
    expect(doc?.games[0]?.vods).toEqual([recording]);
    expect(doc?.games[1]?.vods).toBeUndefined();
  });
});
