import { describe, expect, test } from "vite-plus/test";
import { dayOf, readPgn, speedOf } from "../src/pgn.ts";

const game = (headers: Record<string, string>, moves: string) =>
  Object.entries(headers)
    .map(([k, v]) => `[${k} "${v}"]`)
    .join("\n") + `\n\n${moves}\n\n`;

const BROADCAST = {
  Event: "South Island Chess Championships 2026",
  Site: "https://lichess.org/broadcast/2026-nz-south-island-championship/round-4/6W8sy3kg/gET308sb",
  Date: "2026.09.29",
  Round: "04",
  White: "Wang, Justin Zhide",
  Black: "Mohammadi, Arvin",
  Result: "1/2-1/2",
  WhiteElo: "2103",
  WhiteTitle: "CM",
  WhiteFideId: "4312830",
  BlackElo: "1996",
  BlackFideId: "12528617",
  TimeControl: "90+30",
  Board: "1",
  Variant: "Standard",
  ECO: "B23",
  Opening: "Sicilian Defense: Closed",
  UTCTime: "00:34:40",
  BroadcastName: "2026 NZ South Island Championship",
  BroadcastURL: "https://lichess.org/broadcast/2026-nz-south-island-championship/round-4/6W8sy3kg",
  GameURL:
    "https://lichess.org/broadcast/2026-nz-south-island-championship/round-4/6W8sy3kg/gET308sb",
};

describe("readPgn", () => {
  test("a broadcast game becomes a canonical line with its ids, clocks and judgements", () => {
    const [read] = readPgn(
      game(
        BROADCAST,
        "1. e4 { [%eval 0.18] [%clk 1:30:58] } 1... c5 { [%eval 0.32] [%clk 1:30:35] } 2. Nc3 { [%eval #-3] [%clk 1:31:18] } 2... a6?! { [%eval 0.32] } { Inaccuracy. } { [%clk 1:30:33] } 1/2-1/2",
      ),
      "2026-10",
    );
    expect(read).toMatchObject({
      game: {
        id: "lichess-broadcast:gET308sb",
        schema: 1,
        license: "CC-BY-SA-4.0",
        source: "lichess-broadcast",
        month: "2026-10",
        game: "gET308sb",
        round: "6W8sy3kg",
        tour: "2026-nz-south-island-championship",
        broadcast: "2026 NZ South Island Championship",
        roundName: "04",
        board: 1,
        date: "2026-09-29",
        white: { name: "Wang, Justin Zhide", fide: 4312830, elo: 2103, title: "CM" },
        black: { name: "Mohammadi, Arvin", fide: 12528617, elo: 1996 },
        result: "1/2-1/2",
        eco: "B23",
        moves: "e4 c5 Nc3 a6",
        plies: 4,
        clocks: [5458, 5435, 5478, 5433],
        evals: [0.18, 0.32, -997, 0.32],
        speed: "s",
      },
    });
  });

  test("a record that turns illegal is cut there, and says how much it dropped", () => {
    const [read] = readPgn(game(BROADCAST, "1. e4 e5 2. Ke3 Kd6 3. Kd4 *"), "2026-10");
    expect(read).toMatchObject({ game: { moves: "e4 e5", plies: 2, dropped: 3 } });
  });

  test("moves are written the standard way, marks and all taken off", () => {
    const [read] = readPgn(game(BROADCAST, "1. e4!! e5?? 2. Ng1f3 Nb8c6 *"), "2026-10");
    expect(read).toMatchObject({ game: { moves: "e4 e5 Nf3 Nc6", clocks: null, evals: null } });
  });

  test("judgements are kept only while every move has one", () => {
    const [read] = readPgn(
      game(BROADCAST, "1. e4 { [%eval 0.2] } e5 2. Nf3 { [%eval 0.3] } *"),
      "x",
    );
    expect(read).toMatchObject({ game: { evals: null } });
  });

  test("variants, set-up positions and empty boards are skipped, with the reason", () => {
    const reads = readPgn(
      game({ ...BROADCAST, Variant: "Chess960" }, "1. e4 *") +
        game({ ...BROADCAST, FEN: "8/8/8/8/8/8/8/K6k w - - 0 1", SetUp: "1" }, "1. Kb1 *") +
        game(BROADCAST, "*"),
      "2026-10",
    );
    expect(reads).toEqual([{ skip: "variant" }, { skip: "position" }, { skip: "empty" }]);
  });

  test("a game without an address is given an id made from what it is", () => {
    const { GameURL: _, Site: __, BroadcastURL: ___, ...bare } = BROADCAST;
    const [a] = readPgn(game(bare, "1. d4 d5 *"), "2026-10");
    const [b] = readPgn(game(bare, "1. d4 d5 *"), "2026-10");
    expect("game" in a! && a.game.game).toMatch(/^x[0-9a-f]{11}$/);
    expect(a).toEqual(b);
    expect(a).toMatchObject({ game: { round: null, tour: null, url: null } });
  });

  test("question marks are no value", () => {
    const [read] = readPgn(
      game(
        { ...BROADCAST, Date: "2026.??.??", UTCDate: "2026.09.30", WhiteFideId: "0", ECO: "?" },
        "1. e4 *",
      ),
      "2026-10",
    );
    expect(read).toMatchObject({ game: { date: "2026-09-30", eco: null } });
    expect("game" in read! && read.game.white.fide).toBeUndefined();
  });
});

describe("speedOf", () => {
  test("the clock after the first moves tells the base, the control the increment", () => {
    expect(speedOf("90+30", [5458, 5435])).toBe("s");
    expect(speedOf("15+10", [905, 908])).toBe("r");
    expect(speedOf("180+2", [181, 180])).toBe("b");
  });
  test("without clocks, a small number is minutes and a large one seconds", () => {
    expect(speedOf("90+30", null)).toBe("s");
    expect(speedOf("5400+30", null)).toBe("s");
    expect(speedOf("40/5400+30:1800+30", null)).toBe("s");
    expect(speedOf("25+10", null)).toBe("r");
    expect(speedOf("300+3", null)).toBe("b");
    expect(speedOf(undefined, null)).toBe("");
    expect(speedOf("whatever", null)).toBe("");
  });
});

test("dayOf", () => {
  expect(dayOf("2026.09.29")).toBe("2026-09-29");
  expect(dayOf("2026.??.??")).toBeUndefined();
  expect(dayOf(undefined)).toBeUndefined();
});
