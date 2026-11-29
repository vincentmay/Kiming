import { describe, expect, test } from "vite-plus/test";
import {
  type Played,
  type Tenure,
  careerOf,
  mergeTenures,
  movesOf,
  runsOf,
  settle,
} from "../src/rosters.ts";
import { buildSampleWorld, sampleTenures } from "../src/sample/index.ts";

/** An event the team played, with who played it. */
const event = (from: string, to: string, who: string[], minor?: boolean): Played => ({
  from,
  to,
  who,
  src: "events",
  ...(minor && { minor }),
});
/** One match counted by Valve's ranking. */
const match = (day: string, who: string[]): Played => ({ from: day, to: day, who, src: "valve" });

const today = "2026-11-28";
const five = ["a", "b", "c", "d", "e"];

describe("runs of play", () => {
  test("a run goes from the first event played to the last", () => {
    const runs = runsOf(
      [
        event("2024-02-01", "2024-02-10", five),
        event("2024-04-01", "2024-04-12", five),
        event("2024-06-01", "2024-06-09", five),
      ],
      today,
    );
    expect(runs.get("a")).toEqual([
      expect.objectContaining({
        first: "2024-02-01",
        firstBy: "events",
        // The team's first line-up Kiming has: when the player came is not known.
        edge: true,
        to: "2024-06-09",
        toBy: "events",
      }),
    ]);
  });

  test("one event missed is a stand-in, not a departure", () => {
    const runs = runsOf(
      [
        event("2024-02-01", "2024-02-10", five),
        event("2024-03-01", "2024-03-05", ["x", "b", "c", "d", "e"]),
        event("2024-06-01", "2024-06-09", five),
      ],
      today,
    );
    expect(runs.get("a")).toHaveLength(1);
    expect(runs.get("x")).toEqual([
      expect.objectContaining({ first: "2024-03-01", to: "2024-03-05", edge: false }),
    ]);
  });

  test("two events missed over a month or more end the run, and coming back starts another", () => {
    const runs = runsOf(
      [
        event("2023-01-10", "2023-01-20", five),
        event("2023-03-01", "2023-03-10", ["x", "b", "c", "d", "e"]),
        event("2023-05-01", "2023-05-10", ["x", "b", "c", "d", "e"]),
        event("2023-08-01", "2023-08-10", five),
      ],
      today,
    );
    expect(runs.get("a")?.map((r) => [r.first, r.to])).toEqual([
      ["2023-01-10", "2023-01-20"],
      ["2023-08-01", "2023-08-10"],
    ]);
  });

  test("nothing after today counts, and an event under way has been played up to today", () => {
    const runs = runsOf(
      [event("2026-11-20", "2026-12-06", five), event("2026-12-20", "2026-12-22", ["z"])],
      today,
    );
    expect(runs.get("a")?.[0]?.to).toBe(today);
    expect(runs.has("z")).toBe(false);
  });

  test("Valve's match days are finer than an event's first and last day", () => {
    const runs = runsOf(
      [
        event("2025-03-01", "2025-03-16", five),
        match("2025-03-04", five),
        match("2025-05-20", five),
        event("2025-05-18", "2025-05-25", five),
      ],
      today,
    );
    expect(runs.get("a")?.[0]).toMatchObject({
      first: "2025-03-04",
      firstBy: "valve",
      to: "2025-05-20",
      toBy: "valve",
    });
  });

  test("an event before Valve's files begin keeps its own first day", () => {
    const runs = runsOf(
      [event("2022-06-01", "2022-06-10", five), match("2024-03-04", five)],
      today,
    );
    expect(runs.get("a")?.[0]).toMatchObject({ first: "2022-06-01", firstBy: "events" });
  });
});

describe("merging the sources", () => {
  const played = [
    event("2020-01-15", "2020-01-25", five),
    event("2020-05-01", "2020-05-10", five),
    event("2021-02-01", "2021-02-10", five),
  ];

  test("days a source dates beat days worked out from playing", () => {
    const merged = mergeTenures({
      team: "T",
      game: "lol",
      played,
      dated: [{ player: "a", from: "2019-12-08", to: "2021-03-02", src: "leaguepedia" }],
      today,
    });
    const a = merged.find((t) => t.player === "a")!;
    expect(a).toMatchObject({
      from: "2019-12-08",
      fromBy: "leaguepedia",
      first: "2020-01-15",
      firstBy: "events",
      to: "2021-03-02",
      toBy: "leaguepedia",
      last: "2021-02-10",
      lastBy: "events",
    });
    // Dated, the start is known, whatever Kiming's own record says.
    expect(a.firstEdge).toBeUndefined();
    expect(a.sources.sort()).toEqual(["events", "leaguepedia"]);
    // The others are known only from playing.
    const b = merged.find((t) => t.player === "b")!;
    expect(b).toMatchObject({
      first: "2020-01-15",
      firstBy: "events",
      firstEdge: true,
      to: "2021-02-10",
      toBy: "events",
      sources: ["events"],
    });
    // A day played is never a join.
    expect(b.from).toBeUndefined();
    expect(b.fromBy).toBeUndefined();
  });

  test("stretches a source splits by status (signed, inactive, signed again) are one", () => {
    const merged = mergeTenures({
      team: "T",
      game: "lol",
      played,
      dated: [
        { player: "a", from: "2019-12-08", to: "2020-02-17", src: "leaguepedia" },
        { player: "a", from: "2020-02-17", to: "2020-07-05", src: "leaguepedia" },
        { player: "a", from: "2020-07-05", open: true, src: "leaguepedia" },
      ],
      today,
    });
    const mine = merged.filter((t) => t.player === "a");
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ from: "2019-12-08", toBy: "leaguepedia" });
    expect(mine[0]!.to).toBeUndefined();
  });

  test("a dated stretch with no play on record stands by itself", () => {
    const merged = mergeTenures({
      team: "T",
      game: "lol",
      played,
      dated: [{ player: "old", from: "2013-02-12", to: "2013-11-12", src: "leaguepedia" }],
      today,
    });
    expect(merged.find((t) => t.player === "old")).toMatchObject({
      from: "2013-02-12",
      to: "2013-11-12",
      sources: ["leaguepedia"],
    });
  });

  test("a player on the roster now has their latest stretch left open", () => {
    const merged = mergeTenures({
      team: "T",
      game: "cs2",
      played,
      current: [{ player: "a", role: "AWPer" }, { player: "new" }],
      today,
    });
    expect(merged.find((t) => t.player === "a")).toMatchObject({ toBy: "roster", role: "AWPer" });
    expect(merged.find((t) => t.player === "a")!.to).toBeUndefined();
    expect(merged.find((t) => t.player === "new")).toEqual({
      id: "T|new|0",
      team: "T",
      player: "new",
      game: "cs2",
      toBy: "roster",
      sources: ["roster"],
    });
  });

  test("a leave a source dates beats a roster that has not caught up", () => {
    const merged = mergeTenures({
      team: "T",
      game: "lol",
      played,
      dated: [{ player: "a", from: "2019-12-08", to: "2021-03-02", src: "leaguepedia" }],
      current: [{ player: "a" }],
      today,
    });
    expect(merged.find((t) => t.player === "a")?.to).toBe("2021-03-02");
  });

  test("Valve's day for the start of the current line-up is a day played, not a join", () => {
    const merged = mergeTenures({
      team: "T",
      game: "cs2",
      played,
      current: [{ player: "a", since: "2020-01-18", by: "valve" }],
      today,
    });
    const a = merged.find((t) => t.player === "a")!;
    expect(a).toMatchObject({ first: "2020-01-18", firstBy: "valve" });
    expect(a.from).toBeUndefined();
    expect(a.firstEdge).toBeUndefined();
  });

  test("a dated join long before Kiming's record is the start, and takes in every run since", () => {
    // Faker: in T1 since 2019 by the wiki; Kiming's matches begin in 2026, with a gap.
    const merged = mergeTenures({
      team: "T1",
      game: "lol",
      played: [
        event("2026-01-14", "2026-03-01", ["faker", "b"]),
        event("2026-04-01", "2026-05-01", ["b"]),
        event("2026-06-01", "2026-06-20", ["b"]),
        event("2026-09-01", "2026-11-09", ["faker", "b"]),
      ],
      current: [{ player: "faker", role: "Mid", since: "2019-12-08", by: "leaguepedia" }],
      today,
    });
    const mine = merged.filter((t) => t.player === "faker");
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({
      from: "2019-12-08",
      fromBy: "leaguepedia",
      first: "2026-01-14",
      role: "Mid",
    });
    expect(mine[0]!.to).toBeUndefined();
    expect(movesOf(mine).map((m) => [m.kind, m.date, m.by])).toEqual([
      ["join", "2019-12-08", "leaguepedia"],
    ]);
  });

  test("a player first seen in the team's first line-up on record has no join", () => {
    const merged = mergeTenures({
      team: "T",
      game: "cs2",
      played: [
        event("2026-01-10", "2026-01-20", ["a", "b"]),
        event("2026-03-01", "2026-03-05", ["a", "c"]),
      ],
      current: [{ player: "a" }, { player: "c" }],
      today,
    });
    const moves = movesOf(merged);
    // c first played in March, after the team had played without them: that is news.
    expect(moves.filter((m) => m.kind === "join").map((m) => [m.player, m.date, m.by])).toEqual([
      ["c", "2026-03-01", "events"],
    ]);
    expect(merged.find((t) => t.player === "a")).toMatchObject({ firstEdge: true });
  });

  test("tier C and D events alone mark a stretch as minor", () => {
    const merged = mergeTenures({
      team: "T",
      game: "cs2",
      played: [event("2024-01-01", "2024-01-03", ["m"], true)],
      today,
    });
    expect(merged[0]?.minor).toBe(true);
  });

  test("the same evidence gives the same stretches, ids included", () => {
    const input = { team: "T", game: "cs2" as const, played, today };
    expect(mergeTenures(input)).toEqual(mergeTenures({ ...input, played: [...played].reverse() }));
  });
});

/** A stretch, for the tests of moves. */
const stretch = (t: Partial<Tenure> & Pick<Tenure, "team" | "player">, n = 0): Tenure => ({
  id: `${t.team}|${t.player}|${n}`,
  game: "cs2",
  sources: ["events"],
  ...t,
});

describe("moves", () => {
  test("a transfer: a leave from one team and a join at the next, each naming the other", () => {
    const a = stretch({
      team: "A",
      player: "p",
      first: "2022-01-01",
      to: "2023-12-20",
      firstBy: "events",
      toBy: "events",
    });
    const b = stretch({
      team: "B",
      player: "p",
      first: "2024-01-15",
      firstBy: "valve",
      toBy: "roster",
    });
    expect(movesOf([a, b])).toEqual([
      expect.objectContaining({
        kind: "join",
        team: "B",
        date: "2024-01-15",
        other: "A",
        by: "valve",
      }),
      expect.objectContaining({ kind: "leave", team: "A", date: "2023-12-20", other: "B" }),
      expect.objectContaining({ kind: "join", team: "A", date: "2022-01-01" }),
    ]);
    // A team's own moves name the other team only from the stretches around them.
    expect(movesOf([b], [a])[0]).toMatchObject({ kind: "join", other: "A" });
    expect(movesOf([b])[0]?.other).toBeUndefined();
  });

  test("where a player went is a source's name for the team when Kiming lacks the team", () => {
    const a = stretch({
      team: "A",
      player: "p",
      from: "2022-01-01",
      to: "2023-12-20",
      fromBy: "leaguepedia",
      toBy: "leaguepedia",
      next: "Some Academy",
    });
    expect(movesOf([a])[0]).toMatchObject({ kind: "leave", otherName: "Some Academy" });
  });

  test("a loan: away from a team the player stays signed to, and back", () => {
    const home = stretch({
      team: "A",
      player: "p",
      from: "2021-01-01",
      fromBy: "leaguepedia",
      toBy: "leaguepedia",
      sources: ["leaguepedia"],
    });
    const away = stretch({
      team: "B",
      player: "p",
      first: "2022-03-01",
      to: "2022-08-01",
      firstBy: "events",
      toBy: "events",
    });
    const moves = movesOf([away], [home]);
    expect(moves).toEqual([
      expect.objectContaining({ kind: "leave", team: "B", other: "A", loan: true }),
      expect.objectContaining({ kind: "join", team: "B", other: "A", loan: true }),
    ]);
  });

  test("a stretch only the roster keeps open ends where the player has since played elsewhere", () => {
    const stale = stretch({
      team: "A",
      player: "p",
      first: "2022-01-01",
      last: "2023-11-30",
      lastBy: "events",
      firstBy: "events",
      toBy: "roster",
    });
    const now = stretch({
      team: "B",
      player: "p",
      first: "2024-01-10",
      firstBy: "events",
      toBy: "roster",
    });
    const [b, a] = careerOf([stale, now]);
    expect(b).toMatchObject({ team: "B" });
    expect(b?.to).toBeUndefined();
    expect(a).toMatchObject({ team: "A", to: "2023-11-30", toBy: "events" });
    // A source that says the player is still signed is believed.
    const signed = { ...stale, toBy: "leaguepedia" as const };
    expect(settle([signed, now]).find((t) => t.team === "A")?.to).toBeUndefined();
  });

  test("a return to a team is a second stretch with its own join", () => {
    const merged = mergeTenures({
      team: "A",
      game: "cs2",
      played: [
        event("2023-01-10", "2023-01-20", five),
        event("2023-03-01", "2023-03-10", ["x", "b", "c", "d", "e"]),
        event("2023-05-01", "2023-05-10", ["x", "b", "c", "d", "e"]),
        event("2023-08-01", "2023-08-10", five),
      ],
      today,
    });
    const moves = movesOf(merged.filter((t) => t.player === "a"));
    // The first run begins with the first line-up on record: it has a leave, and no join.
    expect(moves.map((m) => [m.kind, m.date])).toEqual([
      ["leave", "2023-08-10"],
      ["join", "2023-08-01"],
      ["leave", "2023-01-20"],
    ]);
  });
});

describe("the sample's roster history", () => {
  const world = buildSampleWorld();
  const tenures = sampleTenures(world);
  const of = (player: string) => tenures.filter((t) => t.player === player);

  test("a transfer between two of the sample's teams is a move with both ends", () => {
    const moves = movesOf(of("cs2-m0nesy"));
    expect(moves.find((m) => m.kind === "join" && m.team === "cs2-falcons")).toMatchObject({
      other: "cs2-g2",
      by: "valve",
    });
    expect(moves.find((m) => m.kind === "leave" && m.team === "cs2-g2")).toMatchObject({
      other: "cs2-falcons",
    });
  });

  test("a League player's dated stretches, a return to an old team among them", () => {
    const ruler = careerOf(of("lol-ruler"));
    expect(ruler.map((t) => [t.team, t.from, t.to, t.fromBy])).toEqual([
      ["lol-geng", "2025-11-20", undefined, "leaguepedia"],
      ["lol-geng", "2016-12-01", "2022-11-18", "leaguepedia"],
    ]);
    expect(movesOf(of("lol-ruler")).find((m) => m.kind === "leave")?.otherName).toBe("JD Gaming");
  });

  test("everyone on a roster now has an open stretch there", () => {
    for (const s of world.stints.filter((x) => !x.to && x.from)) {
      const open = tenures.find((t) => t.player === s.playerId && t.team === s.teamId && !t.to);
      expect(open, `${s.playerId} at ${s.teamId}`).toBeDefined();
    }
  });
});
