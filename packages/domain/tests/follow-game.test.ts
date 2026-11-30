import { describe, expect, test } from "vite-plus/test";
import { Atlas, type Tournament, isMinor, keepsBack, takesIn } from "../src/index.ts";
import { buildSampleWorld } from "../src/sample/index.ts";

/**
 * Following a whole game means one thing everywhere: its big events, tiers S to B, and its
 * tiers C and D only where the viewer asked for them for that game. Live reads it here
 * (`Atlas.touches`); the alerts and the calendar read the same `takesIn`.
 */

const world = buildSampleWorld();

/** The sample with one of a game's events moved to a lower tier. */
function withTier(id: string, tier: Tournament["tier"]) {
  return {
    ...world,
    tournaments: world.tournaments.map((t) => (t.id === id ? { ...t, tier } : t)),
  };
}

describe("following a whole game", () => {
  const event = world.tournaments.find((t) => t.discipline === "cs2" && !isMinor(t.tier))!;
  const match = world.matches.find((m) => m.tournamentId === event.id)!;

  test("takes in the big events, and the small ones only where asked", () => {
    for (const tier of ["S", "A", "B"] as const) expect(takesIn({}, tier)).toBe(true);
    for (const tier of ["C", "D"] as const) {
      expect(takesIn({}, tier)).toBe(false);
      expect(takesIn({ minor: true }, tier)).toBe(true);
    }
  });

  test("puts a big event's match among the viewer's on Live", () => {
    const atlas = new Atlas({ ...world, follows: [{ kind: "discipline", id: "cs2" }] });
    expect(atlas.isFollowed(match)).toBe(true);
  });

  test("leaves a tier D match out, unless the game's every tier was asked for", () => {
    const small = withTier(event.id, "D");
    const big = new Atlas({ ...small, follows: [{ kind: "discipline", id: "cs2" }] });
    expect(big.isFollowed(match)).toBe(false);
    const all = new Atlas({ ...small, follows: [{ kind: "discipline", id: "cs2", minor: true }] });
    expect(all.isFollowed(match)).toBe(true);
    // A team followed in it is followed whatever the tier.
    const side = match.sides[0]!.competitorId!;
    const fan = new Atlas({ ...small, follows: [{ kind: "team", id: side }] });
    expect(fan.isFollowed(match)).toBe(true);
  });
});

describe("a result kept to watch later, from the schedule alone", () => {
  const match = world.matches.find((m) => m.status === "finished" && m.sides.length === 2)!;
  const fixture = {
    id: match.id,
    tournamentId: match.tournamentId,
    sides: match.sides,
    status: match.status,
    scheduledAt: match.scheduledAt,
  };

  test("is kept back by a mark on it, and shown once it is watched", () => {
    expect(keepsBack([{ kind: "match", id: match.id, since: world.now }], fixture)).toBe(true);
    expect(
      keepsBack([{ kind: "match", id: match.id, since: world.now, watched: true }], fixture),
    ).toBe(false);
  });

  test("is kept back by a mark on its event set before it was played", () => {
    const early = {
      kind: "tournament" as const,
      id: match.tournamentId,
      since: "2000-01-01T00:00:00Z",
    };
    expect(keepsBack([early], fixture)).toBe(true);
    const late = { ...early, since: "2999-01-01T00:00:00Z" };
    expect(keepsBack([late], fixture)).toBe(false);
  });

  test("says nothing without marks", () => {
    expect(keepsBack([], fixture)).toBe(false);
  });
});
