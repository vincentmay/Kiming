import { describe, expect, test } from "vite-plus/test";
import {
  Atlas,
  type Mark,
  champion,
  form,
  hides,
  type Match,
  openAt,
  readEvent,
  roundRobinStandings,
  seriesScore,
  veil,
  winnerOf,
} from "../src/index.ts";
import { buildSampleWorld } from "../src/sample/index.ts";

const world = buildSampleWorld();
const atlas = new Atlas(world);
const NOW = world.now;
const LONG_AGO = "2026-01-01T00:00:00Z";

/** A mark on one match, set now. */
const match = (id: string, watched?: boolean): Mark => ({ kind: "match", id, since: NOW, watched });

describe("watch later", () => {
  const clash = "cs2-summer-clash-2026";
  const sf1 = `${clash}-sf1`;
  const final = `${clash}-final1`;

  test("a semifinal kept back hides its result, who went through and the champion", () => {
    const real = atlas.match(sf1)!;
    const through = real.sides[winnerOf(real) as number]!.competitorId!;
    expect(champion(atlas.tournament(clash)!)).toBe(through);

    const { world: seen, causes } = veil(world, [match(sf1)]);
    const after = new Atlas(seen);
    const hidden = after.match(sf1)!;
    // The match is still over, and nothing of how it went is left.
    expect(hidden.status).toBe("finished");
    expect(hidden.veiled).toBe(true);
    expect(hidden.games).toEqual([]);
    expect(winnerOf(hidden)).toBeUndefined();
    expect(seriesScore(hidden)).toEqual([0, 0]);
    expect(hidden.sides).toEqual(real.sides);

    // The final waits again for the winner of the semifinal, and its own result goes too.
    const decider = after.match(final)!;
    expect(decider.sides.some((s) => s.competitorId === through)).toBe(false);
    const slot = decider.sides.find((s) => s.maybe)!;
    expect(slot.placeholder).toBe("Winner of Semifinal 1");
    expect(slot.maybe).toEqual(real.sides.map((s) => s.competitorId));
    expect(decider.veiled).toBe(true);
    expect(winnerOf(decider)).toBeUndefined();
    expect(causes.get(final)).toEqual([sf1]);

    // The places of whoever played either match are kept back, the champion's first.
    const t = after.tournament(clash)!;
    expect(champion(t)).toBeUndefined();
    expect(t.placements?.[0]).toMatchObject({ competitorIds: [], withheld: 1 });
    const placed = t.placements!.flatMap((p) => p.competitorIds);
    for (const m of [real, atlas.match(final)!])
      for (const s of m.sides) expect(placed).not.toContain(s.competitorId);
    // Whoever lost in the quarterfinals is still placed.
    expect(t.placements?.at(-1)?.competitorIds).toHaveLength(4);

    // The bracket the page draws says the same: nobody won the final, nobody is through.
    const event = readEvent(after, clash, Date.parse(NOW))!;
    const fates = event.steps.flatMap((s) => s.pools.flatMap((p) => Object.values(p.fates)));
    expect(fates.some((f) => f.state === "won")).toBe(false);
  });

  test("a result kept back is not counted in the standings", () => {
    const event = "chess-fall-classic-2026";
    const t = atlas.tournament(event)!;
    const stage = t.stages[0]!;
    const game = atlas
      .stageMatches(stage)
      .find((m) => m.status === "finished" && winnerOf(m) !== "draw")!;
    const [a, b] = game.sides.map((s) => s.competitorId!);
    const before = roundRobinStandings(atlas, stage, t.participantIds);
    const after = roundRobinStandings(
      new Atlas(veil(world, [match(game.id)]).world),
      stage,
      t.participantIds,
    );
    const row = (rows: typeof before, id: string) => rows.find((r) => r.competitorId === id)!;
    for (const id of [a!, b!]) {
      expect(row(after, id).played).toBe(row(before, id).played - 1);
      expect(row(after, id).versus.get(id === a ? b! : a!)).toBeNull();
    }
    const total = (rows: typeof before) => rows.reduce((sum, r) => sum + r.points, 0);
    expect(total(after)).toBe(total(before) - 1);

    // The table on the event's page leaves it out as well, and says it is there to watch.
    const read = readEvent(new Atlas(veil(world, [match(game.id)]).world), event, Date.parse(NOW))!;
    const rows = read.steps[0]!.pools[0]!.table!.rows;
    expect(
      rows.find((r) => r.competitorId === a)!.results.find((x) => x.matchId === game.id)?.result,
    ).toBe("hidden");
  });

  test("a team kept back from a moment on hides what it played since, and its form", () => {
    const team = "cs2-vitality";
    const mine = atlas.matchesFor(team).filter((m) => m.status === "finished");
    const latest = mine.at(-1)!;
    // Marked just before its latest match began: that one is kept back, the earlier ones not.
    const since = new Date(Date.parse(latest.scheduledAt) - 60_000).toISOString();
    const mark: Mark = {
      kind: "team",
      id: team,
      since,
      open: openAt(world.matches, { kind: "team", id: team }, since),
    };
    expect(hides([mark], latest)).toBe(true);
    expect(hides([mark], mine[0]!)).toBe(false);

    const after = new Atlas(veil(world, [mark]).world);
    expect(after.match(latest.id)!.veiled).toBe(true);
    // The latest result is left out of the form; the five before it make it up.
    expect(form(after, team)).toEqual(form(atlas, team, 6).slice(1));
    // Whatever it plays later, and whatever is being played now, is kept back as it comes in.
    for (const m of atlas.matchesFor(team).filter((x) => x.status !== "finished"))
      expect(hides([mark], m)).toBe(true);
  });

  test("a match marked watched shows again everywhere, exactly as it was", () => {
    const sf = `${clash}-sf1`;
    // Nothing marked: the very same world.
    expect(veil(world, []).world).toBe(world);
    // Marked, then watched.
    const watched = veil(world, [match(sf, true)]).world;
    expect(watched).toBe(world);
    // An event kept back from long ago, with one of its matches watched: only the others hide.
    const event: Mark = { kind: "tournament", id: clash, since: LONG_AGO };
    const both = veil(world, [event, match(sf, true)]);
    expect(both.world.matches.find((m) => m.id === sf)).toEqual(atlas.match(sf));
    // Clearing the marks brings back every match and every event unchanged.
    const cleared = veil(world, []).world;
    expect(cleared.matches).toEqual(world.matches);
    expect(cleared.tournaments).toEqual(world.tournaments);
  });

  test("an event kept back hides every one of its matches over since the mark, and no other", () => {
    const event = "cs2-copenhagen-masters-2026";
    const mark: Mark = { kind: "tournament", id: event, since: LONG_AGO };
    const after = new Atlas(veil(world, [mark]).world);
    for (const m of after.world.matches) {
      if (m.tournamentId === event) expect(m.veiled).toBe(true);
      else expect(m.veiled).toBeUndefined();
    }
    // Marked now instead: what was over before stays, what is being played is kept back.
    const now: Mark = {
      kind: "tournament",
      id: event,
      since: NOW,
      open: openAt(world.matches, { kind: "tournament", id: event }, NOW),
    };
    const then = new Atlas(veil(world, [now]).world);
    const live = atlas.matchesOf(event).filter((m) => m.status === "live");
    expect(live.length).toBeGreaterThan(0);
    for (const m of live) expect(then.match(m.id)!.veiled).toBe(true);
    const over = atlas.matchesOf(event).filter((m) => m.status === "finished");
    for (const m of over) expect(then.match(m.id)!.veiled).toBeUndefined();
  });
});

describe("hide scores", () => {
  const clash = "cs2-summer-clash-2026";
  const sf1 = `${clash}-sf1`;
  const final = `${clash}-final1`;
  const all = () => true;

  test("hiding every score hides each match once begun, live ones too, and none still to come", () => {
    const after = new Atlas(veil(world, [], all).world);
    for (const m of after.world.matches) {
      const was = atlas.match(m.id)!;
      if (was.status === "scheduled" && !was.games.some((g) => g.status !== "scheduled"))
        expect(m.veiled).toBeUndefined();
      else expect(m.veiled).toBe(true);
    }
    // A live match stays live, without its score.
    const live = after.world.matches.find((m) => m.status === "live")!;
    expect(live.veiled).toBe(true);
    expect(seriesScore(live)).toEqual([0, 0]);
    // Nobody is placed in an event with a result hidden.
    expect(champion(after.tournament(clash)!)).toBeUndefined();
  });

  test("with teams shown, every later match names who plays it and still hides its score", () => {
    const after = new Atlas(veil(world, [], all, false).world);
    for (const m of after.world.matches)
      if (m.sides.length === 2) expect(m.sides).toEqual(atlas.match(m.id)!.sides);
    expect(after.match(final)!.veiled).toBe(true);
  });

  test("a hidden field stands by name, not in the order it finished in", () => {
    const after = new Atlas(veil(world, [], all, false).world);
    const fields = after.world.matches.filter((m) => m.veiled && m.sides.length > 2);
    expect(fields.length).toBeGreaterThan(0);
    for (const m of fields) {
      const ids = m.sides.flatMap((s) => s.competitorId ?? []);
      const names = ids.map((id) => atlas.name(id));
      expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
      expect([...ids].sort()).toEqual(
        atlas
          .match(m.id)!
          .sides.flatMap((s) => s.competitorId ?? [])
          .sort(),
      );
    }
  });

  test("a match whose teams are hidden stays with whoever follows one that may play it", () => {
    const real = atlas.match(sf1)!;
    const lost = real.sides[1 - (winnerOf(real) as number)]!.competitorId!;
    const seen = veil(world, [], all).world;
    // The one who went out is told no more than the one who went through.
    for (const id of [lost, real.sides[winnerOf(real) as number]!.competitorId!]) {
      const after = new Atlas({ ...seen, follows: [{ kind: "team", id }] });
      expect(after.isFollowed(after.match(final)!)).toBe(true);
    }
  });

  test("hiding only what is followed leaves every other result as it was", () => {
    const team = "cs2-vitality";
    const mine = (m: Match) => m.sides.some((s) => s.competitorId === team);
    const after = new Atlas(veil(world, [], mine).world);
    const theirs = new Set(atlas.world.matches.filter(mine).map((m) => m.tournamentId));
    for (const m of after.world.matches) {
      const was = atlas.match(m.id)!;
      if (mine(was) && was.status !== "scheduled") expect(m.veiled).toBe(true);
      // Events the team does not play in are not touched at all.
      if (!theirs.has(m.tournamentId)) expect(m).toBe(was);
    }
  });

  test("a match revealed shows exactly as it was, and what led to it is still hidden", () => {
    const only = (id: string) => (m: Match) => m.id === id || m.id === sf1;
    const { world: seen } = veil(world, [match(final, true)], only(final));
    const after = new Atlas(seen);
    expect(after.match(final)).toEqual(atlas.match(final));
    expect(after.match(sf1)!.veiled).toBe(true);
    // Nothing chosen and nothing marked: the very same world.
    expect(veil(world, [], () => false).world.matches).toEqual(world.matches);
  });
});
