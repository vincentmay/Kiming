/**
 * Lichess's monthly broadcast files (PGN, zstd) to canonical games. The rules are chessops',
 * the library Lichess itself is built on: every move is replayed, and a record that turns
 * illegal is cut where it does.
 */
import { createHash } from "node:crypto";
import { Chess } from "chessops/chess";
import { type Game, type PgnNodeData, PgnParser, parseComment } from "chessops/pgn";
import { makeSanAndPlay, parseSan } from "chessops/san";
import { LICENSES, SCHEMA, type CanonicalGame, type Side } from "./canonical.ts";

/** A mate is kept as a thousand less the moves to it, as the app keeps it (`MATE`). */
const MATE = 1000;

/** Why a game of the source file is not in the archive. */
export type SkipReason = "variant" | "position" | "empty" | "unreadable";

export type Read = { game: CanonicalGame } | { skip: SkipReason };

const header = (h: Map<string, string>, key: string): string | undefined => {
  const value = h.get(key)?.trim();
  return value && value !== "?" && value !== "-" ? value : undefined;
};

const number = (text: string | undefined): number | undefined => {
  const n = Number(text);
  return text && Number.isFinite(n) && n > 0 ? n : undefined;
};

/** "2026.09.29" is "2026-09-29"; a day with question marks is not a day. */
export function dayOf(text: string | undefined): string | undefined {
  const m = text ? /^(\d{4})[.-](\d{2})[.-](\d{2})$/.exec(text) : null;
  return m ? `${m[1]}-${m[2]}-${m[3]}` : undefined;
}

function sideOf(h: Map<string, string>, colour: "White" | "Black"): Side {
  const fide = number(header(h, `${colour}FideId`));
  const elo = number(header(h, `${colour}Elo`));
  const title = header(h, `${colour}Title`);
  const fed = header(h, `${colour}Fed`) ?? header(h, `${colour}Country`);
  const team = header(h, `${colour}Team`);
  return {
    name: header(h, colour) ?? "",
    ...(fide && { fide: Math.round(fide) }),
    ...(elo && { elo: Math.round(elo) }),
    ...(title && { title: title.toUpperCase() }),
    ...(fed && { fed: fed.toUpperCase() }),
    ...(team && { team }),
  };
}

/**
 * FIDE's class of a game (Laws of Chess, appendices A and B): sixty minutes or more for the
 * first period and sixty increments is standard, more than ten rapid, ten or less blitz. The base
 * is read from the clock after the first moves where the record has it, since organisers write
 * the time control in minutes or in seconds as they please; the increment from the control.
 */
export function speedOf(
  control: string | undefined,
  clocks: number[] | null,
): "s" | "r" | "b" | "" {
  const first = control?.split(":")[0]?.replace(/^\d+\//, "");
  const m = first ? /^(\d+)(?:\+(\d+))?$/.exec(first) : null;
  const increment = m?.[2] ? Number(m[2]) : 0;
  const fromClock = clocks ? Math.max(clocks[0] ?? -1, clocks[1] ?? -1) : -1;
  let base: number | undefined;
  if (fromClock > 0) base = fromClock - increment;
  else if (m) {
    const n = Number(m[1]);
    // A control of 120 or less is minutes ("90+30"); more is seconds ("5400+30", "180+2").
    base = n <= 120 ? n * 60 : n;
  }
  if (base === undefined || base <= 0) return "";
  const minutes = (base + 60 * increment) / 60;
  return minutes >= 60 ? "s" : minutes > 10 ? "r" : "b";
}

const RESULTS = new Set(["1-0", "0-1", "1/2-1/2"]);

/** The address's parts: /broadcast/<tour>/<round slug>/<round id>/<game id>. */
function idsOf(url: string | undefined): { tour?: string; round?: string; game?: string } {
  const m = url
    ? /lichess\.org\/broadcast\/([^/]+)\/[^/]+\/([A-Za-z0-9]{8})(?:\/([A-Za-z0-9]{8}))?/.exec(url)
    : null;
  return m ? { tour: m[1], round: m[2], ...(m[3] && { game: m[3] }) } : {};
}

/** One game of a month's file as the archive keeps it, or why it is left out. */
export function canonicalOf(pgn: Game<PgnNodeData>, month: string): Read {
  const h = pgn.headers;
  const variant = header(h, "Variant");
  if (variant && variant.toLowerCase() !== "standard") return { skip: "variant" };
  if (header(h, "FEN") || header(h, "SetUp") === "1") return { skip: "position" };
  const written: PgnNodeData[] = [...pgn.moves.mainline()];
  if (!written.length) return { skip: "empty" };

  const pos = Chess.default();
  const moves: string[] = [];
  const clocks: number[] = [];
  const evals: number[] = [];
  let judged = true;
  for (const node of written) {
    const move = parseSan(pos, node.san);
    if (!move) break;
    moves.push(makeSanAndPlay(pos, move));
    const notes = (node.comments ?? []).map(parseComment);
    const clock = notes.find((n) => n.clock !== undefined)?.clock;
    clocks.push(clock === undefined ? -1 : Math.round(clock));
    const judgement = notes.find((n) => n.evaluation)?.evaluation;
    if (!judgement || !judged) judged = false;
    else if ("mate" in judgement)
      evals.push(Math.sign(judgement.mate || 1) * (MATE - Math.abs(judgement.mate)));
    else evals.push(Math.round(judgement.pawns * 100) / 100);
  }
  if (!moves.length) return { skip: "empty" };

  const gameUrl = header(h, "GameURL") ?? header(h, "Site");
  const ids = { ...idsOf(header(h, "BroadcastURL")), ...idsOf(gameUrl) };
  const white = sideOf(h, "White");
  const black = sideOf(h, "Black");
  const date = dayOf(header(h, "Date")) ?? dayOf(header(h, "UTCDate")) ?? null;
  const text = moves.join(" ");
  // Lichess's own id where the record has its address; otherwise one made from what the game is.
  const game =
    ids.game ??
    `x${createHash("sha1")
      .update(
        [header(h, "Event"), header(h, "Round"), white.name, black.name, date, text].join("|"),
      )
      .digest("hex")
      .slice(0, 11)}`;
  const result = header(h, "Result");
  const control = header(h, "TimeControl") ?? null;
  const timed = clocks.some((c) => c >= 0) ? clocks : null;
  const board = number(header(h, "Board"));
  return {
    game: {
      id: `lichess-broadcast:${game}`,
      schema: SCHEMA,
      license: LICENSES["lichess-broadcast"],
      source: "lichess-broadcast",
      month,
      game,
      round: ids.round ?? null,
      tour: ids.tour ?? null,
      url: gameUrl?.startsWith("https://") ? gameUrl : null,
      broadcast: header(h, "BroadcastName") ?? null,
      event: header(h, "Event") ?? null,
      roundName: header(h, "Round") ?? null,
      board: board ? Math.round(board) : null,
      date,
      time: header(h, "UTCTime") ?? null,
      white,
      black,
      result: result && RESULTS.has(result) ? (result as CanonicalGame["result"]) : "*",
      termination: header(h, "Termination") ?? null,
      eco: header(h, "ECO") ?? null,
      opening: header(h, "Opening") ?? null,
      timeControl: control,
      speed: speedOf(control ?? undefined, timed),
      moves: text,
      plies: moves.length,
      ...(moves.length < written.length && { dropped: written.length - moves.length }),
      clocks: timed,
      evals: judged && evals.length === moves.length ? evals : null,
    },
  };
}

/**
 * Reads PGN text as it arrives, a chunk at a time, and hands on each game as it is complete.
 * Call `end` after the last chunk.
 */
export function pgnReader(month: string, emit: (read: Read) => void) {
  const parser = new PgnParser((game, err) => {
    if (err) return emit({ skip: "unreadable" });
    emit(canonicalOf(game, month));
  });
  return {
    push: (text: string) => parser.parse(text, { stream: true }),
    end: () => parser.parse(""),
  };
}

/** All games of a PGN text: for tests and small files. */
export function readPgn(text: string, month: string): Read[] {
  const out: Read[] = [];
  const reader = pgnReader(month, (r) => out.push(r));
  reader.push(text);
  reader.end();
  return out;
}
