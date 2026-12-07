import { describe, expect, test } from "vite-plus/test";
import {
  Atlas,
  type DisciplineId,
  type Match,
  type Stage,
  type Tournament,
  type World,
  readEvent,
  routeOf,
  stakesOf,
  winnerOf,
} from "../src/index.ts";
import { disciplines } from "../src/sample/disciplines.ts";

/**
 * Events as their sources hand them over: matches with a time and a result, and little said
 * about how the stage they belong to is played. The reader has to work that out.
 */

const NOW = Date.parse("2026-06-30T12:00:00Z");
let serial = 0;

interface Made {
  matches: Match[];
  tournaments: Tournament[];
}

function world(made: Made, ids: string[], discipline: DisciplineId): World {
  return {
    now: new Date(NOW).toISOString(),
    disciplines,
    organizations: [],
    competitors: ids.map((id) =>
      discipline === "chess"
        ? { kind: "player", id, discipline, handle: id, country: "" }
        : { kind: "team", id, discipline, name: id, short: id, region: "" },
    ),
    stints: [],
    tournaments: made.tournaments,
    matches: made.matches,
    follows: [],
    rankings: [],
  };
}

describe("a stage after its last day", () => {
  test("is over, whatever its source last said of a game it never finished", () => {
    const ids = ["a", "b", "c", "d"];
    const stage: Stage = {
      id: "rounds",
      name: "Rounds",
      format: "rounds",
      start: "2026-06-20",
      end: "2026-06-21",
      explainer: "",
      rounds: [
        { id: "r1", name: "Round 1", short: "R1", matchIds: ["s1", "s2"] },
        { id: "r2", name: "Round 2", short: "R2", matchIds: ["s3", "s4"] },
      ],
    };
    const t = event("old-open", "An Open", "chess", [stage], { participantIds: ids });
    const matches = [
      { ...game(t.id, "rounds", "2026-06-20T10:00:00Z", "a", "b"), id: "s1", roundId: "r1" },
      { ...game(t.id, "rounds", "2026-06-20T10:00:00Z", "c", "d"), id: "s2", roundId: "r1" },
      { ...game(t.id, "rounds", "2026-06-21T10:00:00Z", "a", "c"), id: "s3", roundId: "r2" },
      // A board its source left "to come" and another "being played".
      {
        ...game(t.id, "rounds", "2026-06-21T10:00:00Z", "b", "d", "later"),
        id: "s4",
        roundId: "r2",
      },
    ];
    const read = (extra: Partial<Match>) =>
      readEvent(
        new Atlas(
          world(
            { matches: [...matches.slice(0, 3), { ...matches[3]!, ...extra }], tournaments: [t] },
            ids,
            "chess",
          ),
        ),
        t.id,
        NOW,
      )!.steps[0]!.pools[0]!.state;
    expect(read({})).toBe("done");
    expect(read({ status: "live" })).toBe("done");
    // A board its source moved past the last day keeps the stage going, to come or being played.
    expect(read({ scheduledAt: "2026-07-01T10:00:00Z" })).toBe("now");
    expect(read({ scheduledAt: "2026-06-30T10:00:00Z", status: "live" })).toBe("now");
  });
});

/** A finished match of one game won by the first side named, or drawn. */
function game(
  tournamentId: string,
  stageId: string,
  at: string,
  a: string | null,
  b: string | null,
  result: "a" | "b" | "draw" | "later" = "a",
  extra: Partial<Match> = {},
): Match {
  const over = result !== "later";
  return {
    id: `m${++serial}`,
    tournamentId,
    stageId,
    roundId: `${stageId}-r1`,
    scheduledAt: at,
    bestOf: 1,
    status: over ? "finished" : "scheduled",
    sides: [{ competitorId: a }, { competitorId: b }],
    games: [
      {
        label: "Game 1",
        status: over ? "finished" : "scheduled",
        winner: !over ? undefined : result === "draw" ? "draw" : result === "a" ? 0 : 1,
        firstSide: 0,
      },
    ],
    ...extra,
  };
}

function stage(id: string, name: string, matches: Match[], extra: Partial<Stage> = {}): Stage {
  const days = matches.map((m) => m.scheduledAt.slice(0, 10)).sort();
  return {
    id,
    name,
    format: "rounds",
    start: days[0] ?? "2026-06-01",
    end: days.at(-1) ?? "2026-06-01",
    explainer: "",
    rounds: [{ id: `${id}-r1`, name: "Round", short: "R", matchIds: matches.map((m) => m.id) }],
    ...extra,
  };
}

function event(
  id: string,
  name: string,
  discipline: DisciplineId,
  stages: Stage[],
  extra: Partial<Tournament> = {},
): Tournament {
  return {
    id,
    discipline,
    name,
    short: name,
    tier: "S",
    organizer: "",
    location: null,
    start: stages.map((s) => s.start).sort()[0]!,
    end: stages
      .map((s) => s.end)
      .sort()
      .at(-1)!,
    participantIds: [],
    stages,
    provenance: { source: "test", checkedAt: new Date(NOW).toISOString() },
    ...extra,
  };
}

const teams = (n: number, prefix = "T") => Array.from({ length: n }, (_, i) => `${prefix}${i + 1}`);

/**
 * A Swiss of sixteen played to three wins or three losses, as one flat list of matches. The
 * lower number always wins, so the records are known. `rounds` stops it early; the rounds
 * after that are matches with nobody in them yet, as a source lists them.
 */
function swiss(tid: string, sid: string, ids: string[], day: number, rounds = 5): Match[] {
  const record = new Map(ids.map((id) => [id, [0, 0] as [number, number]]));
  const out: Match[] = [];
  const sizes = [8, 8, 8, 6, 3];
  for (let round = 0; round < 5; round++) {
    const at = `2026-06-${String(day + round).padStart(2, "0")}T10:00:00Z`;
    if (round >= rounds) {
      for (let i = 0; i < sizes[round]!; i++) out.push(game(tid, sid, at, null, null, "later"));
      continue;
    }
    const groups = new Map<string, string[]>();
    for (const id of ids) {
      const [w, l] = record.get(id)!;
      if (w === 3 || l === 3) continue;
      groups.set(`${w}-${l}`, [...(groups.get(`${w}-${l}`) ?? []), id]);
    }
    for (const group of groups.values()) {
      for (let i = 0; i < group.length / 2; i++) {
        const [a, b] = [group[i]!, group[group.length - 1 - i]!];
        out.push(game(tid, sid, at, a, b));
        record.get(a)![0]++;
        record.get(b)![1]++;
      }
    }
  }
  return out;
}

describe("a Swiss by record, read from a flat list of matches", () => {
  const ids = teams(24);
  const first = swiss("major", "s1", ids.slice(0, 16), 1);
  const through = ["T1", "T2", "T3", "T4", "T5", "T6", "T7", "T8"];
  const second = swiss("major", "s2", [...through, ...ids.slice(16)], 8, 2);
  const third = Array.from({ length: 33 }, () =>
    game("major", "s3", "2026-06-15T10:00:00Z", null, null, "later"),
  );
  const t = event("major", "Major", "cs2", [
    stage("s1", "Stage 1", first),
    stage("s2", "Stage 2", second),
    stage("s3", "Stage 3", third),
  ]);
  const atlas = new Atlas(
    world({ matches: [...first, ...second, ...third], tournaments: [t] }, ids, "cs2"),
  );
  const read = readEvent(atlas, "major", NOW)!;

  test("each stage is a step, in order", () => {
    expect(read.steps.map((s) => s.name)).toEqual(["Stage 1", "Stage 2", "Stage 3"]);
    expect(read.steps.map((s) => s.pools[0]!.shape)).toEqual(["records", "records", "records"]);
  });

  test("the rules are found from the field and the number of matches", () => {
    const records = read.steps[0]!.pools[0]!.records!;
    expect([records.wins, records.losses]).toEqual([3, 3]);
    expect(records.columns.map((c) => c.buckets.map((b) => b.matchIds.length))).toEqual([
      [8],
      [4, 4],
      [2, 4, 2],
      [3, 3],
      [3],
      [],
    ]);
  });

  test("who is through and who is out stand in the column after their last match", () => {
    const { columns } = read.steps[0]!.pools[0]!.records!;
    expect(columns.map((c) => c.through.length)).toEqual([0, 0, 0, 2, 3, 3]);
    expect(columns.map((c) => c.out.length)).toEqual([0, 0, 0, 2, 3, 3]);
  });

  test("a finished stage says who went on, and to where", () => {
    const pool = read.steps[0]!.pools[0]!;
    const fates = Object.values(pool.fates);
    expect(fates.filter((f) => f.state === "through")).toHaveLength(8);
    expect(fates.filter((f) => f.state === "out")).toHaveLength(8);
    expect(pool.fates.T1).toEqual({ state: "through", to: "Stage 2" });
    expect(read.steps[0]!.through).toBe(8);
    expect(read.steps[0]!.joins).toBe(8);
  });

  test("a stage under way keeps places for the matches still to be drawn", () => {
    const records = read.steps[1]!.pools[0]!.records!;
    expect(records.columns[2]!.buckets.map((b) => [b.matchIds.length, b.open])).toEqual([
      [0, 2],
      [0, 4],
      [0, 2],
    ]);
    expect(read.steps[1]!.through).toBe(8);
  });

  test("whoever has a record already waits there before the next round is drawn", () => {
    const [top, middle, bottom] = read.steps[1]!.pools[0]!.records!.columns[2]!.buckets;
    expect(top!.waiting).toHaveLength(4);
    expect(middle!.waiting).toHaveLength(8);
    expect(bottom!.waiting).toHaveLength(4);
    expect(top!.waiting).toContain("T1");
  });

  test("a stage with nothing drawn is played like the one before it", () => {
    const pool = read.steps[2]!.pools[0]!;
    expect(pool.size).toBe(16);
    expect(pool.records!.columns[0]!.buckets[0]!.open).toBe(8);
  });

  test("a match says what it decides", () => {
    const records = read.steps[0]!.pools[0]!.records!;
    const decider = records.columns[4]!.buckets[0]!.matchIds[0]!;
    expect(stakesOf(read, decider)).toEqual({
      where: "Round 5 of Stage 1, at 2–2",
      win: "Through to Stage 2",
      lose: "Out",
    });
    const opener = records.columns[0]!.buckets[0]!.matchIds[0]!;
    expect(stakesOf(read, opener).win).toBe("Moves to 1–0");
  });

  test("a team's way through the event is told step by step", () => {
    expect(routeOf(read, "T1").map((leg) => `${leg.step.name} ${leg.said}`)).toEqual([
      "Stage 1 3–0",
      "Stage 2 2–0",
    ]);
  });
});

describe("groups and a bracket", () => {
  const ids = teams(8);
  const pair = (group: string[], sid: string) => {
    const out: Match[] = [];
    for (let i = 0; i < group.length; i++)
      for (let j = i + 1; j < group.length; j++)
        out.push(game("cup", sid, `2026-06-0${out.length + 1}T10:00:00Z`, group[i]!, group[j]!));
    return out;
  };
  // One stage that is really two groups: nothing says so but who plays whom.
  const groups = [...pair(ids.slice(0, 4), "g"), ...pair(ids.slice(4), "g")];
  const sf1 = game("cup", "po", "2026-06-10T10:00:00Z", "T1", "T6");
  const sf2 = game("cup", "po", "2026-06-10T14:00:00Z", "T5", "T2");
  const third = game("cup", "po", "2026-06-11T10:00:00Z", "T6", "T2");
  const final = game("cup", "po", "2026-06-11T14:00:00Z", "T1", "T5");
  sf1.next = { winner: final.id, loser: third.id };
  sf2.next = { winner: final.id, loser: third.id };
  const playoffs = stage("po", "Playoffs", [sf1, sf2, third, final], {
    format: "double-elim",
    rounds: [
      { id: "po-sf", name: "Semifinals", short: "SF", matchIds: [sf1.id, sf2.id] },
      { id: "po-3", name: "3rd place decider", short: "3", matchIds: [third.id] },
      { id: "po-f", name: "Grand final", short: "GF", matchIds: [final.id] },
    ],
  });
  const t = event("cup", "Cup", "lol", [stage("g", "Group Stage", groups), playoffs]);
  const atlas = new Atlas(
    world({ matches: [...groups, sf1, sf2, third, final], tournaments: [t] }, ids, "lol"),
  );
  const read = readEvent(atlas, "cup", NOW)!;

  test("a stage in which two fours each play everyone is two groups", () => {
    const [step] = read.steps;
    expect(step!.pools.map((p) => p.shape)).toEqual(["table", "table"]);
    expect(step!.pools.map((p) => p.table!.rows.map((r) => r.competitorId))).toEqual([
      ["T1", "T2", "T3", "T4"],
      ["T5", "T6", "T7", "T8"],
    ]);
    expect(step!.pools[0]!.table!.kind).toBe("round-robin");
  });

  test("who went through is who plays in the bracket", () => {
    const [a, b] = read.steps[0]!.pools;
    expect(a!.fates.T1!.state).toBe("through");
    expect(a!.fates.T3!.state).toBe("out");
    expect(b!.fates.T6).toEqual({ state: "through", to: "Playoffs" });
    expect(read.steps[0]!.through).toBe(4);
  });

  test("a match fed by both losers beside the final is the match for third place", () => {
    const tree = read.steps[1]!.pools[0]!.trees[0]!;
    expect(tree.third).toBe(third.id);
    expect(tree.lower).toEqual([]);
    expect(tree.upper.map((r) => r.name)).toEqual(["Semifinals", "Grand final"]);
  });

  test("the last bracket gives the places", () => {
    const fates = read.steps[1]!.pools[0]!.fates;
    expect(fates.T1).toEqual({ state: "won", place: "1st" });
    expect(fates.T5!.place).toBe("2nd");
    expect(fates.T6!.place).toBe("3rd");
    expect(fates.T2!.place).toBe("4th");
    expect(stakesOf(read, sf1.id)).toEqual({
      win: "To the grand final",
      lose: "Plays for third place",
    });
    expect(stakesOf(read, final.id)).toEqual({ win: "Wins the event", lose: "Second place" });
  });
});

describe("a group of four played as a bracket", () => {
  const ids = teams(4);
  const o1 = game("r", "ga", "2026-06-01T10:00:00Z", "T1", "T4");
  const o2 = game("r", "ga", "2026-06-01T14:00:00Z", "T2", "T3");
  const winners = game("r", "ga", "2026-06-02T10:00:00Z", "T1", "T2");
  const elimination = game("r", "ga", "2026-06-02T14:00:00Z", "T3", "T4");
  o1.next = { winner: winners.id, loser: elimination.id };
  o2.next = { winner: winners.id, loser: elimination.id };
  const group = stage("ga", "Group A", [o1, o2, winners, elimination], {
    format: "double-elim",
    rounds: [
      { id: "o", name: "Opening matches", short: "O", matchIds: [o1.id, o2.id] },
      { id: "e", name: "Elimination Match", short: "E", matchIds: [elimination.id] },
      { id: "w", name: "Winners Match", short: "W", matchIds: [winners.id] },
    ],
  });
  const semi = game("r", "po", "2026-06-04T10:00:00Z", "T1", null, "later");
  const quarter = game("r", "po", "2026-06-03T10:00:00Z", "T2", "T3", "later");
  quarter.next = { winner: semi.id };
  const playoffs = stage("po", "Playoffs", [quarter, semi], {
    format: "single-elim",
    rounds: [
      { id: "q", name: "Quarterfinals", short: "QF", matchIds: [quarter.id] },
      { id: "s", name: "Semifinals", short: "SF", matchIds: [semi.id] },
    ],
  });
  const t = event("r", "Rivals", "cs2", [group, playoffs]);
  const atlas = new Atlas(
    world({ matches: [o1, o2, winners, elimination, quarter, semi], tournaments: [t] }, ids, "cs2"),
  );
  const read = readEvent(atlas, "r", NOW)!;

  test("the losers' match is an elimination match, not one for third place", () => {
    const pool = read.steps[0]!.pools[0]!;
    const tree = pool.trees[0]!;
    expect(pool.kind).toBe("Group");
    expect(tree.third).toBeUndefined();
    expect(tree.lower.map((r) => r.matchIds)).toEqual([[elimination.id]]);
  });

  test("everyone's way on is named for the round they come in at", () => {
    const fates = read.steps[0]!.pools[0]!.fates;
    expect(fates.T1).toEqual({ state: "through", to: "Semifinals" });
    expect(fates.T2).toEqual({ state: "through", to: "Quarterfinals" });
    expect(fates.T3).toEqual({ state: "through", to: "Quarterfinals" });
    expect(fates.T4!.state).toBe("out");
  });
});

describe("a chess event its source keeps in several broadcasts", () => {
  const ids = teams(8, "P");
  const part = (id: string, name: string, s: Stage) =>
    event(id, `Open: ${name}`, "chess", [s], { series: "Open" });
  // Two groups of four, everyone once; then the two best of each in one bracket of four, the
  // rest in another, each kept as "semifinals" and "finals" by the source.
  const rr = (tid: string, group: string[]) => {
    const out: Match[] = [];
    let day = 1;
    for (let i = 0; i < group.length; i++)
      for (let j = i + 1; j < group.length; j++)
        out.push(game(tid, "rounds", `2026-06-0${day++}T10:00:00Z`, group[i]!, group[j]!));
    return out;
  };
  const a = rr("ga", ids.slice(0, 4));
  const b = rr("gb", ids.slice(4));
  const rounds = (matches: Match[]): Partial<Stage> => ({
    format: "round-robin",
    rounds: [1, 2, 3].map((n) => ({
      id: `r${n}`,
      name: `Round ${n}`,
      short: `R${n}`,
      matchIds: matches.slice((n - 1) * 2, n * 2).map((m) => m.id),
    })),
  });
  const armageddon = game("sf", "matches", "2026-06-10T10:00:00Z", "P1", "P6", "b", {
    bestOf: 3,
    games: [
      { label: "Game 1", status: "finished", winner: 1, firstSide: 0, points: [0, 4] },
      { label: "Game 2", status: "finished", winner: 0, firstSide: 1, points: [4, 0] },
      // Drawn with White: Black, the second side, takes the match.
      { label: "Armageddon", status: "finished", winner: "draw", firstSide: 0, points: [0.5, 0.5] },
    ],
  });
  const semis = [
    armageddon,
    game("sf", "matches", "2026-06-10T10:00:00Z", "P5", "P2"),
    game("sf", "matches", "2026-06-10T10:00:00Z", "P3", "P8"),
    game("sf", "matches", "2026-06-10T10:00:00Z", "P7", "P4"),
  ];
  const finals = [
    game("f", "matches", "2026-06-12T10:00:00Z", "P6", "P5"),
    game("f", "matches", "2026-06-12T10:00:00Z", "P1", "P2"),
    game("f", "matches", "2026-06-12T10:00:00Z", "P3", "P7"),
    game("f", "matches", "2026-06-12T10:00:00Z", "P8", "P4"),
  ];
  const tournaments = [
    part("ga", "Group Stage: A", stage("rounds", "Round robin", a, rounds(a))),
    part("gb", "Group Stage: B", stage("rounds", "Round robin", b, rounds(b))),
    part("sf", "Semifinals", stage("matches", "Matches", semis)),
    part("f", "Finals", stage("matches", "Matches", finals)),
  ];
  const atlas = new Atlas(
    world({ matches: [...a, ...b, ...semis, ...finals], tournaments }, ids, "chess"),
  );
  const read = readEvent(atlas, "sf", NOW)!;

  test("an armageddon settles a match, and Black takes it when it is drawn", () => {
    expect(winnerOf(armageddon)).toBe(1);
  });

  test("the broadcasts are one event: the groups, then the knockout", () => {
    expect(read.name).toBe("Open");
    expect(read.sections).toHaveLength(1);
    expect(read.steps.map((s) => [s.name, s.pools.length])).toEqual([
      ["Group Stage", 2],
      ["Knockout", 1],
    ]);
    expect(read.at).toBe(1);
  });

  test("semifinals and finals are brackets that play for places", () => {
    const pool = read.steps[1]!.pools[0]!;
    expect(pool.trees.map((t) => t.title)).toEqual(["Places 1 to 4", "Places 5 to 8"]);
    const top = pool.trees[0]!;
    expect(top.upper.map((r) => r.name)).toEqual(["Semifinals", "Final"]);
    expect(top.third).toBe(finals[1]!.id);
    // Who went on is who played the final, whatever the points of the semifinal say.
    expect(top.winners[armageddon.id]).toBe(1);
  });

  test("every place of the event is given", () => {
    const fates = read.steps[1]!.pools[0]!.fates;
    expect(fates.P6).toEqual({ state: "won", place: "1st" });
    expect(["P5", "P1", "P2", "P3", "P7", "P8", "P4"].map((id) => fates[id]!.place)).toEqual([
      "2nd",
      "3rd",
      "4th",
      "5th",
      "6th",
      "7th",
      "8th",
    ]);
    expect(read.steps[0]!.pools[0]!.fates.P1).toEqual({ state: "through", to: "Places 1 to 4" });
  });
});

describe("what is not known is not drawn", () => {
  test("a chess event played by teams is a list of its boards", () => {
    const ids = teams(12, "P");
    const matches = [0, 1, 2].flatMap((round) =>
      [0, 1, 2, 3, 4, 5].map((i) =>
        game("league", "rounds", `2026-06-0${round + 1}T10:00:00Z`, ids[i]!, ids[11 - i]!),
      ),
    );
    const t = event("league", "Team League", "chess", [
      stage("rounds", "Round robin", matches, {
        format: "round-robin",
        explainer: "4-team round robin",
      }),
    ]);
    const read = readEvent(
      new Atlas(world({ matches, tournaments: [t] }, ids, "chess")),
      "league",
      NOW,
    )!;
    const pool = read.steps[0]!.pools[0]!;
    expect(pool.shape).toBe("list");
    expect(pool.fates).toEqual({});
  });

  test("a round robin with far more players than rounds is a Swiss, whatever it is called", () => {
    const ids = teams(12, "P");
    const round = (n: number, shift: number) =>
      [0, 1, 2, 3, 4, 5].map((i) =>
        game(
          "open",
          "rounds",
          `2026-06-0${n}T10:00:00Z`,
          ids[i]!,
          ids[6 + ((i + shift) % 6)]!,
          "draw",
        ),
      );
    const all = [round(1, 0), round(2, 1), round(3, 2)];
    const s = stage("rounds", "Round robin", all.flat(), {
      format: "round-robin",
      rounds: all.map((ms, i) => ({
        id: `r${i}`,
        name: `Round ${i + 1}`,
        short: `R${i + 1}`,
        matchIds: ms.map((m) => m.id),
      })),
    });
    const t = event("open", "Open", "chess", [s]);
    const read = readEvent(
      new Atlas(world({ matches: all.flat(), tournaments: [t] }, ids, "chess")),
      "open",
      NOW,
    )!;
    expect(read.steps[0]!.pools[0]!.table!.kind).toBe("swiss");
  });
});

describe("a lower bracket that begins before anyone drops into it", () => {
  // RLCS Major Paris 2026 as PandaScore links it: four teams from the groups play two lower
  // rounds before the losers of the upper quarterfinals join them.
  const ids = teams(12);
  const at = (day: number, hour: number) => `2026-05-2${day}T${10 + hour}:00:00Z`;
  const lr1 = [0, 1, 2, 3].map((i) => game("major", "po", at(2, i), ids[4 + i]!, ids[8 + i]!));
  const uqf = [0, 1].map((i) => game("major", "po", at(3, i), ids[i]!, ids[2 + i]!));
  const lr2 = [0, 1].map((i) => game("major", "po", at(3, 2 + i), ids[4 + i]!, ids[6 + i]!));
  const lqf = [0, 1].map((i) => game("major", "po", at(4, i), ids[2 + i]!, ids[4 + i]!));
  const sf = [0, 1].map((i) => game("major", "po", at(4, 2 + i), ids[i]!, ids[2 + i]!));
  const gf = game("major", "po", at(4, 5), ids[0]!, ids[1]!);
  lr1.forEach((m, i) => (m.next = { winner: lr2[i >> 1]!.id }));
  lr2.forEach((m, i) => (m.next = { winner: lqf[i]!.id }));
  uqf.forEach((m, i) => (m.next = { winner: sf[i]!.id, loser: lqf[i]!.id }));
  lqf.forEach((m, i) => (m.next = { winner: sf[1 - i]!.id }));
  sf.forEach((m) => (m.next = { winner: gf.id }));
  const round = (id: string, name: string, ms: Match[]) => ({
    id,
    name,
    short: id,
    matchIds: ms.map((m) => m.id),
  });
  const all = [...lr1, ...uqf, ...lr2, ...lqf, ...sf, gf];
  const playoffs = stage("po", "Playoffs", all, {
    format: "double-elim",
    rounds: [
      round("lr1", "Lower bracket round 1 match", lr1),
      round("uqf", "Upper bracket quarterfinals", uqf),
      round("lr2", "Lower bracket round 2 match", lr2),
      round("lqf", "Lower bracket quarterfinals", lqf),
      round("sf", "Semifinals", sf),
      round("gf", "Grand final", [gf]),
    ],
  });
  const t = event("major", "RLCS Major", "rocket-league", [playoffs]);
  const read = readEvent(
    new Atlas(world({ matches: all, tournaments: [t] }, ids, "rocket-league")),
    "major",
    NOW,
  )!;

  test("its first rounds are below the line, in order", () => {
    const tree = read.steps[0]!.pools[0]!.trees[0]!;
    expect(tree.upper.map((r) => r.name)).toEqual(["Quarterfinals", "Semifinals", "Grand final"]);
    expect(tree.lower.map((r) => r.name)).toEqual(["Round 1", "Round 2", "Quarterfinals"]);
  });
});

describe("a race kept in two parts, one heat each", () => {
  const ids = teams(8, "D");
  const heat = (tid: string, at: string, field: string[]): Match => ({
    ...game(tid, "heat", at, null, null),
    sides: field.map((competitorId) => ({ competitorId })),
    games: [],
  });
  const qualifier = heat("q", "2026-06-10T10:00:00Z", ids);
  const final = heat("f", "2026-06-11T10:00:00Z", ids.slice(0, 4));
  const part = (id: string, name: string, m: Match) =>
    event(id, `Cup: ${name}`, "trackmania", [stage("heat", "Heat", [m], { format: "cup" })], {
      series: "Cup",
    });
  const atlas = new Atlas(
    world(
      {
        matches: [qualifier, final],
        tournaments: [part("q", "Qualifier", qualifier), part("f", "Final", final)],
      },
      ids,
      "trackmania",
    ),
  );
  const read = readEvent(atlas, "q", NOW)!;

  test("only the last part's heat takes the event", () => {
    expect(read.steps.map((s) => s.pools[0]!.how)).toEqual([
      "the winner of each match goes through",
      "four players, the winner takes the event",
    ]);
  });
});
