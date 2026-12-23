/// <reference types="vite/client" />
import { PAGE_KEPT } from "@bearing/domain/share";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vite-plus/test";
import { internal } from "./_generated/api";
import schema from "./schema";
import type { PageKind } from "./lib/seo/pages";
import { LOOK_AGAIN } from "./lib/seo/ahead";
import { SHARD } from "./lib/seo/lists";

const modules = import.meta.glob("./**/*.ts");

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

/** A store with the sample in it, played forward until it rests. */
async function sampleStore() {
  const t = convexTest(schema, modules);
  await t.mutation(internal.sample.reset, {});
  await t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(2400));
  return t;
}

/** What the store says of one page. */
const pageOf = async (t: Awaited<ReturnType<typeof sampleStore>>, kind: PageKind, id: string) =>
  (await t.query(internal.seo.page, { page: { kind, id }, now: Date.now() })).found!;

async function rows(t: Awaited<ReturnType<typeof sampleStore>>) {
  return t.run(async (ctx) => ({
    competitors: await ctx.db.query("competitors").take(5000),
    tournaments: await ctx.db.query("tournaments").take(5000),
    matches: await ctx.db.query("matches").take(5000),
  }));
}

describe("a page written out", () => {
  test("an empty store says nothing about any page", async () => {
    const t = convexTest(schema, modules);
    expect(await pageOf(t, "team", "x")).toEqual({ state: "loading" });
    expect(await t.query(internal.seo.base, {})).toBeNull();
  });

  test("what the store does not have is missing, and a player is not a team", async () => {
    const t = await sampleStore();
    const { competitors } = await rows(t);
    const player = competitors.find((c) => c.doc.kind === "player")!;
    expect(await pageOf(t, "team", "nobody")).toEqual({
      state: "missing",
    });
    expect(await pageOf(t, "team", player.key)).toEqual({
      state: "missing",
    });
    expect(await pageOf(t, "match", "none")).toEqual({ state: "missing" });
    expect(await pageOf(t, "ranking", "golf")).toEqual({
      state: "missing",
    });
  });

  test("a team's page names its players and whose matches belong on it", async () => {
    const t = await sampleStore();
    const { competitors } = await rows(t);
    const team = competitors.find((c) => c.doc.kind === "team")!;
    const found = await pageOf(t, "team", team.key);
    if (found.state !== "ok") throw new Error(found.state);
    expect(found.page.path).toBe(`/team/${team.key}`);
    expect(found.page.html).toContain("<h1>");
    expect(found.page.html).toContain('href="/player/');
    expect(found.follow).toEqual([team.key]);
  });

  test("a match's page links both sides and its event", async () => {
    const t = await sampleStore();
    const { matches } = await rows(t);
    const match = matches.find(
      (m) => m.doc.status === "finished" && m.doc.sides.every((s) => s.competitorId),
    )!;
    const found = await pageOf(t, "match", match.key);
    if (found.state !== "ok") throw new Error(found.state);
    expect(found.page.html).toContain(`href="/tournament/${match.doc.tournamentId}"`);
    for (const side of match.doc.sides.slice(0, 2))
      expect(found.page.html).toContain(`/${side.competitorId}"`);
    // What happened inside the games stays with the app.
    expect(JSON.stringify(found.page)).not.toContain('"rounds"');
  });

  test("every game has a ranking page, and every event a page", async () => {
    const t = await sampleStore();
    const { tournaments } = await rows(t);
    for (const { key } of tournaments.slice(0, 4)) {
      const found = await pageOf(t, "tournament", key);
      expect(found.state, key).toBe("ok");
    }
    const all = await pageOf(t, "rankings", "all");
    expect(all.state).toBe("ok");
  });
});

describe("the sitemaps' lists", () => {
  async function listed(t: Awaited<ReturnType<typeof sampleStore>>) {
    const lists = await t.query(internal.seo.lists, {});
    const out: Record<string, string[]> = {};
    for (const { kind, count } of lists) {
      out[kind] = [];
      for (let n = 0; n < count; n++)
        out[kind].push(...((await t.query(internal.seo.shard, { kind, n })) ?? []));
    }
    return out;
  }

  test("list every team, player and event once, and the matches that are settled", async () => {
    const t = await sampleStore();
    // The sample is played at its own pinned time; by the real clock all of it is long past.
    await t.mutation(internal.seo.index, {});
    await t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(100));
    const { competitors, tournaments, matches } = await rows(t);
    const got = await listed(t);
    const sorted = (ids: string[]) => [...ids].sort();
    expect(sorted(got.team!)).toEqual(
      sorted(competitors.filter((c) => c.doc.kind === "team").map((c) => c.key)),
    );
    expect(sorted(got.player!)).toEqual(
      sorted(competitors.filter((c) => c.doc.kind === "player").map((c) => c.key)),
    );
    expect(sorted(got.tournament!)).toEqual(sorted(tournaments.map((r) => r.key)));
    const settled = matches.filter(
      (m) =>
        !m.live &&
        m.at <= Date.now() - 14 * 24 * 60 * 60 * 1000 &&
        m.doc.status === "finished" &&
        !m.doc.withdrawn &&
        m.doc.sides.length >= 2 &&
        m.doc.sides.every((s) => s.competitorId),
    );
    expect(settled.length).toBeGreaterThan(0);
    expect(sorted(got.match!)).toEqual(sorted(settled.map((m) => m.key)));
    expect(new Set(got.match).size).toBe(got.match!.length);
  });

  test("a second run adds nothing, and a later one only what is new", async () => {
    const t = await sampleStore();
    await t.mutation(internal.seo.index, {});
    await t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(100));
    const first = await listed(t);
    await t.mutation(internal.seo.index, {});
    await t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(100));
    expect(await listed(t)).toEqual(first);

    // History filled in afterwards: a match played long ago that the store is given only now.
    await t.run(async (ctx) => {
      const old = (await ctx.db.query("matches").take(5000)).find((m) =>
        first.match!.includes(m.key),
      )!;
      const { _id, _creationTime, ...row } = old;
      await ctx.db.insert("matches", {
        ...row,
        key: "late-arrival",
        doc: { ...row.doc, id: "late-arrival" },
      });
    });
    await t.mutation(internal.seo.index, {});
    await t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(100));
    const next = await listed(t);
    expect(next.match).toEqual([...first.match!, "late-arrival"]);
    expect(next.team).toEqual(first.team);
  });

  test("a round of many games at one moment is listed whole, each game once", async () => {
    const t = await sampleStore();
    await t.mutation(internal.seo.index, {});
    await t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(100));
    const before = await listed(t);
    // More games at one moment than one step of the job reads, long enough ago to be settled.
    const at = Date.now() - 20 * 24 * 60 * 60 * 1000;
    const round = Array.from({ length: 260 }, (_, i) => `round-${String(i).padStart(3, "0")}`);
    await t.run(async (ctx) => {
      const like = (await ctx.db.query("matches").take(5000)).find((m) =>
        before.match!.includes(m.key),
      )!;
      const { _id, _creationTime, ...row } = like;
      for (const [i, key] of round.entries())
        await ctx.db.insert("matches", {
          ...row,
          key,
          at,
          // Of both tiers, which the job reads side by side.
          minor: i % 3 ? true : undefined,
          doc: { ...row.doc, id: key, scheduledAt: new Date(at).toISOString() },
        });
    });
    // As if the lists had not reached that time yet: the games are found by their time.
    await t.run(async (ctx) => {
      const state = (await ctx.db.query("digests").take(5000)).find((d) => d.key === "sitemap")!;
      const was = JSON.parse(state.hash) as { at: number; created: { matches: number } };
      await ctx.db.patch("digests", state._id, {
        hash: JSON.stringify({
          ...was,
          at: at - 1000,
          tie: Number.MAX_SAFE_INTEGER,
          created: { ...was.created, matches: Date.now() + 1000 },
        }),
      });
    });
    await t.mutation(internal.seo.index, {});
    await t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(100));
    const after = await listed(t);
    const added = after.match!.filter((id) => id.startsWith("round-"));
    expect([...added].sort()).toEqual(round);
  });
});

describe("a list of the sitemaps", () => {
  test("never grows past what a row may hold: a full one is followed by another", async () => {
    const t = await sampleStore();
    await t.mutation(internal.seo.index, {});
    await t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(100));
    // More new players than one list holds.
    const many = SHARD + 300;
    await t.run(async (ctx) => {
      for (let i = 0; i < many; i++)
        await ctx.db.insert("competitors", {
          key: `crowd-${i}`,
          doc: {
            kind: "player",
            id: `crowd-${i}`,
            discipline: "chess",
            handle: `P${i}`,
            country: "NO",
          },
        });
    });
    await t.mutation(internal.seo.index, {});
    await t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(100));
    const { count } = (await t.query(internal.seo.lists, {})).find((l) => l.kind === "player")!;
    expect(count).toBeGreaterThanOrEqual(2);
    const all: string[] = [];
    for (let n = 0; n < count; n++) {
      const ids = (await t.query(internal.seo.shard, { kind: "player", n }))!;
      expect(ids.length).toBeLessThanOrEqual(SHARD);
      all.push(...ids);
    }
    expect(all.filter((id) => id.startsWith("crowd-"))).toHaveLength(many);
    expect(new Set(all).size).toBe(all.length);
  });

  test("is filled a set number of steps a day, and goes on the next day from where it stopped", async () => {
    const t = await sampleStore();
    // One step only: the run stops there, with what it has reached kept.
    await t.mutation(internal.seo.index, { left: 1 });
    await t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(100));
    const after = await t.query(internal.seo.lists, {});
    expect(after.find((l) => l.kind === "team")!.count).toBe(1);
    expect(after.find((l) => l.kind === "match")!.count).toBe(0);
    // The next day's run takes up the rest.
    await t.mutation(internal.seo.index, {});
    await t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(100));
    const done = await t.query(internal.seo.lists, {});
    expect(done.find((l) => l.kind === "match")!.count).toBe(1);
    const teams = (await t.query(internal.seo.shard, { kind: "team", n: 0 }))!;
    expect(new Set(teams).size).toBe(teams.length);
  });
});

describe("what the site is told over HTTP", () => {
  const ask = async (t: Awaited<ReturnType<typeof sampleStore>>, query: string) => {
    const answer = await t.fetch(`/seo?${query}`);
    return { answer, body: (await answer.json()) as Record<string, any> };
  };

  test("a page with its preview, written with the site's own address whoever asks", async () => {
    const t = await sampleStore();
    const { competitors } = await rows(t);
    const team = competitors.find((c) => c.doc.kind === "team")!.key;
    const { answer, body } = await ask(
      t,
      `path=/team/${team}&origin=https://somewhere.example&share=team/${team}`,
    );
    expect(answer.status).toBe(200);
    expect(answer.headers.get("X-Kiming-Seo")).toBe("1");
    expect(answer.headers.get("Cache-Control")).toMatch(/max-age=\d+/);
    expect(body.page.path).toBe(`/team/${team}`);
    expect(JSON.stringify(body.page.data)).toContain(`https://kiming.vincentmay.com/team/${team}`);
    expect(JSON.stringify(body)).not.toContain("somewhere.example");
    // No picture has been drawn for it: the preview shows the standing one of its kind.
    expect(body.share.image).toBe("https://kiming.vincentmay.com/share/team.jpg");
  });

  test("a page shows the picture drawn for it, a settled one the picture of its kind", async () => {
    const t = await sampleStore();
    const { matches } = await rows(t);
    const row = matches.find(
      (m) => m.doc.status === "finished" && m.doc.sides.every((s) => s.competitorId),
    )!;
    const id = row.key;
    const image = async (daysAgo: number) => {
      const scheduledAt = new Date(Date.now() - daysAgo * 86_400_000).toISOString();
      await t.run((ctx) => ctx.db.patch("matches", row._id, { doc: { ...row.doc, scheduledAt } }));
      const items = [{ kind: "match" as const, id }];
      const [due] = await t.query(internal.share.stale, { items, now: Date.now() });
      await t.mutation(internal.share.keep, { kind: "match", id, hash: due!.hash });
      const { body } = await ask(t, `path=/match/${id}&share=match/${id}`);
      const event = body.page.data.find((d: any) => d["@type"] === "SportsEvent");
      if (event) expect(event.image).toBe(body.share.image);
      return [body.share.image, due!.hash];
    };
    const [own, hash] = await image(1);
    expect(own).toBe(`https://history.kiming.vincentmay.com/share/match/${id}.${hash}.jpg`);
    // Its page is kept for longer than the picture is.
    expect((await image(30))[0]).toBe("https://kiming.vincentmay.com/share/match.jpg");
  });

  test("a team's coming matches are read once for all pages, and again when that is long ago", async () => {
    const t = await sampleStore();
    const { matches, competitors } = await rows(t);
    const kept = async () => (await t.query(internal.seo.coming, {}))!;
    expect(await kept()).toMatchObject({ at: 0, matches: [] });
    const now = Date.now();
    const seen = (await t.mutation(internal.seo.look, { now }))!;
    const side = seen.matches.flatMap((m) => m.sides).find((s) => s.competitorId)!.competitorId!;
    const { kind } = competitors.find((c) => c.key === side)!.doc;
    const { body } = await ask(t, `path=/${kind}/${side}&share=${kind}/${side}`);
    expect(body.page.html).toContain("Upcoming matches");
    expect(body.page.html).toContain(`href="/match/`);
    // Another page in the same two hours reads what is kept; later ones have it read anew.
    await t.run(async (ctx) => {
      for (const m of matches) await ctx.db.delete("matches", m._id);
    });
    expect((await t.mutation(internal.seo.look, { now: now + 1000 }))!.matches).toEqual(
      seen.matches,
    );
    expect((await t.mutation(internal.seo.look, { now: now + LOOK_AGAIN }))!.matches).toEqual([]);
  });

  test("a match long over may be kept for weeks, one just over for a day at most", async () => {
    const t = await sampleStore();
    const { matches } = await rows(t);
    const id = matches.find((m) => m.doc.status === "finished")!.key;
    const keptFor = async () =>
      Number(
        /max-age=(\d+)/.exec(
          (await ask(t, `path=/match/${id}&share=match/${id}`)).answer.headers.get(
            "Cache-Control",
          )!,
        )![1],
      );
    const played = async (ago: number) =>
      t.run(async (ctx) => {
        const row = matches.find((m) => m.key === id)!;
        const scheduledAt = new Date(Date.now() - ago * 86_400_000).toISOString();
        await ctx.db.patch("matches", row._id, { doc: { ...row.doc, scheduledAt } });
      });
    await played(1);
    expect(await keptFor()).toBe(86_400);
    await played(30);
    expect(await keptFor()).toBe(PAGE_KEPT);
  });

  test("the first page and the schedule, with what is on", async () => {
    const t = await sampleStore();
    for (const path of ["/", "/schedule", "/rankings"]) {
      const { answer, body } = await ask(t, `path=${path}`);
      expect(answer.status, path).toBe(200);
      expect(body.page.html, path).toContain("<h1>");
      expect(body.page.html, path).toContain('href="/');
    }
  });

  test("'not found' for what is not there, and for what only looks like a kind of page", async () => {
    const t = await sampleStore();
    for (const path of [
      "/team/nobody",
      "/constructor/x",
      "/__proto__/x",
      "/toString/x",
      "/team/a/b",
      "/game/x",
      "/game/OIeaGbed/more",
      "/eras/no-such-game",
      "/eras/cs2/more",
    ]) {
      const { answer, body } = await ask(t, `path=${path}`);
      expect(answer.status, path).toBe(404);
      expect(answer.headers.get("X-Kiming-Seo"), path).toBe("1");
      expect(body.missing, path).toBe(true);
    }
  });

  test("a page the app makes up itself is left to the app", async () => {
    const t = await sampleStore();
    for (const path of [
      "/player/fide-999999999",
      "/org/no-such-club",
      // A game of the chess archive: a Lichess broadcast game and a Lumbra one.
      "/game/OIeaGbed",
      "/game/LMXJb330nxuj",
      // A game's eras.
      "/eras/cs2",
      "/eras/chess",
    ]) {
      const { answer, body } = await ask(t, `path=${path}`);
      expect(answer.status, path).toBe(200);
      expect(body.page, path).toBeNull();
    }
  });

  test("an address or a card that is not written properly breaks nothing", async () => {
    const t = await sampleStore();
    const { competitors } = await rows(t);
    const team = competitors.find((c) => c.doc.kind === "team")!.key;
    const odd = await ask(t, `path=/team/${team}&share=team/%25E0%25A4%25A`);
    expect(odd.answer.status).toBe(200);
    expect(odd.body.share).toBeNull();
    expect((await ask(t, `path=/team/%25E0%25A4%25A`)).answer.status).toBe(404);
    expect((await ask(t, `path=${"/team/".padEnd(400, "x")}`)).answer.status).toBe(404);
  });

  test("nothing while the store is being loaded, in a way nobody keeps", async () => {
    const t = convexTest(schema, modules);
    const answer = await t.fetch("/seo?path=/");
    expect(answer.status).toBe(503);
    expect(answer.headers.get("Cache-Control")).toBe("no-store");
    expect(answer.headers.has("X-Kiming-Seo")).toBe(false);
  });

  test("the sitemaps, with the site's own addresses", async () => {
    const t = await sampleStore();
    await t.mutation(internal.seo.index, {});
    await t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(100));
    const index = await (await t.fetch("/sitemap/index.xml")).text();
    for (const name of ["pages", "now", "team-0", "player-0", "tournament-0", "match-0"])
      expect(index).toContain(`<loc>https://kiming.vincentmay.com/sitemaps/${name}.xml</loc>`);
    const teams = await (await t.fetch("/sitemap/team-0.xml")).text();
    expect(teams).toMatch(/<loc>https:\/\/kiming\.vincentmay\.com\/team\/[^<]+<\/loc>/);
    expect((await t.fetch("/sitemap/team-7.xml")).status).toBe(404);
    expect((await t.fetch("/sitemap/nonsense.xml")).status).toBe(404);
  });
});
