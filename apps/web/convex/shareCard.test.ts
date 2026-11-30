/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vite-plus/test";
import { internal } from "./_generated/api";
import schema from "./schema";
import { type ShareCard, LOOK, compareIds, fingerprint, picturesOf, rankingIds } from "./shareCard";

const modules = import.meta.glob("./**/*.ts");

const NOW = Date.parse("2026-11-30T10:00:00Z");
const LOL = {
  id: "lol" as const,
  name: "League of Legends",
  short: "LoL",
  competitor: "team" as const,
  unit: { one: "game", many: "games" },
  palette: { accent: "#c8aa6e", glow: "#0ac8b9", deep: "#071318" },
};
const team = (id: string, name: string, short: string, image?: string) => ({
  kind: "team" as const,
  id,
  discipline: "lol" as const,
  name,
  short,
  region: "",
  country: "KR",
  colors: { primary: "#e2012d", secondary: "#121212" },
  ...(image ? { image } : {}),
});
const player = (id: string, handle: string, role: string) => ({
  kind: "player" as const,
  id,
  discipline: "lol" as const,
  handle,
  country: "KR",
  role,
});

/** A small store: T1 and Gen.G, T1's line-up, Kiming's ratings, and their next match. */
async function store() {
  const t = convexTest(schema, modules);
  await t.run(async (ctx) => {
    await ctx.db.insert("source", { kind: "live", loadedAt: 0, generation: 1, loading: false });
    await ctx.db.insert("disciplines", { doc: LOL });
    const competitors = [
      team("t1", "T1", "T1", "https://example.test/t1.png"),
      team("geng", "Gen.G", "GEN", "https://example.test/geng.png"),
      {
        ...player("faker", "Faker", "Mid"),
        name: "Lee Sang-hyeok",
        image: "https://example.test/faker.png",
      },
      player("oner", "Oner", "Jungle"),
      player("doran", "Doran", "Top"),
      player("coach", "Tom", "Head Coach"),
    ];
    for (const c of competitors) await ctx.db.insert("competitors", { key: c.id, doc: c });
    for (const [p, role] of [
      ["faker", "Mid"],
      ["oner", "Jungle"],
      ["doran", "Top"],
      ["coach", "Head Coach"],
    ] as const)
      await ctx.db.insert("stints", {
        key: `t1|${p}`,
        doc: { id: `t1|${p}`, playerId: p, teamId: "t1", role },
      });
    // An old stint does not make a player one of the team now.
    await ctx.db.insert("stints", {
      key: "t1|old",
      doc: { id: "t1|old", playerId: "geng", teamId: "t1", role: "Mid", to: "2024-01-01" },
    });
    for (const [id, name, rank, rating] of [
      ["t1", "T1", 4, 2074],
      ["geng", "Gen.G", 1, 2151],
    ] as const)
      await ctx.db.insert("ratings", {
        team: id,
        game: "lol",
        name,
        rating,
        deviation: 50,
        volatility: 0,
        series: 100,
        lastPlayed: NOW - 86_400_000,
        rank,
        league: "ps-league-293",
      });
    await ctx.db.insert("leagues", { key: "ps-league-293", game: "lol", name: "LCK" });
    await ctx.db.insert("ratingSeasons", {
      team: "t1",
      game: "lol",
      season: "2026",
      through: NOW,
      played: 68,
      won: 44,
      expected: 40,
      variance: 12,
      schedule: 68 * 1900,
    });
    const at = "2026-12-05T08:00:00Z";
    await ctx.db.insert("tournaments", {
      key: "lck",
      end: "2026-12-20",
      doc: {
        id: "lck",
        discipline: "lol",
        name: "LCK Cup 2027",
        short: "LCK Cup",
        tier: "S",
        organizer: "LCK",
        location: null,
        start: "2026-12-01",
        end: "2026-12-20",
        participantIds: ["t1", "geng"],
        stages: [
          {
            id: "s1",
            name: "Groups",
            format: "round-robin",
            start: "2026-12-01",
            end: "2026-12-20",
            explainer: "",
            rounds: [{ id: "r1", name: "Round 1", short: "R1", matchIds: ["m1"] }],
          },
        ],
        provenance: { source: "test", checkedAt: "2026-11-30" },
      },
    });
    await ctx.db.insert("matches", {
      key: "m1",
      live: false,
      at: Date.parse(at),
      doc: {
        id: "m1",
        tournamentId: "lck",
        stageId: "s1",
        roundId: "r1",
        scheduledAt: at,
        bestOf: 3,
        status: "scheduled",
        sides: [{ competitorId: "geng" }, { competitorId: "t1" }],
        games: [{ label: "Game 1", status: "scheduled" }],
      },
    });
  });
  return t;
}

async function card(
  t: Awaited<ReturnType<typeof store>>,
  kind: ShareCard["kind"],
  id: string,
): Promise<{ card: ShareCard; hash: string } | null> {
  return (await t.query(internal.share.card, { kind, id, now: NOW })) as {
    card: ShareCard;
    hash: string;
  } | null;
}

describe("a team's card", () => {
  test("says its league, its place, its next match, its year and its line-up", async () => {
    const t = await store();
    const found = (await card(t, "team", "t1"))!.card;
    expect(found.eyebrow).toBe("League of Legends · LCK");
    expect(found.facts).toEqual([
      { value: "#4", label: "Kiming rating" },
      { value: "Gen.G", label: "Next · Sat 5 Dec" },
      { value: "44–24", label: "Series in 2026" },
    ]);
    // In the order of the positions, staff left out, and nobody who has left.
    expect(found.sub).toBe("Doran · Oner · Faker");
    expect(found.description).toContain("#4 in Kiming's League of Legends rating");
    expect(found.description).toContain("Next: Gen.G, Sat 5 Dec, 08:00 UTC");
    expect(found.alt).toBe("T1, League of Legends: #4 in Kiming's rating, next vs Gen.G");
    expect(found.type).toBeUndefined();
  });

  test("leaves out what the store does not know", async () => {
    const t = await store();
    const found = (await card(t, "team", "geng"))!.card;
    // No season of Gen.G's is kept, and no line-up: neither is said.
    expect(found.facts!.map((f) => f.label)).toEqual(["Kiming rating", "Next · Sat 5 Dec"]);
    expect(found.sub).toBeUndefined();
  });
});

describe("a player's card", () => {
  test("is a profile with the team, the role and the country", async () => {
    const t = await store();
    const found = (await card(t, "player", "faker"))!.card;
    expect(found.type).toBe("profile");
    expect(found.sub).toBe("Lee Sang-hyeok");
    expect(found.facts).toEqual([
      { value: "T1", label: "Team", image: "https://example.test/t1.png" },
      { value: "Mid", label: "Role" },
      { value: "South Korea", label: "Country" },
    ]);
    expect(picturesOf(found).sort()).toEqual([
      "https://example.test/faker.png",
      "https://example.test/t1.png",
    ]);
  });
});

describe("a comparison's card", () => {
  test("puts the two face to face, with their record where it is known", async () => {
    const t = await store();
    await t.run(async (ctx) => {
      await ctx.db.insert("meetings", {
        key: "geng|t1",
        checkedAt: NOW,
        games: [
          { id: "x1", at: "2026-01-01", event: "", score: [2, 1], winner: 0 },
          { id: "x2", at: "2026-02-01", event: "", score: [2, 0], winner: 0 },
          { id: "x3", at: "2026-03-01", event: "", score: [1, 2], winner: 1 },
        ],
      });
    });
    const found = (await card(t, "compare", "t1~geng"))!.card;
    expect(found.sides!.map((s) => s.name)).toEqual(["T1", "Gen.G"]);
    // Told from T1's side, though the pair is kept the other way round.
    expect(found.score).toEqual(["1", "2"]);
    expect(found.scoreLine).toBe("Head to head, 3 series");
    expect(found.title).toBe("T1 vs Gen.G · Compare");
  });

  test("needs both sides", async () => {
    const t = await store();
    expect(await card(t, "compare", "t1~nobody")).toBeNull();
    expect(await card(t, "compare", "t1~t1")).toBeNull();
  });
});

describe("a ranking's card", () => {
  test("shows Kiming's first places where nobody else keeps one", async () => {
    const t = await store();
    const found = (await card(t, "ranking", "lol"))!.card;
    expect(found.name).toBe("Kiming rating");
    expect(found.podium!.map((p) => [p.rank, p.face.name])).toEqual([
      [1, "Gen.G"],
      [4, "T1"],
    ]);
  });

  test("of one league, says the league", async () => {
    const t = await store();
    const found = (await card(t, "ranking", "lol~ps-league-293"))!.card;
    expect(found.eyebrow).toBe("League of Legends · LCK");
  });
});

describe("the fingerprint", () => {
  test("changes with what a card says, and with how pictures are drawn", async () => {
    const t = await store();
    const one = (await card(t, "team", "t1"))!;
    expect((await card(t, "team", "t1"))!.hash).toBe(one.hash);
    expect(fingerprint({ ...one.card, title: "Other" })).not.toBe(fingerprint(one.card));
    // The look is part of it: a picture drawn the old way (PNG) is never taken for a new one.
    expect(LOOK).toMatch(/jpeg/);
  });
});

describe("drawn ahead", () => {
  test("names followed pages, best teams and the next day's matches; only stale ones are drawn", async () => {
    const t = await store();
    await t.run(async (ctx) => {
      await ctx.db.insert("follows", { user: "u", kind: "player", target: "faker" });
    });
    const wanted = await t.query(internal.share.wanted, { now: NOW });
    expect(wanted).toEqual(
      expect.arrayContaining([
        { kind: "player", id: "faker" },
        { kind: "team", id: "t1" },
        { kind: "team", id: "geng" },
      ]),
    );
    const stale = await t.query(internal.share.stale, { items: wanted, now: NOW });
    expect(stale.map((s) => s.key).sort()).toEqual(wanted.map((w) => `${w.kind}:${w.id}`).sort());
    // Once a picture is kept for what the card says, it is not drawn again.
    const first = stale[0]!;
    await t.run(async (ctx) => {
      const file = await ctx.storage.store(new Blob(["x"], { type: "image/jpeg" }));
      await ctx.db.insert("shareImages", { key: first.key, hash: first.hash, file, at: NOW });
    });
    const again = await t.query(internal.share.stale, { items: wanted, now: NOW });
    expect(again.map((s) => s.key)).not.toContain(first.key);
  });

  test("names nothing on sample data", async () => {
    const t = await store();
    await t.run(async (ctx) => {
      const source = await ctx.db.query("source").first();
      await ctx.db.patch("source", source!._id, { kind: "sample" });
    });
    expect(await t.query(internal.share.wanted, { now: NOW })).toEqual([]);
  });
});

describe("addresses", () => {
  test("of a comparison and a ranking", () => {
    expect(compareIds("a~b")).toEqual({ a: "a", b: "b", org: false });
    expect(compareIds("org~a~b")).toEqual({ a: "a", b: "b", org: true });
    expect(compareIds("a")).toBeNull();
    expect(rankingIds("cs2")).toEqual({ game: "cs2" });
    expect(rankingIds("cs2~official")).toEqual({ game: "cs2", by: "official" });
    expect(rankingIds("cs2~tier:a")).toEqual({ game: "cs2", league: "tier:a" });
    expect(rankingIds("cs2~nonsense")).toEqual({ game: "cs2" });
  });

  test("the backend answers the preview's words, and nothing for an unknown kind", async () => {
    const t = await store();
    const answer = await t.fetch("/share/team/t1.json");
    expect(answer.status).toBe(200);
    const said = (await answer.json()) as Record<string, string>;
    expect(said.title).toBe("T1 · League of Legends");
    expect(said.type).toBe("website");
    expect(said.alt).toContain("#4");
    expect((await t.fetch("/share/player/faker.json").then((r) => r.json())).type).toBe("profile");
    expect((await t.fetch("/share/nothing/t1.json")).status).toBe(404);
  });
});
