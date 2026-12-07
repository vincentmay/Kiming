/// <reference types="vite/client" />
import type { Match, Tournament } from "@bearing/domain";
import { convexTest } from "convex-test";
import { describe, expect, test } from "vite-plus/test";
import { internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");

/** A finished best-of-three of PandaScore's: who won each map, and nothing else. */
const series: Match = {
  id: "ps-match-1",
  tournamentId: "ps-serie-1",
  stageId: "ps-stage-1",
  roundId: "ps-stage-1-r1",
  scheduledAt: "2026-11-25T08:00:00Z",
  bestOf: 3,
  status: "finished",
  sides: [{ competitorId: "ps-team-1" }, { competitorId: "ps-team-2" }],
  games: [
    { label: "Map 1", status: "finished", winner: 1 },
    { label: "Map 2", status: "finished", winner: 1 },
  ],
};

const event: Tournament = {
  id: "ps-serie-1",
  discipline: "cs2",
  name: "PGL Major Singapore 2026",
  short: "PGL Major",
  tier: "S",
  organizer: "",
  location: null,
  start: "2026-11-24",
  end: "2026-12-13",
  participantIds: ["ps-team-1", "ps-team-2"],
  stages: [
    {
      id: "ps-stage-1",
      name: "Stage 1",
      format: "rounds",
      start: "2026-11-24",
      end: "2026-11-27",
      explainer: "",
      rounds: [{ id: "ps-stage-1-r1", name: "Round", short: "R", matchIds: ["ps-match-1"] }],
    },
  ],
  provenance: { source: "PandaScore", checkedAt: "2026-11-25T12:00:00Z" },
};

const fill = {
  id: "ps-match-1",
  games: [
    { index: 0, label: "Dust II", scores: [11, 13], winner: 1 },
    { index: 1, label: "Cache", scores: [9, 13], winner: 1 },
  ],
};

async function stored() {
  const t = convexTest(schema, modules);
  await t.mutation(internal.ingest.put, {
    tournament: event,
    // As PandaScore's sync names a Major apart when it hands it over (`pandascore.store`).
    digest: {
      key: `major:${event.id}`,
      hash: JSON.stringify({ name: event.name, start: event.start, end: event.end }),
    },
    competitors: [
      {
        kind: "team",
        id: "ps-team-1",
        discipline: "cs2",
        name: "Imperial",
        short: "IMP",
        region: "",
      },
      {
        kind: "team",
        id: "ps-team-2",
        discipline: "cs2",
        name: "FlyQuest",
        short: "FLY",
        region: "",
      },
    ],
    matches: [series],
  });
  const read = () =>
    t.run(async (ctx) => {
      const row = await ctx.db
        .query("matches")
        .withIndex("by_key", (q) => q.eq("key", series.id))
        .unique();
      return row!.doc;
    });
  return { t, read };
}

describe("the maps of a Major, from Wikipedia", () => {
  test("the job reads the event's matches by key, with their teams' names", async () => {
    const { t } = await stored();
    const events = await t.query(internal.wikipedia.events, {});
    expect(events).toEqual([
      {
        key: "ps-serie-1",
        name: "PGL Major Singapore 2026",
        start: "2026-11-24",
        end: "2026-12-13",
      },
    ]);
    const matches = await t.query(internal.wikipedia.stored, { key: "ps-serie-1" });
    expect(matches[0]!.sides).toEqual([
      { name: "Imperial", short: "IMP" },
      { name: "FlyQuest", short: "FLY" },
    ]);
  });

  test("each map gets its name and score, and the match credits Wikipedia", async () => {
    const { t, read } = await stored();
    await t.mutation(internal.wikipedia.apply, {
      fills: [fill],
      digest: { key: "wikipedia:ps-serie-1:plan", hash: "a" },
    });
    const doc = await read();
    expect(doc.games.map((g) => [g.label, g.scores])).toEqual([
      ["Dust II", [11, 13]],
      ["Cache", [9, 13]],
    ]);
    expect(doc.also).toEqual(["Wikipedia"]);
    const digests = Object.fromEntries(
      (await t.query(internal.ingest.digestList, { scope: "wikipedia" })).map((d) => [
        d.key,
        d.hash,
      ]),
    );
    expect(digests).toEqual({ "wikipedia:ps-serie-1:plan": "a" });
  });

  test("what another source filled in differently stays, and so does a different winner", async () => {
    const { t, read } = await stored();
    await t.mutation(internal.ingest.put, {
      matches: [
        {
          ...series,
          games: [
            { label: "Mirage", status: "finished", winner: 1, scores: [10, 13] },
            { label: "Map 2", status: "finished", winner: 0 },
          ],
        },
      ],
    });
    await t.mutation(internal.wikipedia.apply, {
      fills: [fill],
      digest: { key: "wikipedia:ps-serie-1:plan", hash: "a" },
    });
    const doc = await read();
    expect(doc.games.map((g) => [g.label, g.scores])).toEqual([
      ["Mirage", [10, 13]],
      ["Map 2", undefined],
    ]);
    expect(doc.also).toBeUndefined();
  });

  test("PandaScore writing the match again keeps the maps' names and the credit", async () => {
    const { t, read } = await stored();
    await t.mutation(internal.wikipedia.apply, {
      fills: [fill],
      digest: { key: "wikipedia:ps-serie-1:plan", hash: "a" },
    });
    await t.mutation(internal.ingest.put, {
      matches: [{ ...series, stream: { label: "Twitch", url: "https://www.twitch.tv/pgl" } }],
    });
    const doc = await read();
    expect(doc.stream?.label).toBe("Twitch");
    expect(doc.games.map((g) => g.label)).toEqual(["Dust II", "Cache"]);
    expect(doc.also).toEqual(["Wikipedia"]);
  });
});
