import { describe, expect, test } from "vite-plus/test";
import { Atlas, isMinor, keepsBack, takesIn } from "../src/index.ts";
import { buildSampleWorld } from "../src/sample/index.ts";

/**
 * A game in My games is interest, not news: it puts the game first, and makes none of its
 * matches the viewer's own (`Atlas.touches`). A team, a player or an event followed does.
 * `takesIn` is what the calendar reads when asked for a game's big events.
 */

const world = buildSampleWorld();

describe("a game in My games", () => {
  const event = world.tournaments.find((t) => t.discipline === "cs2" && !isMinor(t.tier))!;
  const match = world.matches.find((m) => m.tournamentId === event.id)!;

  test("a game's big events are tiers S to B, its small ones only where asked", () => {
    for (const tier of ["S", "A", "B"] as const) expect(takesIn({}, tier)).toBe(true);
    for (const tier of ["C", "D"] as const) {
      expect(takesIn({}, tier)).toBe(false);
      expect(takesIn({ minor: true }, tier)).toBe(true);
    }
  });

  test("does not make its matches the viewer's own; a team or an event followed does", () => {
    const game = new Atlas({ ...world, follows: [{ kind: "discipline", id: "cs2" }] });
    expect(game.isFollowed(match)).toBe(false);
    const side = match.sides[0]!.competitorId!;
    expect(new Atlas({ ...world, follows: [{ kind: "team", id: side }] }).isFollowed(match)).toBe(
      true,
    );
    expect(
      new Atlas({ ...world, follows: [{ kind: "tournament", id: event.id }] }).isFollowed(match),
    ).toBe(true);
  });

  test("a team is followed through its organisation, not through a player on it", () => {
    const team = world.competitors.find((c) => c.kind === "team" && c.orgId)!;
    const org = new Atlas({ ...world, follows: [{ kind: "organization", id: team.orgId! }] });
    expect(org.followsOrgOf(team.id)).toBe(true);
    const stint = world.stints.find((s) => s.teamId === team.id && !s.to);
    if (stint) {
      const fan = new Atlas({ ...world, follows: [{ kind: "player", id: stint.playerId }] });
      expect(fan.followsOrgOf(team.id)).toBe(false);
    }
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
