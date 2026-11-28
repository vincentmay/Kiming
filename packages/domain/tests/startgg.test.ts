import { readFileSync } from "node:fs";
import { describe, expect, test } from "vite-plus/test";
import {
  type KnownMatch,
  type SggEvent,
  type SggSet,
  type SggTournament,
  dataOf,
  gamesOf,
  knownTeam,
  mapEvent,
  pairSets,
  pickEvents,
  readWatch,
  sameEvent,
  scoresOf,
  tierOf,
} from "../src/sources/startgg.ts";

/**
 * Answers shaped like start.gg's documented ones (developer.start.gg): a day of Rocket League
 * tournaments, and the bracket of a four-team qualifier part played.
 */
const read = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8"));
const listed = dataOf<{ tournaments: { nodes: SggTournament[] } }>(read("startgg-tournaments"))!
  .tournaments.nodes;
const event = dataOf<{ event: SggEvent }>(read("startgg-event"))!.event;
const sets = event.sets!.nodes!;
const NOW = Date.parse("2026-11-21T17:00:00Z");
const set = (id: number) => sets.find((s) => s.id === id)!;

describe("which start.gg events are followed", () => {
  test("every RLCS event, and the largest community events of three against three", () => {
    const picked = pickEvents(listed);
    expect(picked.map((p) => [p.event.id, p.rlcs])).toEqual([
      [1201, true],
      [1202, true],
      [1301, false],
      [1601, false],
    ]);
  });

  test("a large RLCS bracket and the community events are kept below the top tiers", () => {
    const [open, closed, weekly, lan] = pickEvents(listed);
    expect([open, closed, weekly, lan].map((p) => tierOf(p!))).toEqual(["C", "B", "C", "D"]);
  });

  test("an answer with errors only is no answer", () => {
    expect(dataOf({ errors: [{ message: "Your token is invalid" }] })).toBeNull();
  });
});

describe("a set's games", () => {
  test("goals in the order of the match's sides, whichever way round the match names them", () => {
    expect(gamesOf(set(9001)).map((g) => [g.winner, g.scores])).toEqual([
      [0, [3, 1]],
      [1, [0, 2]],
      [0, [2, 1]],
      [0, [5, 4]],
    ]);
    expect(gamesOf(set(9001), true).map((g) => [g.winner, g.scores])).toEqual([
      [1, [1, 3]],
      [0, [2, 0]],
      [1, [1, 2]],
      [1, [4, 5]],
    ]);
  });

  test("goals that say the other team won are turned round; a level score is not kept", () => {
    const odd: SggSet = {
      id: 1,
      slots: [{ entrant: { id: 1, name: "A" } }, { entrant: { id: 2, name: "B" } }],
      games: [
        { orderNum: 1, winnerId: 2, entrant1Score: 3, entrant2Score: 1 },
        { orderNum: 2, winnerId: 1, entrant1Score: 2, entrant2Score: 2 },
      ],
    };
    expect(gamesOf(odd).map((g) => [g.winner, g.scores])).toEqual([
      [1, [1, 3]],
      [0, undefined],
    ]);
  });
});

/** Kiming's copy of the first semifinal, from PandaScore, with the teams the other way round. */
const theirs: KnownMatch = {
  key: "ps-match-77",
  tournamentId: "ps-serie-9",
  scheduledAt: "2026-11-21T15:00:00Z",
  sides: [
    { name: "Rule One", short: "R1" },
    { name: "Karmine Corp", short: "KC" },
  ],
  games: [
    { status: "finished", winner: 1 },
    { status: "finished", winner: 0 },
    { status: "finished", winner: 1 },
    { status: "finished", winner: 1, scores: [3, 4] },
  ],
};

describe("events Kiming already has", () => {
  test("a set is the match of the same two teams, played the same day", () => {
    const far = { ...theirs, key: "ps-match-78", scheduledAt: "2026-11-23T15:00:00Z" };
    const pairs = pairSets(sets, [far, theirs]);
    expect(pairs.map((p) => [p.set.id, p.match.key, p.flip])).toEqual([
      [9001, "ps-match-77", true],
    ]);
  });

  test("each game gets its goals in Kiming's order, and only finished games Kiming has", () => {
    const fill = scoresOf(set(9001), theirs, true);
    expect(fill).toEqual({
      key: "ps-match-77",
      games: [
        { index: 0, winner: 1, scores: [1, 3] },
        { index: 1, winner: 0, scores: [2, 0] },
        { index: 2, winner: 1, scores: [1, 2] },
        { index: 3, winner: 1, scores: [4, 5] },
      ],
    });
  });

  test("a set whose winners differ from Kiming's is some other series and gives nothing", () => {
    const other = { ...theirs, games: theirs.games.map((g) => ({ ...g, winner: 0 })) };
    expect(scoresOf(set(9001), other, true)).toBeNull();
  });

  test("an event of the same days under another name is the same event", () => {
    const span = { start: "2026-11-21", end: "2026-11-23" };
    expect(
      sameEvent(
        { name: "RLCS 2027 - Open 1 - Europe", ...span },
        { name: "RLCS Open 1 Europe 2027", start: "2026-11-20", end: "2026-11-22" },
      ),
    ).toBe(true);
    expect(
      sameEvent(
        { name: "RLCS 2027 - Open 1 - Europe", ...span },
        { name: "RLCS Open 1 North America 2027", ...span },
      ),
    ).toBe(false);
    expect(
      sameEvent(
        { name: "RLCS 2027 - Open 1 - Europe", ...span },
        { name: "RLCS 2027 - Open 1 - Europe", start: "2026-12-01", end: "2026-12-02" },
      ),
    ).toBe(false);
  });

  test("an entrant is a team Kiming has only by the same name, not by a part of it", () => {
    const teams = [
      { id: "ps-team-1", name: "G2 Esports", short: "G2" },
      { id: "ps-team-2", name: "Karmine Corp", short: "KC" },
    ];
    expect(knownTeam("Karmine Corp", teams)?.id).toBe("ps-team-2");
    expect(knownTeam("G2", teams)?.id).toBe("ps-team-1");
    expect(knownTeam("G2 Stride", teams)).toBeUndefined();
  });
});

describe("events made from start.gg", () => {
  const teams = [{ id: "ps-team-2", name: "Karmine Corp", short: "KC" }];
  const mapped = mapEvent(event, sets, { rlcs: true }, teams, NOW)!;
  const byId = (id: number) => mapped.matches.find((m) => m.id === `sgg-set-${id}`)!;

  test("the event links back to start.gg and keeps its days", () => {
    const t = mapped.tournament;
    expect(t.id).toBe("sgg-event-1201");
    expect(t.name).toBe("RLCS 2027 - Open 1 - Europe: Open Qualifier");
    expect(t.series).toBe("RLCS");
    expect(t.tier).toBe("B");
    expect([t.start, t.end]).toEqual(["2026-11-21", "2026-11-23"]);
    expect(t.location).toBeNull();
    expect(t.provenance).toEqual({
      source: "start.gg",
      checkedAt: "2026-11-21T17:00:00Z",
      note: "https://www.start.gg/tournament/rlcs-2027-open-1-europe/event/open-qualifier",
    });
  });

  test("a team Kiming has plays as that team; the others are start.gg's own, once each", () => {
    expect(mapped.tournament.participantIds.sort()).toEqual([
      "ps-team-2",
      "sgg-team-bds",
      "sgg-team-gentlemates",
      "sgg-team-ruleone",
    ]);
    expect(mapped.competitors.map((c) => [c.id, c.name, c.short])).toEqual([
      ["sgg-team-ruleone", "Rule One", "RO"],
      ["sgg-team-gentlemates", "Gentle Mates", "GM"],
      ["sgg-team-bds", "Team BDS", "TB"],
    ]);
  });

  test("the bracket: rounds in order, the preview left out, and what leads where", () => {
    const stage = mapped.tournament.stages[0]!;
    expect(stage.format).toBe("double-elim");
    expect(stage.rounds.map((r) => [r.name, r.matchIds.length])).toEqual([
      ["Winners Semi-Final", 2],
      ["Winners Final", 1],
      ["Losers Semi-Final", 1],
      ["Losers Final", 1],
      ["Grand Final", 1],
    ]);
    expect(mapped.matches).toHaveLength(6);
    expect(byId(9001).next).toEqual({ winner: "sgg-set-9003", loser: "sgg-set-9004" });
    expect(byId(9005).sides).toEqual([
      { competitorId: null, placeholder: "Loser of Winners Final" },
      { competitorId: null, placeholder: "Winner of Losers Semi-Final" },
    ]);
  });

  test("a finished set with its games, one with only its score, and one under way", () => {
    expect(byId(9001).status).toBe("finished");
    expect(byId(9001).games.map((g) => g.scores)).toEqual([
      [3, 1],
      [0, 2],
      [2, 1],
      [5, 4],
    ]);
    // Only 1–3 was reported: four games, in an order nobody said.
    expect(byId(9002).games.map((g) => [g.winner, g.detail])).toEqual([
      [1, "Order not reported"],
      [1, "Order not reported"],
      [1, "Order not reported"],
      [0, "Order not reported"],
    ]);
    const live = byId(9003);
    expect(live.status).toBe("live");
    expect(live.games.map((g) => g.status)).toEqual([
      "finished",
      "live",
      "scheduled",
      "scheduled",
      "scheduled",
    ]);
    expect(byId(9006).bestOf).toBe(7);
  });

  test("a team that did not turn up loses the set without a game played", () => {
    const forfeit: SggSet = {
      id: 9100,
      state: 3,
      round: 1,
      fullRoundText: "Winners Semi-Final",
      completedAt: 1_795_273_300,
      winnerId: 501,
      phaseGroup: { id: 70, phase: { id: 10 } },
      slots: [
        {
          entrant: { id: 501, name: "Karmine Corp" },
          standing: { stats: { score: { value: 0 } } },
        },
        { entrant: { id: 502, name: "Rule One" }, standing: { stats: { score: { value: -1 } } } },
      ],
    };
    const one = mapEvent(event, [forfeit], { rlcs: false }, [], NOW)!;
    expect(one.matches[0]!.games).toEqual([
      { label: "Game 1", status: "finished", winner: 0, detail: "Forfeit" },
    ]);
  });
});

describe("what is followed", () => {
  test("a watch is read back, and anything else is none", () => {
    const watch = { id: 1201, from: 1, until: 2, mode: "make", rlcs: true };
    expect(readWatch(JSON.stringify(watch))).toEqual(watch);
    expect(readWatch("not ours")).toBeUndefined();
    expect(readWatch(undefined)).toBeUndefined();
  });
});
