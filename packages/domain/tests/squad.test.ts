import { readFileSync } from "node:fs";
import { describe, expect, test } from "vite-plus/test";
import { type Squad, contractOf, positionIndex, squadView } from "../src/squad.ts";
import { rowsOf } from "../src/sources/leaguepedia.ts";
import {
  type LpContract,
  type LpNow,
  type LpNowChange,
  changesUrl,
  contractsUrl,
  nowUrl,
  readSquad,
  sourceOf,
  squadSince,
} from "../src/sources/leaguepedia-roster.ts";

/**
 * Answers Leaguepedia gave on 2026-11-30 for T1 and Gen.G, to the very addresses `nowUrl`,
 * `contractsUrl` and `changesUrl` build: the off-season of 2026, with Zeus back at T1.
 */
const fixture = <T>(name: string): T[] =>
  rowsOf<T>(
    JSON.parse(
      readFileSync(new URL(`./fixtures/leaguepedia-squad-${name}.json`, import.meta.url), "utf8"),
    ),
  );
const rows = {
  now: fixture<LpNow>("now"),
  contracts: fixture<LpContract>("contracts"),
  changes: fixture<LpNowChange>("changes"),
};
const today = "2026-11-30";
const since = "2026-06-03";
const t1 = readSquad({ id: "lol-t1", name: "T1", short: "T1", wiki: "T1" }, rows, since);
const geng = readSquad({ id: "lol-geng", name: "Gen.G", short: "GEN", wiki: "Gen.G" }, rows, since);
const words = (url: string) => decodeURIComponent(url.replaceAll("+", " "));

describe("the questions asked", () => {
  test("now: the unbroken stretch, the role of its latest change, current or ended lately", () => {
    const url = words(nowUrl(["T1", "Gen.G"], since));
    expect(url).toContain("tables=TenuresUnbroken=TU,Tenures=T,RosterChanges=RC");
    expect(url).toContain("TU.Team IN ('T1','Gen.G')");
    expect(url).toContain("TU.DateLeave>='2026-06-03'");
    expect(url).toContain("TU.ContractEnd=contract");
  });

  test("contracts and changes are asked per team, changes since a day", () => {
    expect(words(contractsUrl(["T1"]))).toContain("Team IN ('T1')");
    expect(contractsUrl(["T1"], 500)).toMatch(/&offset=500$/);
    expect(words(changesUrl(["T1"], since))).toContain("Date_Sort>='2026-06-03'");
  });

  test("a quote in a team's name cannot end the question", () => {
    expect(words(contractsUrl(["Team 'X'"]))).toContain("'Team \\'X\\''");
  });

  test("changes are read some six months back", () => {
    expect(squadSince(today)).toBe("2026-06-03");
  });
});

describe("T1 in the off-season of 2026", () => {
  const view = squadView(t1, today);

  test("the line-up by position: Zeus back at top, Doran gone", () => {
    expect(view.lineup.map((m) => [m.name, m.role])).toEqual([
      ["Zeus", "Top"],
      ["Oner", "Jungle"],
      ["Faker", "Mid"],
      ["Peyz", "Bot"],
      ["Keria", "Support"],
    ]);
    expect(view.bench).toEqual([]);
  });

  test("Faker's role is Mid, not 'Mid/Part-Owner'; he is in the team since 2019", () => {
    const faker = t1.members.find((m) => m.name === "Faker")!;
    expect(faker.role).toBe("Mid");
    expect(faker.since).toBe("2019-12-08");
  });

  test("contracts as the wiki has them, and none made up for Zeus", () => {
    const of = (name: string) =>
      contractOf(
        t1.members.find((m) => m.name === name)!,
        today,
      ) ?? null;
    expect(of("Faker")).toEqual({ kind: "until", day: "2029-11-19" });
    expect(of("Keria")).toEqual({ kind: "until", day: "2029-11-19" });
    expect(of("Oner")).toEqual({ kind: "until", day: "2028-11-20" });
    expect(of("Peyz")).toEqual({ kind: "until", day: "2028-11-20" });
    // His contracts from 2023 and 2024 were of his first stretch in T1.
    expect(of("Zeus")).toBeNull();
  });

  test("Zeus returns: he had been in T1 before", () => {
    expect(t1.members.find((m) => m.name === "Zeus")?.returning).toBe(true);
    const zeus = view.announced.find((m) => m.name === "Zeus")!;
    expect(zeus).toMatchObject({ kind: "join", date: "2026-11-25", role: "Top", returning: true });
    expect(zeus.source?.url).toMatch(/^https:\/\/x\.com\/T1LoL\/status\//);
  });

  test("Easyhoon's contract ran to 16 Nov, but its extension a week later says it goes on", () => {
    const easyhoon = t1.members.find((m) => m.name === "Easyhoon")!;
    expect(contractOf(easyhoon, today)).toEqual({ kind: "extended", day: "2026-11-23" });
    expect(view.announced.find((m) => m.name === "Easyhoon")?.kind).toBe("extend");
  });

  test("the staff: the head coach first; streamers and the chief executive are left out", () => {
    expect(view.staff.map((m) => [m.name, m.role])).toEqual([
      ["Roach", "Head Coach"],
      ["Easyhoon", "Coach"],
      ["UmTi", "Coach"],
    ]);
    const names = t1.members.map((m) => m.name);
    for (const aside of ["Bang", "Flame", "Joe Marsh", "Wolf"]) expect(names).not.toContain(aside);
  });

  test("who left, with where to; the wiki's mark of retirement alone is not said", () => {
    expect(view.left.map((m) => [m.date, m.name, m.next ?? null])).toEqual([
      ["2026-11-21", "kkOma", null],
      ["2026-11-21", "Mata", null],
      ["2026-11-21", "Tom", null],
      ["2026-11-19", "Doran", "Dplus Kia"],
    ]);
    expect(view.left.some((m) => m.retired || m.free)).toBe(false);
  });

  test("streamers' joins and leaves are no news of the roster", () => {
    expect(t1.moves.every((m) => !/stream/i.test(m.role ?? ""))).toBe(true);
  });
});

describe("Gen.G", () => {
  const view = squadView(geng, today);

  test("three new players announced on one day", () => {
    expect(view.announced.map((m) => [m.name, m.kind, m.date])).toEqual([
      ["Cloud", "join", "2026-11-24"],
      ["Sharvel", "join", "2026-11-24"],
      ["Siwoo", "join", "2026-11-24"],
    ]);
  });

  test("Duro left and the wiki has him in no team since: a free agent", () => {
    expect(view.left.find((m) => m.name === "Duro")).toMatchObject({ kind: "leave", free: true });
    expect(view.left.find((m) => m.name === "Kiin")).toMatchObject({
      next: "Hanwha Life Esports",
    });
    expect(view.left.find((m) => m.name === "Kiin")?.free).toBeUndefined();
  });

  test("Chovy signed again days after his contract ran out: not a return", () => {
    expect(geng.members.find((m) => m.name === "Chovy")?.returning).toBeUndefined();
    // Ruler played for Gen.G until 2022 and came back in 2024.
    expect(geng.members.find((m) => m.name === "Ruler")?.returning).toBe(true);
  });

  test("the rows of one team never leak into another's", () => {
    const names = new Set(t1.members.map((m) => m.name));
    expect(geng.members.some((m) => names.has(m.name))).toBe(false);
  });
});

describe("how a contract stands", () => {
  test("until a day, then expired from the day after", () => {
    expect(contractOf({ contract: "2026-11-30" }, today)).toEqual({
      kind: "until",
      day: "2026-11-30",
    });
    expect(contractOf({ contract: "2026-11-16" }, today)).toEqual({
      kind: "expired",
      day: "2026-11-16",
    });
  });

  test("an extension after the end beats it; one before a later end does not", () => {
    expect(contractOf({ contract: "2026-11-16", extended: "2026-11-23" }, today)?.kind).toBe(
      "extended",
    );
    expect(contractOf({ contract: "2028-11-20", extended: "2026-07-07" }, today)?.kind).toBe(
      "until",
    );
  });

  test("words where the wiki has no day, and nothing where it has nothing", () => {
    expect(contractOf({ contractText: "End of season" }, today)).toEqual({
      kind: "text",
      text: "End of season",
    });
    expect(contractOf({}, today)).toBeUndefined();
  });
});

describe("the change kinds", () => {
  const change = (over: Partial<LpNowChange>): LpNowChange => ({
    id: "x",
    date: "2026-11-20 00:00:00",
    player: "A",
    team: "T1",
    direction: "Join",
    role: "Mid",
    modifier: "",
    status: "",
    preload: "join",
    news: "News/2026-11-20_1",
    source: "",
    ...over,
  });
  const read = (changes: LpNowChange[], now: LpNow[] = []) =>
    readSquad(
      { id: "t", name: "T1", short: "T1", wiki: "T1" },
      { now, contracts: [], changes },
      since,
    ).moves;

  test("a leave and a join of one news item are one change: a role swap", () => {
    expect(
      read([
        change({ direction: "Leave", role: "Jungle", preload: "role_swap" }),
        change({ role: "Mid", preload: "role_swap" }),
      ]),
    ).toMatchObject([{ kind: "role", role: "Mid", was: "Jungle" }]);
  });

  test("a contract that ran out, a retirement, a team renamed", () => {
    expect(read([change({ direction: "Leave", preload: "expire" })])).toMatchObject([
      { kind: "leave", expired: true },
    ]);
    expect(read([change({ direction: "Leave", preload: "retirement" })])).toMatchObject([
      { kind: "retire", retired: true },
    ]);
    expect(
      read([
        change({ direction: "Leave", preload: "team_rename" }),
        change({ preload: "team_rename" }),
      ]),
    ).toEqual([]);
  });

  test("a join known only from Riot's contract database is marked so", () => {
    expect(read([change({ preload: "gcd_join" })])).toMatchObject([
      { kind: "join", registered: true },
    ]);
  });

  test("a stand-in's join keeps that standing", () => {
    expect(read([change({ preload: "join_as_temp_sub", status: "temp_sub" })])).toMatchObject([
      { kind: "join", standing: "temp_sub" },
    ]);
  });
});

describe("the order of a line-up", () => {
  test("top to support, whatever the spelling", () => {
    expect(["Support", "ADC", "Middle", "Jungler", "Top"].map(positionIndex)).toEqual([
      4, 3, 2, 1, 0,
    ]);
    expect(positionIndex("Head Coach")).toBe(-1);
  });

  test("substitutes and the inactive wait behind the line-up", () => {
    const squad: Squad = {
      team: "t",
      page: "T",
      moves: [],
      members: [
        { name: "B", page: "B", role: "Mid", standing: "sub" },
        { name: "A", page: "A", role: "Mid" },
        { name: "C", page: "C", role: "Top", standing: "inactive" },
      ],
    };
    const view = squadView(squad, today);
    expect(view.lineup.map((m) => m.name)).toEqual(["A"]);
    expect(view.bench.map((m) => m.name)).toEqual(["C", "B"]);
  });
});

describe("the wiki's citations", () => {
  test("the first address, with its title", () => {
    expect(
      sourceOf(
        "https://x.com/T1LoL/status/1;;;T1's X Post;;;x.com;;;;;;ref;;;;;;:::https://x.com/2;;;b",
      ),
    ).toEqual({ url: "https://x.com/T1LoL/status/1", title: "T1's X Post" });
    expect(sourceOf("")).toBeUndefined();
  });
});
