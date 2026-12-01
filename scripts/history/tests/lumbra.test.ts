import { describe, expect, test } from "vite-plus/test";
import { lumbraGame, sourceOfGame } from "@bearing/domain/chess-history";
import { PgnParser } from "chessops/pgn";
import { lumbraDate, lumbraId, lumbraOf, lumbraSpeed, partOf } from "../src/lumbra.ts";

const PGN = `[Event "Herceg Novi blitz"]
[Site "Herceg Novi"]
[Date "1970.04.08"]
[Round "3"]
[White "Fischer, Robert James"]
[Black "Tal, Mikhail N"]
[Result "1-0"]
[PlyCount "9"]
[ECO "B42"]
[Source "Historical Archive"]
[SourceQuality "3"]
[ImportDate "2026-11-01"]
[IdentityEvidenceWhite "NoMatch"]
[IdentityEvidenceBlack "NoMatch"]
[DeduplicatorId "123456789"]

1. e4 c5 2. Nf3 $1 e6 {a comment} 3. d4 (3. c3 d5) cxd4 4. Nxd4 a6 5. Bd3 1-0

[Event "Corr"]
[Site "ICCF"]
[Date "1999.??.??"]
[Round "?"]
[White "Doe, John"]
[Black "Roe, Richard"]
[Result "0-1"]
[WhiteFideId "123"]
[WhiteElo "2300"]
[TimeControl "Classical"]
[Mode "Correspondence"]

1. d4 d5 2. Kd2 Kd7 3. Qxh7 0-1
`;

function games(text: string) {
  const out: ReturnType<typeof lumbraOf>[] = [];
  const parser = new PgnParser((g) => out.push(lumbraOf(g, "2026-11-11")));
  parser.parse(text);
  return out;
}

describe("Lumbra's games to the archive", () => {
  test("dates as precise as the game says", () => {
    expect(lumbraDate("1972.07.11")).toBe("1972-07-11");
    expect(lumbraDate("1858.??.??")).toBe("1858");
    expect(lumbraDate("1858.06.??")).toBe("1858-06");
    expect(lumbraDate("????.??.??")).toBeNull();
    expect(lumbraDate(undefined)).toBeNull();
  });

  test("parts: a year from 1900, a decade before, undated apart", () => {
    expect(partOf("1972-07-11")).toBe("1972");
    expect(partOf("1858")).toBe("1850s");
    expect(partOf(null)).toBe("undated");
  });

  test("Lumbra's class of control, or one written out", () => {
    expect(lumbraSpeed("Classical")).toBe("s");
    expect(lumbraSpeed("Rapid")).toBe("r");
    expect(lumbraSpeed("Blitz")).toBe("b");
    expect(lumbraSpeed("40/5400+30:1800+30")).toBe("s");
    expect(lumbraSpeed(undefined)).toBe("");
  });

  test("comments, side lines and judgements go; tags and legal moves stay", () => {
    const [first, second] = games(PGN);
    expect("game" in first!).toBe(true);
    if (!("game" in first!)) return;
    const g = first.game;
    expect(g).toMatchObject({
      source: "lumbra",
      license: "CC-BY-NC-4.0",
      edition: "2026-11-11",
      dedup: "123456789",
      event: "Herceg Novi blitz",
      date: "1970-04-08",
      round: "3",
      white: { name: "Fischer, Robert James", evidence: "NoMatch" },
      black: { name: "Tal, Mikhail N" },
      result: "1-0",
      eco: "B42",
      origin: "Historical Archive",
      quality: 3,
      moves: "e4 c5 Nf3 e6 d4 cxd4 Nxd4 a6 Bd3",
      plies: 9,
      mode: null,
    });
    expect(g.id).toBe(`lumbra:${g.game}`);
    expect(lumbraGame(g.game)).toBe(true);
    expect(sourceOfGame(g.game)).toBe("lumbra");
    expect(sourceOfGame("gET308sb")).toBe("lichess-broadcast");
    // An illegal move ends the record; correspondence is kept, and said.
    if (!("game" in second!)) throw new Error("second game");
    expect(second.game).toMatchObject({
      moves: "d4 d5 Kd2 Kd7",
      plies: 4,
      dropped: 1,
      mode: "Correspondence",
      date: "1999",
      round: null,
      speed: "s",
      white: { name: "Doe, John", fide: 123, elo: 2300 },
    });
  });

  test("an id from what the game is: the same however a given name is spelt", () => {
    const base = {
      date: "1972-07-11",
      round: "6",
      result: "1-0",
      white: "Fischer, Robert James",
      black: "Spassky, Boris V",
      moves: "c4 e6 Nf3 d5",
    };
    const id = lumbraId(base);
    expect(id).toMatch(/^L[A-Za-z0-9_-]{11}$/);
    expect(lumbraId({ ...base, white: "Fischer, R." })).toBe(id);
    expect(lumbraId({ ...base, moves: "c4 e6 Nf3 d6" })).not.toBe(id);
  });
});
