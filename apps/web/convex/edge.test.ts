/// <reference types="vite/client" />
import { eventsSince, matchesSince, recentWindow } from "@bearing/domain/freshness";
import { convexTest } from "convex-test";
import { afterEach, describe, expect, test, vi } from "vite-plus/test";
import { api, internal } from "./_generated/api";
import { type WorldSnapshot, boardless, shareOut } from "./edge";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const NOW = Date.UTC(2026, 10, 28, 12);
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

afterEach(() => {
  vi.useRealTimers();
});

const tournament = (id: string, end: string, participantIds: string[]) => ({
  id,
  discipline: "cs2" as const,
  name: `Event ${id}`,
  short: id,
  tier: "S" as const,
  organizer: "",
  location: null,
  start: end,
  end,
  participantIds,
  stages: [
    {
      id: `${id}-s`,
      name: "Main",
      format: "rounds" as const,
      start: end,
      end,
      explainer: "",
      rounds: [],
    },
  ],
  provenance: { source: "test", checkedAt: "2026-11-28T00:00:00Z" },
});

const team = (id: string) => ({
  kind: "team" as const,
  id,
  discipline: "cs2" as const,
  name: id,
  short: id.toUpperCase(),
  region: "",
});

const player = (id: string) => ({
  kind: "player" as const,
  id,
  discipline: "cs2" as const,
  handle: id,
  country: "",
});

const match = (id: string, at: number, status: "scheduled" | "live" | "finished") => ({
  id,
  tournamentId: "open",
  stageId: "open-s",
  roundId: "",
  scheduledAt: new Date(at).toISOString(),
  bestOf: 3,
  status,
  sides: [{ competitorId: "a" }, { competitorId: "b" }],
  games: [],
});

/** A store on real data with an event over, one under way, their teams, and matches around now. */
async function store() {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  const t = convexTest(schema, modules);
  await t.run(async (ctx) => {
    await ctx.db.insert("source", { kind: "live", loadedAt: NOW, generation: 1, loading: false });
  });
  await t.mutation(internal.ingest.put, {
    tournament: tournament("over", "2026-11-20", ["a", "c"]),
  });
  await t.mutation(internal.ingest.put, {
    tournament: tournament("open", "2026-12-05", ["a", "b"]),
  });
  await t.mutation(internal.ingest.put, { tournament: tournament("old", "2019-05-01", ["d"]) });
  await t.mutation(internal.ingest.put, {
    competitors: [team("a"), team("b"), team("c"), team("d"), player("p1"), player("p2")],
    stints: [
      { id: "a-p1", playerId: "p1", teamId: "a", role: "" },
      { id: "b-p2", playerId: "p2", teamId: "b", role: "" },
      { id: "b-p1", playerId: "p1", teamId: "b", role: "", to: "2025-01-01" },
    ],
  });
  await t.mutation(internal.ingest.put, {
    matches: [
      match("long-ago", NOW - 90 * DAY, "finished"),
      match("weeks-ago", NOW - 20 * DAY, "finished"),
      match("this-morning", NOW - 3 * HOUR, "finished"),
      match("earlier", NOW - 10 * HOUR, "finished"),
      match("on-now", NOW - HOUR, "live"),
      match("soon", NOW + 20 * 60_000, "scheduled"),
      match("tonight", NOW + 6 * HOUR, "scheduled"),
      match("next-month", NOW + 40 * DAY, "scheduled"),
    ],
  });
  return t;
}

const ids = (items: { id: string }[]) => items.map((x) => x.id).sort();

describe("the snapshot the edge keeps", () => {
  test("says what the frame and the settled matches say", async () => {
    const t = await store();
    const response = await t.fetch("/world.json");
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const snapshot = (await response.json()) as WorldSnapshot;
    expect(snapshot.generatedAt).toBe(NOW);
    expect(Number(response.headers.get("X-Generated-At"))).toBe(NOW);

    const frame = await t.query(api.world.frame, { since: eventsSince(NOW) });
    const settled = await t.query(api.world.settled, { since: matchesSince(NOW) });
    expect(snapshot.frame.ready).toBe(true);
    expect(snapshot.frame.clock).toBeNull();
    expect(ids(snapshot.frame.tournaments)).toEqual(ids(frame.tournaments));
    expect(ids(snapshot.frame.tournaments)).toEqual(["open", "over"]);
    expect(ids(snapshot.frame.competitors)).toEqual(ids(frame.competitors));
    expect(ids(snapshot.frame.competitors)).toEqual(["a", "b", "c", "p1", "p2"]);
    expect(ids(snapshot.frame.stints)).toEqual(ids(frame.stints));
    expect(snapshot.settled.map((m) => m.id)).toEqual(settled.map((m) => m.id));
    expect(ids(snapshot.settled)).toEqual(
      ["earlier", "next-month", "soon", "this-morning", "tonight", "weeks-ago"].sort(),
    );
  });

  test("is not given while the store is being loaded", async () => {
    const t = await store();
    await t.run(async (ctx) => {
      const source = await ctx.db.query("source").first();
      await ctx.db.patch("source", source!._id, { loading: true });
    });
    const response = await t.fetch("/world.json");
    expect(response.status).toBe(503);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  test("on the sample, is the sample whole, with its clock", async () => {
    vi.useFakeTimers();
    const t = convexTest(schema, modules);
    await t.mutation(internal.sample.reset, {});
    await t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(2400));
    const snapshot = (await (await t.fetch("/world.json")).json()) as WorldSnapshot;
    expect(snapshot.frame.clock).not.toBeNull();
    expect(snapshot.frame.tournaments.length).toBeGreaterThan(5);
    expect(snapshot.settled.length).toBeGreaterThan(50);
    expect(snapshot.settled.every((m) => m.status !== "live")).toBe(true);
  });
});

describe("finished games of chess in the snapshot", () => {
  type Settled = WorldSnapshot["settled"];
  const game = (id: string, discipline: string, at: number, status = "finished") =>
    ({
      id,
      tournamentId: discipline,
      scheduledAt: new Date(at).toISOString(),
      status,
      stream: { label: "Lichess", url: `https://lichess.org/${id}` },
      games: [
        {
          status,
          label: "Board 1",
          detail: "B90 Sicilian · 40 moves",
          chess: { fen: "8/8/8/8/8/8/8/8 w - - 0 1", move: 40 },
        },
      ],
    }) as unknown as Settled[number];
  const events = [
    { id: "chess", discipline: "chess" },
    { id: "cs2", discipline: "cs2" },
  ];

  test("lose their last position and their board's broadcast once two days are past", () => {
    const [old, fresh, live, team] = boardless(
      [
        game("old", "chess", NOW - 3 * DAY),
        game("fresh", "chess", NOW - DAY),
        game("live", "chess", NOW - 3 * DAY, "live"),
        game("team", "cs2", NOW - 3 * DAY),
      ],
      events,
      NOW,
    );
    expect(old!.stream).toBeUndefined();
    expect(old!.games[0]!.chess).toBeUndefined();
    expect(old!.games[0]!.detail).toBe("B90 Sicilian · 40 moves");
    for (const kept of [fresh, live, team]) {
      expect(kept!.stream).toBeDefined();
      expect(kept!.games[0]!.chess).toBeDefined();
    }
  });
});

describe("the live window beside the live matches", () => {
  test("has what is over since this morning and what is about to begin, and nothing else", async () => {
    const t = await store();
    const around = await t.query(api.world.recent, recentWindow(NOW));
    expect(ids(around)).toEqual(["soon", "this-morning"]);
    // Those being played are `live`'s.
    expect(ids(await t.query(api.world.live, {}))).toEqual(["on-now"]);
  });

  test("never reaches further than a day, whatever it is asked", async () => {
    const t = await store();
    const around = await t.query(api.world.recent, { from: 0, to: NOW + HOUR });
    expect(ids(around)).toEqual(["earlier", "soon", "this-morning"]);
  });
});

describe("the people's shares", () => {
  test("each key always goes to the same share, and the shares are in order", () => {
    const keys = Array.from({ length: 200 }, (_, i) => `team-${i}`);
    const once = shareOut(keys);
    const again = shareOut([...keys].reverse().concat(keys.slice(0, 20)));
    expect(again).toEqual(once);
    expect(once.flat().sort()).toEqual([...keys].sort());
    for (const share of once) expect(share).toEqual([...share].sort());
    expect(once.length).toBeGreaterThan(1);
  });

  test("a new key leaves the shares it does not go to as they were", () => {
    const keys = Array.from({ length: 200 }, (_, i) => `team-${i}`);
    const before = shareOut(keys);
    const after = shareOut([...keys, "newcomer"]);
    const changed = after.filter((share, i) => JSON.stringify(share) !== JSON.stringify(before[i]));
    expect(changed).toHaveLength(1);
  });
});
