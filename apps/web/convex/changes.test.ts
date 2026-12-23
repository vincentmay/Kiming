/// <reference types="vite/client" />
import { type WorldPart, withChanges } from "@bearing/domain/freshness";
import { convexTest } from "convex-test";
import { afterEach, describe, expect, test, vi } from "vite-plus/test";
import { internal } from "./_generated/api";
import { deleteShown } from "./lib/store/changes";
import type { WorldSnapshot } from "./lib/world/snapshot";
import schema from "./schema";
import { DAY, MINUTE } from "@bearing/domain/days";

const modules = import.meta.glob("./**/*.ts");
const sources = import.meta.glob<string>("./*.ts", {
  query: "?raw",
  import: "default",
  eager: true,
});
const NOW = Date.UTC(2026, 10, 28, 0, 5);
/** Teams, and players, the test's store may have: more than it has at first. */
const PEOPLE = 25;

afterEach(() => {
  vi.useRealTimers();
});

/** The same numbers every run. */
function dice(seed: number) {
  let s = seed;
  return (n: number) => {
    s = (s * 48271) % 2147483647;
    return s % n;
  };
}

const day = (offset: number) => new Date(NOW + offset * DAY).toISOString().slice(0, 10);

const event = (id: string, end: string, participantIds: string[], tier: "S" | "C", name = id) => ({
  id,
  discipline: "cs2" as const,
  name,
  short: id,
  tier,
  organizer: "",
  location: null,
  start: end,
  end,
  participantIds,
  stages: [],
  provenance: { source: "test", checkedAt: "2026-11-28T00:00:00Z" },
});

const team = (id: string, name = id) => ({
  kind: "team" as const,
  id,
  discipline: "cs2" as const,
  name,
  short: id.toUpperCase(),
  region: "",
});

const player = (id: string, handle = id) => ({
  kind: "player" as const,
  id,
  discipline: "cs2" as const,
  handle,
  country: "",
});

const match = (id: string, at: number, status: "scheduled" | "live" | "finished", moves = 0) => ({
  id,
  tournamentId: "e0",
  stageId: "s",
  roundId: "",
  scheduledAt: new Date(at).toISOString(),
  bestOf: 3,
  status,
  sides: [{ competitorId: "t0" }, { competitorId: "t1" }],
  games: [{ status, label: "Map 1", moves: Array.from({ length: moves }, () => "e4") }],
});

/** A snapshot in one order, so that two of them can be compared. */
function sorted({ frame, settled }: Pick<WorldSnapshot, "frame" | "settled">) {
  const order = <T extends { id: string }>(items: T[]) =>
    [...items].sort((a, b) => (a.id < b.id ? -1 : 1));
  return {
    ...frame,
    tournaments: order(frame.tournaments),
    competitors: order(frame.competitors),
    stints: order(frame.stints),
    settled: order(settled),
  };
}

async function store() {
  vi.useFakeTimers();
  vi.setSystemTime(NOW - DAY);
  const t = convexTest(schema, modules);
  await t.run(async (ctx) => {
    await ctx.db.insert("source", {
      kind: "live",
      loadedAt: NOW - 9 * DAY,
      generation: 1,
      loading: false,
    });
  });
  return t;
}

const whole = async (t: Awaited<ReturnType<typeof store>>) =>
  (await (await t.fetch("/world.json")).json()) as WorldSnapshot;

describe("a snapshot and what changed since", () => {
  test("say what one put together whole says, whatever changed in between", async () => {
    const roll = dice(7);
    const t = await store();
    const pick = <T>(items: T[]) => items[roll(items.length)]!;
    const some = (prefix: string, of: number) => `${prefix}${roll(of)}`;
    const sides = () =>
      Array.from({ length: 1 + roll(5) }, () => some(pick(["t", "t", "p"]), PEOPLE));

    /** One write as a source makes it: of anything, to anything, more than once. */
    const write = async () => {
      const now = Date.now();
      switch (roll(6)) {
        case 0:
          return t.mutation(internal.ingest.put, {
            tournament: event(
              some("e", 6),
              // Under way, over, just out of the weeks read, or long over.
              pick([day(3), day(-10), day(-59), day(-61), "2019-05-01"]),
              [...new Set(sides())],
              pick(["S", "S", "S", "C"]),
              some("name", 3),
            ),
          });
        case 1:
          return t.mutation(internal.ingest.put, {
            competitors: [team(some("t", PEOPLE), some("name", 3)), player(some("p", PEOPLE))],
          });
        case 2: {
          const [teamId, playerId] = [some("t", PEOPLE), some("p", PEOPLE)];
          return t.mutation(internal.ingest.put, {
            // Whom a source names on a team may be in the store long since, or not yet.
            ...(roll(3) ? {} : { competitors: [player(playerId, some("handle", 3))] }),
            stints: [
              {
                id: `${teamId}-${playerId}`,
                playerId,
                teamId,
                role: "",
                ...(roll(3) ? {} : { to: "2026-01-01" }),
              },
            ],
          });
        }
        case 3:
        case 4: {
          const fresh = match(
            some("m", 20),
            now + pick([-90 * DAY, -44 * DAY, -20 * DAY, -60 * MINUTE, 60 * MINUTE, 9 * DAY]),
            pick(["scheduled", "live", "finished"]),
            roll(3),
          );
          return t.mutation(internal.ingest.put, { matches: [fresh], minor: roll(5) === 0 });
        }
        default:
          return t.run(async (ctx) => {
            const row = await ctx.db
              .query("matches")
              .withIndex("by_key", (q) => q.eq("key", some("m", 20)))
              .first();
            if (row) await deleteShown(ctx, "matches", row);
          });
      }
    };

    for (let i = 0; i < 50; i++) await write();
    vi.setSystemTime(NOW);
    const first = await whole(t);
    expect(first.changes).toEqual([]);
    expect(first.frame.tournaments.length).toBeGreaterThan(0);

    const parts: WorldPart[] = [];
    let since = first.generatedAt;
    let noted = 0;
    for (let step = 0; step < 40; step++) {
      vi.advanceTimersByTime(5 * MINUTE);
      for (let i = roll(6); i > 0; i--) await write();
      vi.advanceTimersByTime(1000);
      const response = await t.fetch(`/world.json?since=${since}`);
      expect(response.headers.get("X-Since")).toBe(String(since));
      const part = (await response.json()) as WorldPart;
      parts.push(part);
      noted += part.matches.length + part.tournaments.length + part.stints.length;
      since = part.at;
      expect(Number(response.headers.get("X-Generated-At"))).toBe(since);

      const now = sorted(await whole(t));
      expect(sorted(withChanges(first, parts))).toEqual(now);
      // All that changed since the whole, read as one part, says the same.
      const joined = await t.fetch(`/world.json?since=${first.generatedAt}`);
      expect(sorted(withChanges(first, [(await joined.json()) as WorldPart]))).toEqual(now);
    }
    expect(noted).toBeGreaterThan(20);
  }, 60_000);

  test("a team that arrives after its event brings its players, and a player's coming and going shows", async () => {
    const t = await store();
    const put = (args: Record<string, unknown>) => t.mutation(internal.ingest.put, args);
    const stint = (teamId: string, playerId: string, to?: string) => ({
      stints: [{ id: `${teamId}-${playerId}`, playerId, teamId, role: "", ...(to && { to }) }],
    });
    await put({ competitors: [team("t0"), player("p1"), player("p2")] });
    await put({ tournament: event("e0", day(3), ["t0", "t1"], "S"), ...stint("t1", "p1") });
    vi.setSystemTime(NOW);
    const first = await whole(t);
    const parts: WorldPart[] = [];
    const people = async () => {
      const since = parts.at(-1)?.at ?? first.generatedAt;
      vi.advanceTimersByTime(5 * MINUTE);
      parts.push((await (await t.fetch(`/world.json?since=${since}`)).json()) as WorldPart);
      const now = sorted(withChanges(first, parts));
      expect(now).toEqual(sorted(await whole(t)));
      return now.competitors.map((c) => c.id);
    };
    expect(await people()).toEqual(["t0"]);
    await put({ competitors: [team("t1")] });
    expect(await people()).toEqual(["p1", "t0", "t1"]);
    await put(stint("t0", "p2"));
    expect(await people()).toEqual(["p1", "p2", "t0", "t1"]);
    await put(stint("t0", "p2", "2026-11-28"));
    expect(await people()).toEqual(["p1", "t0", "t1"]);
  });

  test("a game is offered from its first team on", async () => {
    const t = await store();
    vi.setSystemTime(NOW);
    await t.mutation(internal.ingest.games, {});
    const first = await whole(t);
    expect(first.frame.known).toEqual([]);
    vi.advanceTimersByTime(5 * MINUTE);
    await t.mutation(internal.ingest.put, { competitors: [team("t1")] });
    const part = (await (
      await t.fetch(`/world.json?since=${first.generatedAt + MINUTE}`)
    ).json()) as WorldPart;
    expect(withChanges(first, [part]).frame.known).toEqual(["cs2"]);
  });

  test("only what a list shows of a match counts as a change", async () => {
    const t = await store();
    vi.setSystemTime(NOW);
    const played = match("m", NOW - DAY, "finished", 3);
    await t.mutation(internal.ingest.put, { matches: [played] });
    vi.advanceTimersByTime(5 * MINUTE);
    const since = Date.now();
    const game = played.games[0]!;
    const longer = { ...played, games: [{ ...game, moves: ["d4", "d5", "c4", "e6"] }] };
    await t.mutation(internal.ingest.put, { matches: [longer] });
    const part = async () =>
      (await (await t.fetch(`/world.json?since=${since}`)).json()) as WorldPart;
    expect((await part()).matches).toEqual([]);
    const named = { ...played, games: [{ ...game, detail: "Mirage" }] };
    await t.mutation(internal.ingest.put, { matches: [named] });
    expect((await part()).matches.map((m) => m.games[0]!.detail)).toEqual(["Mirage"]);
  });

  test("the whole is given where the changes do not reach", async () => {
    const t = await store();
    vi.setSystemTime(NOW);
    const asked = async (since: number) =>
      (await t.fetch(`/world.json?since=${since}`)).headers.has("X-Since");
    expect(await asked(NOW - 60 * MINUTE)).toBe(true);
    expect(await asked(NOW - 25 * 60 * MINUTE)).toBe(false);
    // The store was loaded afresh in between.
    await t.run(async (ctx) => {
      const source = await ctx.db.query("source").first();
      await ctx.db.patch("source", source!._id, { loadedAt: NOW - 30 * MINUTE });
    });
    expect(await asked(NOW - 60 * MINUTE)).toBe(false);
  });

  test("notes are let go once no snapshot asks for them", async () => {
    const t = await store();
    await t.mutation(internal.ingest.put, { competitors: [team("t1")] });
    vi.setSystemTime(NOW + 2 * DAY);
    await t.mutation(internal.ingest.put, { competitors: [team("t2")] });
    await t.mutation(internal.changes.forget, {});
    const left = await t.run((ctx) => ctx.db.query("changes").collect());
    expect(left.map((n) => n.key)).toEqual(["t2"]);
  });
});

describe("the tables the snapshot is made of", () => {
  // A write that is not noted is not seen until the next day, and nothing else would tell.
  test("are written only through the writers that note the change", () => {
    const direct =
      /ctx\.db\s*\.(insert|patch|replace|delete)\(\s*"(matches|tournaments|competitors|stints|organizations|rankings|disciplines)"/;
    const past = Object.entries(sources)
      // The sample is always read whole.
      .filter(([path]) => !path.endsWith(".test.ts") && path !== "./sample.ts")
      .filter(([, text]) => direct.test(text))
      .map(([path]) => path);
    expect(Object.keys(sources).length).toBeGreaterThan(50);
    expect(past).toEqual([]);
  });
});
