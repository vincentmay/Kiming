import {
  CHESS_START,
  CHESS_START_FEN,
  type ChessPly,
  MATE,
  chessDests,
  chessLine,
  chessMove,
  chessTurn,
  replayChess,
} from "@bearing/domain";
import type { BlockHeader, HistorySource } from "@bearing/domain/chess-history";
import { dayOrdinal, gameKeys, positionKeyOfFen, trustedDay } from "@bearing/domain/positions";
import {
  ArrowUpDown,
  Check,
  ChevronLeft,
  Clock,
  ChevronRight,
  Copy,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Undo2,
} from "lucide-react";
import {
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useInAddress } from "~/ui/in-address";
import { useGameJudgements, useJudgement } from "~/data/engine";
import { type Key, depthOf, useIndexes, useNovelty, useSelfRef } from "~/data/positions";
import { BOARDS, PIECES, setPrefs, usePrefs } from "~/viewer/prefs";
import type { SideView } from "~/view/side";
import { Disc } from "~/parts/marks/disc";
import { Flag } from "~/parts/marks/flag";
import { fact, Meta } from "~/ui/facts";
import { Ping } from "~/ui/ping";
import { Board, type Shape, type Verdict } from "./board";
import { Explorer } from "./explorer";
import { refKey } from "./position-games";
import { MARKS, chances, clock, markOf, openingName, said, written } from "./judge";
import { follow, taken } from "./men";

/** Who sits on one side of the board, and what is known of them. */
export interface Seat {
  side: SideView;
  title?: string;
  rating?: number;
  country?: string;
}

/** A game of the archive on the board: where its own numbers are, and its day. */
export interface ArchiveSelf {
  source: HistorySource;
  id: string;
  day: string;
  /** "1-0", "0-1", "1/2-1/2", or "*". */
  result: string;
  /** In the position index: a set position is not. */
  indexed: boolean;
  /** Its players and year (`refKey`), by which other records of the same game are known. */
  key?: string;
  /** How long it is, in half-moves. */
  plies?: number;
}

const NO_KEYS: Key[] = [];

/** A line of the viewer's own, leaving the game after so many of its moves. */
interface Own {
  from: number;
  plies: ChessPly[];
  at: number;
}

const BOARD_NAMES: Record<string, string> = {
  indigo: "Indigo",
  ink: "Ink",
  slate: "Slate",
  green: "Green",
  walnut: "Walnut",
};
const PIECE_NAMES: Record<string, string> = {
  mpchess: "Modern",
  cburnett: "Classic",
  merida: "Merida",
};

/** The board that the keyboard speaks to: the one last touched, or the first on the page. */
let spoken: symbol | undefined;

/** The last value that was not undefined: a figure that is being worked out keeps standing. */
function useHeld<T>(value: T | undefined, first: T): T {
  const held = useRef(first);
  if (value !== undefined) held.current = value;
  return held.current;
}

/** The number a move is written with: "12." for White, "12…" for Black where a line starts. */
function numbered(ply: number, first: boolean): string {
  if (ply % 2 === 0) return `${ply / 2 + 1}.`;
  return first ? `${(ply - 1) / 2 + 1}…` : "";
}

/**
 * A game of chess to follow and to look into.
 *
 * It opens on the latest position and stays with a game that is being played; stepping back,
 * or picking a move, lets go of that until the viewer returns. Beside the board stands how an
 * engine judges the position; under it the same judgement through the whole game, which can
 * be pointed at; around it the two players, what each has taken, and their clocks, which run
 * while the game does.
 *
 * The pieces can be moved. A move other than the one played starts a line of the viewer's
 * own, which the engine judges like any position, and from which one press leads back.
 */
export function ChessGame({
  moves,
  evals,
  clocks,
  live,
  movedAt,
  result,
  white,
  black,
  opening: openingAsGiven,
  name,
  state,
  archive,
  below,
  belowLast,
  beside,
  start: startAt,
  onPly,
}: {
  /**
   * Something of the page's that belongs with the board (the chances of the game, the players'
   * earlier games): under the board, beside what the archive knows. On a phone it follows the
   * moves, or with `belowLast` comes last.
   */
  below?: ReactNode;
  belowLast?: boolean;
  /** More of the page's, under what the archive knows, in its column. */
  beside?: ReactNode;
  /** The move the board opens on, counted in half moves; without it, the last. */
  start?: number;
  /** Told, a moment after, which move the viewer is on; undefined at the end. */
  onPly?: (ply: number | undefined) => void;
  /** The game is one of the archive's: its novelty is judged as things stood on its day. */
  archive?: ArchiveSelf;
  /** The line over the board: which game it is, and where it stands. */
  name?: string;
  state?: string;
  moves: string[];
  evals?: number[];
  clocks?: number[];
  live: boolean;
  /** When the latest move was made, where that is known: the clocks run from then. */
  movedAt?: number;
  /** Who won, once it is over: White (0), Black (1), or nobody. */
  result?: 0 | 1 | "draw";
  white: Seat;
  black: Seat;
  opening?: string;
}) {
  const prefs = usePrefs();
  const opening = openingAsGiven ? openingName(openingAsGiven) : undefined;
  const plies = useMemo(() => replayChess(moves), [moves]);
  const sanList = useMemo(() => plies.map((p) => p.san), [plies]);
  const tracks = useMemo(() => follow(plies), [plies]);
  const opensAt = startAt !== undefined && startAt < plies.length ? startAt : undefined;
  const [at, setAt] = useState(opensAt ?? plies.length);
  const [following, setFollowing] = useState(opensAt === undefined);
  const [own, setOwn] = useState<Own>();
  const [playing, setPlaying] = useState(false);
  const [turn, setTurn] = useInAddress("turn");
  const turned = turn === 1;
  const setTurned = (on: boolean) => setTurn(on ? 1 : undefined);
  const [menu, setMenu] = useState(false);
  const [copied, setCopied] = useState<string>();
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const me = useRef(Symbol("board"));

  // A new move arrives: go with it, unless the viewer is looking at something else.
  useEffect(() => {
    if (following) setAt(plies.length);
  }, [plies.length, following]);

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      setAt((now) => {
        if (now >= plies.length) {
          setPlaying(false);
          setFollowing(true);
          return now;
        }
        return now + 1;
      });
    }, 950);
    return () => clearInterval(timer);
  }, [playing, plies.length]);

  // The address follows the moves once the viewer rests on one, not at every step.
  const tell = useRef(onPly);
  tell.current = onPly;
  useEffect(() => {
    if (playing) return;
    const timer = setTimeout(() => tell.current?.(following ? undefined : at), 350);
    return () => clearTimeout(timer);
  }, [at, following, playing]);

  // ---- Where the board stands ----
  const base = own ? own.from : at;
  const ownTracks = useMemo(
    () =>
      own
        ? follow(own.plies, tracks[own.from], plies[own.from - 1]?.squares ?? CHESS_START)
        : undefined,
    [own, tracks, plies],
  );
  const shown = own && own.at > 0 ? own.plies[own.at - 1] : plies[base - 1];
  const men = (own ? ownTracks?.[own.at] : tracks[at]) ?? tracks[0]!;
  const fen = shown?.fen ?? CHESS_START_FEN;
  const squares = shown?.squares ?? CHESS_START;
  const played = base + (own?.at ?? 0);
  const toMove = played % 2;
  const dests = useMemo(() => chessDests(fen), [fen]);
  const atEnd = !own && at === plies.length;
  const over = !live && atEnd;

  // ---- What the archive knows ----
  const { indexes } = useIndexes();
  const depth = depthOf(indexes);
  const known = useMemo(() => gameKeys(moves, depth || 60), [moves, depth]);
  const selfRef = useSelfRef(archive?.source, archive?.id);
  const start = archive ? dayOrdinal(trustedDay(archive.source, archive.day), false) : 0;
  const selfGame = useMemo(
    () =>
      archive?.indexed && typeof selfRef === "number"
        ? {
            source: archive.source,
            ref: selfRef,
            result: archive.result,
            start,
            // The other source's record of this game, however it dates it, is not a game before it.
            copy: (h: BlockHeader) =>
              refKey(h) === archive.key &&
              h[9] === archive.result &&
              Math.abs(h[16] - (archive.plies ?? 0)) < 2,
          }
        : undefined,
    // The page makes its `archive` afresh each time: what it says is what counts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [archive?.source, archive?.id, archive?.indexed, archive?.result, start, selfRef],
  );
  // A game of the archive is judged as of its day: one without a day, or a set position, is not.
  const datable = !archive || (archive.indexed && start > 0);
  // ...and only once its own place is known: else it would meet itself.
  const novelty = useNovelty(
    datable ? known.keys : NO_KEYS,
    selfGame,
    !!archive?.indexed && !selfGame,
  );
  const ownKey = useMemo(() => (own ? positionKeyOfFen(fen) : undefined), [own, fen]);
  const hereKey = played > depth ? undefined : own ? ownKey : known.keys[at];
  // The index keeps a game's move from a position the first time it stood there.
  const firstAt = hereKey
    ? known.keys.findIndex((k) => k[0] === hereKey[0] && k[1] === hereKey[1])
    : -1;
  const hereNext = own || firstAt < 0 ? undefined : known.next[firstAt];
  const hereSelf = useMemo(
    () => (selfGame && !own ? { ...selfGame, next: hereNext } : undefined),
    [selfGame, own, hereNext],
  );
  const noveltyPly = novelty.novelty?.novelty;

  // ---- Moving through it ----
  const go = (to: number) => {
    const next = Math.max(0, Math.min(plies.length, to));
    setPlaying(false);
    setOwn(undefined);
    setAt(next);
    setFollowing(next === plies.length);
  };
  const step = (by: number) => {
    if (!own) return go(at + by);
    const next = own.at + by;
    if (next <= 0) return setOwn(undefined);
    setOwn({ ...own, at: Math.min(own.plies.length, next) });
  };
  /** Add moves to the viewer's own line from the position shown. */
  const explore = (more: ChessPly[]) => {
    if (!more.length) return;
    setPlaying(false);
    setFollowing(false);
    setOwn(
      own
        ? { ...own, plies: [...own.plies.slice(0, own.at), ...more], at: own.at + more.length }
        : { from: at, plies: more, at: more.length },
    );
  };
  const move = (from: number, to: number, promote?: "q" | "r" | "b" | "n") => {
    const ply = chessMove(fen, from, to, promote);
    if (!ply) return;
    // The move the game itself made next is a step forward, not a line of one's own.
    const next = own ? own.plies[own.at] : plies[at];
    if (next?.san === ply.san) return step(1);
    explore([ply]);
  };

  /** A move named by the archive (UCI), played on the board like one made by hand. */
  const playUci = (uci: string) => {
    const ply = chessLine(fen, [uci], 1)[0];
    if (!ply) return;
    const next = own ? own.plies[own.at] : plies[at];
    if (next?.san === ply.san) return step(1);
    explore([ply]);
  };

  // ---- The keyboard ----
  useEffect(() => {
    const mine = me.current;
    spoken ??= mine;
    return () => {
      if (spoken === mine) spoken = undefined;
    };
  }, []);
  const turnBoard = () => setTurned(!turned);
  const keys = useRef({ step, go, end: plies.length, turn: turnBoard });
  keys.current = { step, go, end: plies.length, turn: turnBoard };
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if (spoken !== me.current || event.defaultPrevented) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable]")) return;
      const now = keys.current;
      const at = target?.closest(".bx-chess-main, .bx-chess-keys");
      if (event.key === "ArrowLeft") now.step(-1);
      else if (event.key === "ArrowRight") now.step(1);
      // Up and Down scroll the page as everywhere, unless the board itself is being used.
      else if (at && event.key === "ArrowUp") now.go(0);
      else if (at && event.key === "ArrowDown") now.go(now.end);
      else if (event.key === "f") now.turn();
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, []);

  // The menu closes on a press anywhere else, and on Escape.
  useEffect(() => {
    if (!menu) return;
    const away = (event: globalThis.PointerEvent) => {
      if (!(event.target as HTMLElement).closest(".bx-chess-menu, [data-menu]")) setMenu(false);
    };
    const key = (event: KeyboardEvent) => event.key === "Escape" && setMenu(false);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", key);
    };
  }, [menu]);

  // ---- The engine ----
  const judgement = useJudgement(shown?.mate ? undefined : fen, prefs.engine);
  const fens = useMemo(() => plies.map((ply) => ply.fen), [plies]);
  const glance = useGameJudgements(fens, prefs.engine);
  /** The judgement after each move of the game: the game's own notes first, then the engine's. */
  const judged = useMemo(
    () => (prefs.engine ? plies.map((_, i) => evals?.[i] ?? glance[i]) : []),
    [plies, evals, glance, prefs.engine],
  );
  const mated = shown?.mate ? (chessTurn(fen) === 0 ? -MATE : MATE) : undefined;
  const value =
    mated ??
    (!own && at > 0 ? evals?.[at - 1] : undefined) ??
    judgement?.pawns ??
    (!own && at > 0 ? glance[at - 1] : undefined);
  const now = useHeld(value, 0.2);
  const judging = prefs.engine;
  const share = 50 + 50 * chances(now);
  const expected = useMemo(
    () => (judgement && !mated ? chessLine(fen, judgement.line, 7) : []),
    [fen, judgement, mated],
  );
  const hint: Shape | undefined =
    prefs.engine && prefs.hint && expected[0]
      ? { from: expected[0].from, to: expected[0].to }
      : undefined;
  const marks = useMemo(
    () =>
      judged.map((after, i) => {
        const before = i === 0 ? 0.2 : judged[i - 1];
        return after === undefined || before === undefined
          ? undefined
          : markOf(before, after, i % 2 === 0);
      }),
    [judged],
  );
  // Keep the move being shown in sight within the list, without moving the page; again when the
  // list changes its size, as it does once the engine's panel over it is filled.
  const [listSize, setListSize] = useState(0);
  useEffect(() => {
    const box = list.current;
    if (!box) return;
    const measure = () => setListSize(box.clientHeight + box.clientWidth + box.scrollWidth);
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    // The moves grow as the font and the engine's marks arrive, and push the last one out.
    if (box.firstElementChild) observer.observe(box.firstElementChild);
    return () => observer.disconnect();
  }, []);
  const marked = marks.filter(Boolean).length;
  const placed = useRef(false);
  useEffect(() => {
    const box = list.current;
    const el = box?.querySelector<HTMLElement>("[aria-current]");
    // Before the first move the list stands at its start.
    if (box && !el && at === 0) box.scrollTo({ top: 0, left: 0, behavior: "smooth" });
    if (!el || !box) return;
    const [inner, outer] = [el.getBoundingClientRect(), box.getBoundingClientRect()];
    // Opened at its move, not on the way to it: only a step taken by the viewer glides.
    const behavior = placed.current ? "smooth" : "auto";
    const timer = setTimeout(() => (placed.current = true), 1500);
    if (inner.top < outer.top || inner.bottom > outer.bottom)
      box.scrollTo({
        top: box.scrollTop + inner.top - outer.top - outer.height / 2,
        behavior,
      });
    if (inner.left < outer.left || inner.right > outer.right)
      box.scrollTo({
        left: box.scrollLeft + inner.left - outer.left - outer.width / 2,
        behavior,
      });
    return () => clearTimeout(timer);
  }, [at, listSize, marked, noveltyPly]);

  // The judgement through the game, where most of its moves have one: a move without breaks the
  // line rather than carry on the last figure. With too few there is no graph.
  const curve = useMemo(() => {
    const known = judged.filter((v) => v !== undefined).length;
    if (judged.length < 3 || known < judged.length * 0.6) return undefined;
    const runs: string[][] = [];
    judged.forEach((v, i) => {
      if (v === undefined) return;
      if (!i || judged[i - 1] === undefined) runs.push([]);
      runs.at(-1)!.push(`${i},${(20 - chances(v) * 19).toFixed(2)}`);
    });
    const ends = (run: string[]) => [run[0]!, run.at(-1)!].map((p) => p.split(",")[0]);
    return {
      line: runs.map((run) => `M${run.join("L")}`).join(""),
      area: runs.map((run) => `M${ends(run)[0]},20L${run.join("L")}L${ends(run)[1]},20Z`).join(""),
    };
  }, [judged]);

  // ---- The clocks ----
  const running = live && atEnd && !!movedAt && result === undefined;
  const [tick, setTick] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    setTick(Date.now());
    const timer = setInterval(() => setTick(Date.now()), 500);
    return () => clearInterval(timer);
  }, [running, movedAt]);
  /** The clock of the player with White (0) or Black (1) as it stood at the move shown. */
  const left = (colour: number) => {
    if (!clocks) return undefined;
    for (let i = base - 1; i >= 0; i--) {
      if (i % 2 === colour && (clocks[i] ?? -1) >= 0) {
        const spent = running && toMove === colour ? Math.max(0, (tick - movedAt!) / 1000) : 0;
        return Math.max(0, clocks[i]! - spent);
      }
    }
    return undefined;
  };

  const material = taken(squares);
  const check = shown?.check ? squares.indexOf(toMove === 0 ? "K" : "k") : undefined;
  const verdicts: Verdict[] | undefined =
    over && result !== undefined
      ? result === "draw"
        ? [
            { square: squares.indexOf("K"), mark: "drew" },
            { square: squares.indexOf("k"), mark: "drew" },
          ]
        : [{ square: squares.indexOf(result === 0 ? "K" : "k"), mark: "won" }]
      : undefined;

  const seat = (who: Seat, colour: number) => {
    const time = left(colour);
    const mine = colour === 0 ? material.white : material.black;
    const ahead = colour === 0 ? material.lead : -material.lead;
    // Without a face, the disc is the colour of the pieces they have.
    const side: SideView = who.side.image
      ? who.side
      : { ...who.side, color: colour ? "#000" : "#fff", ink: colour ? "#fff" : "#000" };
    return (
      <div
        className="bx-seat"
        data-colour={colour ? "black" : "white"}
        data-face={who.side.image ? "" : undefined}
        data-turn={!over && toMove === colour ? "" : undefined}
      >
        <Disc side={side} size={30} />
        <span className="bx-seat-who">
          <b>
            {who.title ? <i>{who.title}</i> : null}
            {who.side.name}
          </b>
          <span className="bx-sub">
            <Flag country={who.country} />
            {who.rating ? <span>{who.rating}</span> : null}
            {mine.length ? (
              <span className="bx-taken" aria-label={`Has taken ${mine.length}`}>
                {mine.map((piece, i) => (
                  <img
                    key={i}
                    data-new={piece !== mine[i - 1] ? "" : undefined}
                    src={`/chessmen/${prefs.pieces}/${colour ? "w" : "b"}${piece.toUpperCase()}.svg`}
                    alt=""
                  />
                ))}
                {ahead > 0 ? <em>+{ahead}</em> : null}
              </span>
            ) : null}
          </span>
        </span>
        {time !== undefined ? (
          <span
            className="bx-clock bx-num"
            data-on={!over && !own && toMove === colour ? "" : undefined}
            data-low={running && toMove === colour && time < 20 ? "" : undefined}
            aria-label={`${colour ? "Black" : "White"}'s clock`}
          >
            {!over && !own && toMove === colour ? <Clock size={15} strokeWidth={2.4} /> : null}
            {clock(time)}
          </span>
        ) : null}
      </div>
    );
  };

  /** The move of the graph the pointer rests on, said beside it before it is pressed. */
  const [rests, setRests] = useState<number | undefined>(undefined);
  const pick = (event: PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const part = Math.max(0, Math.min(1, (event.clientX - box.left) / box.width));
    const index = Math.round(part * (judged.length - 1));
    if (event.pointerType === "mouse") setRests(index);
    if (event.type !== "pointermove" || event.buttons === 1) go(index + 1);
  };

  const copy = (what: string, text: string) => {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopied(what);
      setTimeout(() => setCopied(undefined), 1400);
    });
  };
  const record = () => {
    const words = plies.map((ply, i) => (i % 2 ? ply.san : `${i / 2 + 1}. ${ply.san}`));
    const end =
      result === undefined ? "*" : result === "draw" ? "1/2-1/2" : result === 0 ? "1-0" : "0-1";
    return `${words.join(" ")} ${end}`;
  };

  const [top, bottom] = turned ? [white, black] : [black, white];
  const pairs = Array.from({ length: Math.ceil(plies.length / 2) }, (_, n) => n);
  const code = /^[A-E]\d\d /.test(opening ?? "") ? opening!.slice(0, 3) : undefined;
  const label = shown
    ? `Position after ${Math.ceil(played / 2)}${played % 2 ? "." : "…"} ${shown.san}`
    : "The starting position";

  const key = (
    name: string,
    act: () => void,
    icon: ReactNode,
    more?: { disabled?: boolean; main?: boolean; pressed?: boolean; menu?: boolean },
  ) => (
    <button
      type="button"
      onClick={act}
      disabled={more?.disabled}
      aria-label={name}
      title={name}
      data-main={more?.main ? "" : undefined}
      data-menu={more?.menu ? "" : undefined}
      aria-pressed={more?.pressed}
      aria-expanded={more?.menu ? menu : undefined}
    >
      {icon}
    </button>
  );

  return (
    <div
      className="bx-chess"
      ref={root}
      data-board={prefs.board}
      data-judging={judging ? "" : undefined}
      onPointerDown={() => {
        spoken = me.current;
      }}
    >
      {name ? (
        <div className="bx-cap bx-chess-name">
          <Meta facts={[fact.lead(name)]} />
          {state ? <Meta facts={[state]} /> : null}
        </div>
      ) : null}
      <div className="bx-chess-main">
        {seat(top, turned ? 0 : 1)}
        <div className="bx-chess-table">
          {judging ? (
            <div
              className="bx-eval"
              data-turned={turned ? "" : undefined}
              data-ahead={now >= 0 ? "white" : "black"}
              data-thinking={judgement?.thinking ? "" : undefined}
              style={{ "--w": `${share}%` } as CSSProperties}
              role="img"
              aria-label={`The engine's judgement: ${written(now)} for ${now >= 0 ? "White" : "Black"}`}
            >
              <i />
            </div>
          ) : null}
          <Board
            men={men}
            set={prefs.pieces}
            turned={turned}
            last={shown ? { from: shown.from, to: shown.to } : undefined}
            check={check}
            dests={dests}
            onMove={move}
            hint={hint}
            verdicts={verdicts}
            label={label}
          />
        </div>
        {seat(bottom, turned ? 1 : 0)}
      </div>

      <div className="bx-chess-keys">
        {key("To the start", () => go(0), <SkipBack size={15} />, { disabled: played === 0 })}
        {key("One move back", () => step(-1), <ChevronLeft size={19} />, {
          disabled: played === 0,
        })}
        {key(
          playing ? "Pause" : "Play the game through",
          () => {
            if (playing) return setPlaying(false);
            setOwn(undefined);
            // From the end, playing starts over.
            if (at >= plies.length || own) setAt(own ? own.from : 0);
            setFollowing(false);
            setPlaying(true);
          },
          playing ? <Pause size={15} /> : <Play size={15} />,
          { main: true },
        )}
        {key("One move on", () => step(1), <ChevronRight size={19} />, {
          disabled: own ? own.at >= own.plies.length : at >= plies.length,
        })}
        {/* In a game being played the way to its latest move is "Back to live", in words. */}
        {live
          ? null
          : key("To the end", () => go(plies.length), <SkipForward size={15} />, {
              disabled: atEnd,
            })}
        <span className="bx-chess-keys-gap" />
        {key("Turn the board", turnBoard, <ArrowUpDown size={15} />, {
          pressed: turned,
        })}
        {key(
          "Board, pieces and engine",
          () => setMenu((on) => !on),
          <SlidersHorizontal size={15} />,
          {
            menu: true,
          },
        )}
        {menu ? (
          <div className="bx-chess-menu" role="dialog" aria-label="Board, pieces and engine">
            <span className="bx-kicker">Board</span>
            <div className="bx-swatches">
              {BOARDS.map((name) => (
                <button
                  key={name}
                  type="button"
                  data-board={name}
                  aria-pressed={prefs.board === name}
                  onClick={() => setPrefs({ board: name })}
                >
                  <i />
                  {BOARD_NAMES[name]}
                </button>
              ))}
            </div>
            <span className="bx-kicker">Pieces</span>
            <div className="bx-swatches">
              {PIECES.map((name) => (
                <button
                  key={name}
                  type="button"
                  aria-pressed={prefs.pieces === name}
                  onClick={() => setPrefs({ pieces: name })}
                >
                  <img src={`/chessmen/${name}/wN.svg`} alt="" />
                  {PIECE_NAMES[name]}
                </button>
              ))}
            </div>
            <span className="bx-kicker">Engine</span>
            <button
              type="button"
              className="bx-chess-switch"
              role="switch"
              aria-checked={prefs.engine}
              onClick={() => setPrefs({ engine: !prefs.engine })}
            >
              Judge the position
              <i />
            </button>
            <button
              type="button"
              className="bx-chess-switch"
              role="switch"
              aria-checked={prefs.engine && prefs.hint}
              disabled={!prefs.engine}
              onClick={() => setPrefs({ hint: !prefs.hint })}
            >
              Draw the best move
              <i />
            </button>
            <span className="bx-kicker">Copy</span>
            <div className="bx-chess-copy">
              <button type="button" onClick={() => copy("fen", fen)}>
                {copied === "fen" ? <Check size={14} /> : <Copy size={14} />}
                Position
              </button>
              <button type="button" onClick={() => copy("pgn", record())}>
                {copied === "pgn" ? <Check size={14} /> : <Copy size={14} />}
                Moves
              </button>
            </div>
          </div>
        ) : null}
        {live ? (
          <button
            type="button"
            className="bx-chess-live"
            data-with={atEnd ? "" : undefined}
            onClick={() => go(plies.length)}
            aria-label={
              atEnd
                ? `Following the game as it is played, ${toMove ? "Black" : "White"} to move`
                : "Back to the live move"
            }
          >
            <Ping />
            {atEnd ? (
              <>Live</>
            ) : (
              <>
                Back to live
                {plies.length - base > 0 ? (
                  <span className="bx-hush">+{plies.length - base}</span>
                ) : null}
              </>
            )}
          </button>
        ) : null}
      </div>

      <div className="bx-chess-side">
        {judging ? (
          <div className="bx-cap" data-part="engine">
            <span>The engine</span>
            {judgement && !mated ? (
              <Meta
                facts={[
                  fact.lead(judgement.by === "Stockfish" ? "Stockfish 19" : "Lichess"),
                  `Depth ${judgement.depth}`,
                ]}
              />
            ) : null}
          </div>
        ) : null}
        {judging ? (
          <div className="bx-engine" data-part="engine" data-ahead={now >= 0 ? "white" : "black"}>
            <div className="bx-engine-top">
              {mated === undefined ? <b className="bx-num">{written(now)}</b> : null}
              <span>{said(now)}</span>
            </div>
            {prefs.engine && !mated && (expected.length || !judgement) ? (
              <span className="bx-engine-line">
                {expected.length ? (
                  expected.map((ply, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => explore(expected.slice(0, i + 1))}
                      title="Play this line on the board"
                    >
                      <i>{numbered(played + i, i === 0)}</i>
                      {ply.san}
                    </button>
                  ))
                ) : (
                  <span className="bx-engine-wait">Looking at the position…</span>
                )}
              </span>
            ) : null}
            {curve ? (
              <div className="bx-evalwrap">
                <svg
                  className="bx-evalgraph"
                  viewBox={`0 0 ${judged.length - 1} 40`}
                  preserveAspectRatio="none"
                  onPointerDown={pick}
                  onPointerMove={pick}
                  onPointerLeave={() => setRests(undefined)}
                  role="img"
                  aria-label="The engine's judgement through the game; point at it to go to a move"
                >
                  <path data-area="" d={curve.area} />
                  <path data-line="" d={curve.line} />
                  {base > 0 ? (
                    <line
                      data-at=""
                      x1={Math.min(base, judged.length) - 1}
                      x2={Math.min(base, judged.length) - 1}
                      y1="0"
                      y2="40"
                    />
                  ) : null}
                  {rests !== undefined ? (
                    <line data-over="" x1={rests} x2={rests} y1="0" y2="40" />
                  ) : null}
                </svg>
                {rests !== undefined && plies[rests] ? (
                  <span
                    className="bx-evaltip"
                    style={{ "--at": rests / Math.max(1, judged.length - 1) } as CSSProperties}
                    aria-hidden
                  >
                    {numbered(rests, true)} {plies[rests].san}
                    {judged[rests] === undefined ? null : <b>{written(judged[rests])}</b>}
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}
        {own ? (
          <div className="bx-cap" data-part="own">
            <span>Your line</span>
          </div>
        ) : null}
        {own ? (
          <div className="bx-ownline" data-part="own">
            <div>
              {own.plies.map((ply, i) => (
                <button
                  key={i}
                  type="button"
                  aria-current={own.at === i + 1 ? "step" : undefined}
                  onClick={() => setOwn({ ...own, at: i + 1 })}
                >
                  <i>{numbered(own.from + i, i === 0)}</i>
                  {ply.san}
                </button>
              ))}
            </div>
            {/* In a game being played, "Back to live" on the board is already the way back. */}
            {live && own.from >= plies.length ? null : (
              <button type="button" className="bx-ownline-back" onClick={() => setOwn(undefined)}>
                <Undo2 size={14} />
                Back to the game
              </button>
            )}
          </div>
        ) : null}
        <div className="bx-cap" data-part="moves">
          <span>Moves</span>
          {opening ? (
            <span className="bx-chess-opening" title={opening}>
              {code ? <i>{code}</i> : null}
              {code ? opening.slice(4) : opening}
            </span>
          ) : null}
        </div>
        <ol className="bx-moves" data-part="moves" ref={list} data-dim={own ? "" : undefined}>
          {pairs.map((n) => (
            <li key={n}>
              <i className="bx-num">{n + 1}</i>
              {[0, 1].map((half) => {
                const index = n * 2 + half;
                const ply = plies[index];
                const mark = marks[index];
                return ply ? (
                  <button
                    key={half}
                    type="button"
                    aria-current={!own && at === index + 1 ? "step" : undefined}
                    data-branch={own && own.from === index + 1 ? "" : undefined}
                    onClick={() => go(index + 1)}
                  >
                    {ply.san}
                    {noveltyPly === index + 1 ? (
                      <sup
                        className="bx-novelty"
                        title={
                          archive
                            ? "New at the time: no game before it had reached this position"
                            : "Novelty: no game of the archive had reached this position"
                        }
                      >
                        N
                      </sup>
                    ) : null}
                    {mark ? (
                      <em data-mark={mark} title={MARKS[mark]}>
                        {mark}
                      </em>
                    ) : null}
                  </button>
                ) : (
                  <span key={half} />
                );
              })}
            </li>
          ))}
        </ol>
      </div>

      <div className="bx-chess-archive">
        <Explorer
          fen={fen}
          at={hereKey}
          self={hereSelf}
          game={selfGame}
          novelty={novelty.novelty}
          keys={known.keys}
          sans={sanList}
          plies={plies.length}
          depth={depth}
          own={archive?.key}
          onPlay={playUci}
          onGo={go}
        />
        {beside}
      </div>
      {below ? (
        <div className="bx-chess-below" data-last={belowLast ? "" : undefined}>
          {below}
        </div>
      ) : null}
    </div>
  );
}
