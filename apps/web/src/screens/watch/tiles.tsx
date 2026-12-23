import {
  CHESS_START,
  type GameResult,
  MATE,
  type Match,
  embedOf,
  formatPoints,
  replayChess,
  seriesScore,
  winnerOf,
} from "@bearing/domain";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight, Maximize2, Play, Volume2, VolumeX } from "lucide-react";
import {
  type CSSProperties,
  type ReactNode,
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { usePrefs } from "~/viewer/prefs";
import { useNow } from "~/data/clock";
import type { Board } from "~/view/board";
import { Front } from "~/parts/front/front";
import { sideLights } from "~/parts/front/lights";
import { useRoom } from "~/parts/front/room";
import { CardSky } from "~/ui/sky/sky";
import { Board as ChessBoard } from "~/parts/chess/board";
import { ChessGame, type Seat } from "~/parts/chess/game";
import { chances, clock } from "~/parts/chess/judge";
import { type Man, follow, setUp } from "~/parts/chess/men";
import { HowItGoes } from "~/screens/match/match";
import type { MatchView } from "~/view/match";
import type { SideView } from "~/view/side";
import { broadcastOf, platformOf } from "~/parts/streams/stream";
import { Disc } from "~/parts/marks/disc";
import { Dots } from "~/parts/score/dots";
import { Flag } from "~/parts/marks/flag";
import { GameIcon } from "~/parts/marks/game";
import { Later } from "~/parts/score/score";
import { OnSky } from "~/ui/sky/top-card";
import { Ping } from "~/ui/ping";
import { Tick } from "~/ui/tick";

/*
 * The pieces of the multi-view: a board of chess or a match of a team game as a tile, small
 * enough for forty of them on one screen, and the same game large, in focus.
 */

// ---- Chess ----

/** The game of a match that the tile shows: the one being played, or the latest that began. */
export function gameOf(match: Match): { game: GameResult | undefined; index: number } {
  const live = match.games.findIndex((g) => g.status === "live");
  const begun = match.games.findLastIndex((g) => g.status !== "scheduled");
  const index = live >= 0 ? live : Math.max(begun, 0);
  return { game: match.games[index], index };
}

/** The squares of a position as the board reads them, a8 first, from the first field of a FEN. */
function squaresOf(fen: string | undefined): string {
  const place = fen?.split(" ")[0];
  if (!place) return CHESS_START;
  let out = "";
  for (const ch of place) {
    if (ch === "/") continue;
    out += /\d/.test(ch) ? ".".repeat(Number(ch)) : ch;
  }
  return out.length === 64 ? out : CHESS_START;
}

/** Who won a game of chess as chess writes it, White first; undefined while it is played. */
export function chessResult(game: GameResult | undefined): string | undefined {
  if (!game || game.status !== "finished" || game.winner === undefined) return undefined;
  if (game.winner === "draw") return "½–½";
  return game.winner === (game.firstSide ?? 0) ? "1–0" : "0–1";
}

interface Position {
  men: Man[];
  last?: { from: number; to: number };
  plies: number;
  /** The engine's judgement of the latest position, in pawns from White's side. */
  judged?: number;
}

function usePosition(game: GameResult | undefined): Position {
  const moves = game?.moves;
  const fen = game?.chess?.fen;
  const evals = game?.evals;
  const judged = evals?.length ? evals.at(-1) : game?.chess?.eval;
  return useMemo(() => {
    if (moves?.length) {
      const plies = replayChess(moves);
      const tracks = follow(plies);
      const last = plies.at(-1);
      return {
        men: tracks.at(-1) ?? setUp(),
        last: last ? { from: last.from, to: last.to } : undefined,
        plies: plies.length,
        judged,
      };
    }
    return { men: setUp(squaresOf(fen)), plies: 0, judged };
  }, [moves, fen, judged]);
}

/**
 * A player's clock as it stands this second: the time they had after their latest move, less
 * what they have spent since, when it is their move and the game is being played.
 */
function Clock({
  clocks,
  colour,
  plies,
  movedAt,
  running,
}: {
  clocks: number[] | undefined;
  colour: 0 | 1;
  plies: number;
  movedAt: number | undefined;
  running: boolean;
}) {
  const now = useNow();
  if (!clocks?.length) return null;
  let left: number | undefined;
  for (let i = Math.min(plies, clocks.length) - 1; i >= 0; i--) {
    if (i % 2 === colour && (clocks[i] ?? -1) >= 0) {
      left = clocks[i]!;
      break;
    }
  }
  if (left === undefined) return null;
  const ticking = running && plies % 2 === colour && !!movedAt;
  const shown = ticking ? Math.max(0, left - (now - movedAt!) / 1000) : left;
  return (
    <em
      className="wv-clock"
      data-on={ticking ? "" : undefined}
      data-low={shown < 60 ? "" : undefined}
    >
      {clock(shown)}
    </em>
  );
}

function SeatLine({
  side,
  board,
  children,
}: {
  side: SideView | undefined;
  board: Board;
  children?: ReactNode;
}) {
  const player = side?.id ? board.atlas.player(side.id) : undefined;
  return (
    <div className="wv-seat">
      <Flag country={player?.country} keep />
      {player?.title ? <i>{player.title}</i> : null}
      <b>{side?.name ?? "To be decided"}</b>
      {player?.rating ? <small>{player.rating.value}</small> : null}
      {children}
    </div>
  );
}

/** True for three minutes after a value first appears while the page is open. */
function useFresh(value: string | undefined): boolean {
  const before = useRef(value);
  const [at, setAt] = useState(0);
  useEffect(() => {
    if (value && !before.current) setAt(Date.now());
    before.current = value;
  }, [value]);
  useEffect(() => {
    if (!at) return;
    const timer = setTimeout(() => setAt(0), 3 * 60_000);
    return () => clearTimeout(timer);
  }, [at]);
  return !!at && !!value;
}

/** How far the bar fills for White, from 0 to 100. */
function shareOf(pawns: number): number {
  if (Math.abs(pawns) >= MATE) return pawns > 0 ? 100 : 0;
  return 50 + 50 * chances(pawns);
}

/**
 * The tools on a tile, at the end of its foot: open the match, take it off the screen. By touch,
 * where they are always there, the tile itself leads to the game and from there to its page.
 */
function TileTools({
  match,
  name,
  onHide,
  children,
}: {
  match: Match;
  name: string;
  onHide?: () => void;
  children?: ReactNode;
}) {
  return (
    <div className="wv-tools">
      {children}
      <Link
        to="/match/$matchId"
        params={{ matchId: match.id }}
        className="wv-tool"
        data-word="open"
        aria-label={`Open ${name}`}
      >
        Open
      </Link>
      {onHide ? (
        <button
          type="button"
          className="wv-tool"
          data-word=""
          onClick={onHide}
          aria-label={`Hide ${name}`}
        >
          Hide
        </button>
      ) : null}
    </div>
  );
}

function nameOfView(view: MatchView): string {
  const [a, b] = view.sides;
  return a && b && !view.solo ? `${a.name} vs ${b.name}` : view.tournament.name;
}

interface TileProps {
  match: Match;
  board: Board;
  onFocus: () => void;
  onHide?: () => void;
  /** The tile is small, in the rail beside a game in focus. */
  mini?: boolean;
}

/** One board of chess, live: the position, the move just made, the clocks and the engine. */
export const ChessTile = memo(
  function ChessTile({ match, board, onFocus, onHide, mini }: TileProps) {
    const prefs = usePrefs();
    const view = board.view(match);
    const { game, index } = gameOf(match);
    const position = usePosition(view.veiled ? undefined : game);
    const first = game?.firstSide ?? 0;
    const white = view.sides[first];
    const black = view.sides[1 - first];
    const live = game?.status === "live" && match.status === "live";
    const result = view.veiled ? undefined : chessResult(game);
    const name = nameOfView(view);
    const many = match.games.length > 1;
    // A game decided while the viewer looks keeps a glow for a while, so that the eye finds it.
    const fresh = useFresh(result);
    const seat = (side: SideView | undefined, colour: 0 | 1) => (
      <SeatLine side={side} board={board}>
        {result ? null : (
          <Clock
            clocks={view.veiled ? undefined : game?.clocks}
            colour={colour}
            plies={position.plies}
            movedAt={game?.chess?.movedAt}
            running={live}
          />
        )}
      </SeatLine>
    );
    return (
      <article
        className="wv-tile wv-chess"
        data-mini={mini ? "" : undefined}
        data-done={result ? "" : undefined}
        data-fresh={fresh ? "" : undefined}
        data-on={board.atlas.isFollowed(match) ? "" : undefined}
      >
        <button
          type="button"
          className="wv-hit"
          data-match={match.id}
          onClick={onFocus}
          aria-label={`Focus ${name}`}
        />
        {seat(black, 1)}
        <div className="wv-boardrow">
          {/* Without a judgement the bar's place is empty: one half full would say the game is
              level. */}
          {position.judged === undefined ? (
            <span className="wv-eval" data-none="" aria-hidden />
          ) : (
            <span
              className="wv-eval"
              style={{ "--w": `${shareOf(position.judged)}%` } as CSSProperties}
              aria-hidden
            >
              <i />
            </span>
          )}
          <div className="bx-chess wv-cb" data-board={prefs.board}>
            <ChessBoard
              men={position.men}
              set={prefs.pieces}
              turned={false}
              last={position.last}
              label={`${name}: the position`}
            />
            {result ? <span className="wv-result">{result}</span> : null}
            {view.veiled && match.status !== "scheduled" ? (
              <span className="wv-veil">
                <Later size={mini ? "s" : "m"} id={match.id} />
              </span>
            ) : null}
          </div>
        </div>
        {seat(white, 0)}
        <div className="wv-foot">
          {live ? <Ping /> : null}
          <span>
            {many ? `${game?.label ?? `Game ${index + 1}`} · ` : ""}
            {live
              ? view.veiled
                ? "live"
                : position.plies
                  ? `move ${Math.floor(position.plies / 2) + 1}`
                  : // Its moves are not in yet, or none has been played.
                    game?.chess?.fen && !game.chess.fen.startsWith("rnbqkbnr/pppppppp/")
                    ? "live"
                    : "starting"
              : result
                ? position.plies
                  ? `${Math.ceil(position.plies / 2)} moves`
                  : "over"
                : match.status === "scheduled"
                  ? board.times.clock(match.scheduledAt)
                  : ""}
          </span>
          {mini ? null : <TileTools match={match} name={name} onHide={onHide} />}
        </div>
      </article>
    );
  },
  (a, b) =>
    a.match === b.match &&
    a.mini === b.mini &&
    a.board.now === b.board.now &&
    a.board.times === b.board.times &&
    a.board.atlas.world.competitors === b.board.atlas.world.competitors &&
    !!a.onHide === !!b.onHide &&
    a.board.atlas.world.follows === b.board.atlas.world.follows,
);

/** A game of chess in focus: the board to follow and look into, with its moves and engine. */
export function ChessFocus({ match, board }: { match: Match; board: Board }) {
  const view = board.view(match);
  const { game, index } = gameOf(match);
  const first = game?.firstSide ?? 0;
  const seat = (side: SideView | undefined): Seat => {
    const player = side?.id ? board.atlas.player(side.id) : undefined;
    return {
      side: side ?? view.sides[0]!,
      title: player?.title,
      rating: player?.rating?.value,
      country: player?.country,
    };
  };
  const result = chessResult(game);
  const outcome =
    game?.status === "live"
      ? `move ${game.chess?.move ?? 1}`
      : result
        ? result
        : match.status === "scheduled"
          ? `Starts ${board.times.clock(match.scheduledAt)}`
          : "";
  // Only the position is known, not the moves to it: the board as the store last had it. With
  // its result hidden the board is blurred between the two names, as on the wall.
  if (view.veiled || (game && !game.moves?.length && game.chess?.fen))
    return (
      <div className="wv-fenfocus">
        <ChessTile match={match} board={board} onFocus={() => {}} />
      </div>
    );
  if (!game)
    return (
      <div className="wv-none">
        <p>No move has been made yet.</p>
      </div>
    );
  const won = game.status === "finished" && game.winner !== undefined ? game.winner : undefined;
  return (
    <ChessGame
      key={`${match.id}:${index}`}
      name={match.games.length > 1 ? game.label : view.where}
      state={outcome}
      moves={game.moves ?? []}
      evals={game.evals}
      clocks={game.clocks}
      live={game.status === "live"}
      movedAt={game.chess?.movedAt}
      result={won === undefined ? undefined : won === "draw" ? "draw" : won === first ? 0 : 1}
      white={seat(view.sides[first])}
      black={seat(view.sides[1 - first])}
    />
  );
}

// ---- Team games and races ----

function host(): string {
  return typeof location === "undefined" ? "localhost" : location.hostname;
}

/**
 * The player for a match's main broadcast at a width, muted or not, or undefined where it
 * cannot play in the page (no broadcast, a platform without a player, Twitch under 400 px).
 */
export function streamOf(match: Match, width: number, muted: boolean): string | undefined {
  const item = broadcastOf(match);
  if (!item) return undefined;
  const embed = embedOf(item, host());
  if (!embed || (embed.minWidth && width < embed.minWidth)) return undefined;
  const url = new URL(embed.src);
  if (muted) {
    if (url.hostname.includes("youtube")) url.searchParams.set("mute", "1");
    else url.searchParams.set("muted", "true");
  }
  return url.toString();
}

/** Whether a match has a broadcast at all, played here or not. */
export function hasStream(match: Match): boolean {
  return !!broadcastOf(match);
}

/**
 * What a tile leads with: the series (maps or games won) wherever the match is one, so that
 * every tile's large figure means the same; a single game leads with its own score.
 */
export function leadOf(view: MatchView): string[] {
  const { match } = view;
  if (match.bestOf > 1) return seriesScore(match).map(formatPoints);
  return view.headline;
}

/**
 * The game being played, under the series: which it is with its own score ("Anubis 9–7",
 * "Game 4 3–2"), then where it stands ("round 17", "1:12").
 */
function innerOf(view: MatchView): [string, string] {
  const { match, game } = view;
  const where = view.status.replace(/^Live( · )?/, "");
  if (!view.live || !game || match.bestOf < 2) return ["", where];
  const parts = where.split(" · ");
  // The status names the game again ("game 4 · 27:12"): it is said once, by its label.
  if (/^(game|map) \d+$/i.test(parts[0] ?? "")) parts.shift();
  return [[game.label, game.scores?.join("–")].filter(Boolean).join(" "), parts.join(" ")];
}

/** The score of a match, as large as it is drawn: the series, or the field's leaders. */
function Scoreboard({ view, board, big }: { view: MatchView; board: Board; big?: boolean }) {
  const { match, sides } = view;
  const [a, b] = sides;
  const hidden = view.veiled && match.status !== "scheduled";
  if (view.solo || !a || !b) {
    const leaders = view.standings.slice(0, big ? 6 : 4);
    const where = view.status.replace(/^Live( · )?/, "");
    // Before the first round is over everyone has nought, which says nothing about anyone.
    const counted = view.standings.some((s) => s.points);
    return (
      <div className="wv-field">
        {leaders.map((s, i) => (
          <div key={s.side.id ?? i}>
            <span>{view.veiled || !counted ? "" : i + 1}</span>
            <Disc side={s.side} size={big ? 26 : 20} />
            <b>{s.side.name}</b>
            {view.veiled || !counted ? null : <em>{s.points}</em>}
          </div>
        ))}
        {hidden ? (
          <small className="wv-field-later">
            <Later size="m" id={match.id} />
          </small>
        ) : where ? (
          <small>{where}</small>
        ) : null}
      </div>
    );
  }
  // Each side lights the sky of the screen it stands on, as on the Live page's card.
  const lit = sideLights(view, board);
  const won = match.status === "finished" && !view.veiled ? winnerOf(match) : undefined;
  const lead = leadOf(view);
  const [inner, at] = hidden ? ["", ""] : innerOf(view);
  const figure = hidden ? (
    <Later size={big ? "l" : "m"} id={match.id} />
  ) : match.status === "scheduled" && !view.resumes ? (
    <span className="wv-time">{board.times.clock(match.scheduledAt)}</span>
  ) : lead.length === 2 ? (
    <span className="wv-num">
      {view.live ? <Tick>{lead[0] ?? ""}</Tick> : lead[0]}
      <i>:</i>
      {view.live ? <Tick>{lead[1] ?? ""}</Tick> : lead[1]}
    </span>
  ) : (
    <span className="wv-words">{lead.join(" ")}</span>
  );
  const side = (s: SideView, index: number) => (
    <span className="wv-side" data-lost={typeof won === "number" && won !== index ? "" : undefined}>
      <span className="wv-light" {...lit[index]}>
        <Disc side={s} size={big ? 64 : 40} />
      </span>
      <b data-open={s.id ? undefined : ""}>{s.name}</b>
    </span>
  );
  return (
    <div className="wv-duel">
      {side(a, 0)}
      <span className="wv-mid">
        {figure}
        {inner || at ? (
          <small>
            {inner ? <b>{inner}</b> : null}
            {at ? <span>{at}</span> : null}
          </small>
        ) : null}
      </span>
      {side(b, 1)}
    </div>
  );
}

/**
 * The maps or games of a series, small: what is done, what is on, what may come. Games known
 * only by their number are a dot each, in the colour of whoever won; maps are named. `full`
 * (a game in focus, where there is room) writes every one out with its score.
 */
function Maps({ view, full }: { view: MatchView; full?: boolean }) {
  const { match, sides } = view;
  if (view.solo || view.veiled || match.games.length < 2 || match.games.length > 7) return null;
  const numbered = match.games.every((g) => /^(Map|Game) \d+$/.test(g.label));
  if (!full && numbered)
    return (
      <div className="wv-dots">
        <Dots dots={view.series} sides={sides} size={11} gap={6} fix center />
      </div>
    );
  // Three maps have room for their scores on a tile; five do not.
  const scores = full || match.games.length <= 3;
  return (
    <div className="wv-maps" data-full={full ? "" : undefined}>
      {match.games.map((g, i) => {
        const won = typeof g.winner === "number" ? sides[g.winner] : undefined;
        return (
          <span
            key={i}
            data-k={g.status === "live" ? "now" : g.status === "scheduled" ? "open" : undefined}
            title={g.label}
          >
            {won ? <i style={{ background: won.color }} /> : null}
            {g.label}
            {scores && g.scores && g.status !== "scheduled" ? <b>{g.scores.join("–")}</b> : null}
          </span>
        );
      })}
    </div>
  );
}

/**
 * A match of a team game or a race as a tile: a screen that shows the score large, or the
 * broadcast once the viewer asks for it, and a line under it with the event and the maps.
 */
export function MatchTile({
  match,
  board,
  onFocus,
  onHide,
  mini,
  width,
  playing,
  sound,
  onPlay,
  onSound,
}: TileProps & {
  /** The width the tile is drawn at, for whether its broadcast can play in it. */
  width: number;
  playing: boolean;
  sound: boolean;
  onPlay: (on: boolean) => void;
  onSound: () => void;
}) {
  const view = board.view(match);
  const name = nameOfView(view);
  const src = playing ? streamOf(match, width, !sound) : undefined;
  const can = !mini && !!streamOf(match, width, true);
  const elsewhere = !mini && !can && hasStream(match);
  return (
    <article
      className="wv-tile wv-match"
      data-mini={mini ? "" : undefined}
      data-done={match.status === "finished" ? "" : undefined}
      data-on={board.atlas.isFollowed(match) ? "" : undefined}
    >
      <div className="wv-screen">
        {src ? (
          <iframe
            key={src}
            src={src}
            title={`${name}: broadcast`}
            allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
            allowFullScreen
          />
        ) : (
          <>
            <CardSky />
            <button
              type="button"
              className="wv-hit"
              data-match={match.id}
              onClick={onFocus}
              aria-label={`Focus ${name}`}
            />
            <OnSky value>
              <Scoreboard view={view} board={board} />
            </OnSky>
            {mini ? null : <Maps view={view} />}
          </>
        )}
      </div>
      <div className="wv-bar">
        {view.live ? <Ping /> : null}
        <GameIcon game={view.discipline.id} size={mini ? 13 : 15} />
        {/* The game and the part of the event; the event itself is the heading over the tile. */}
        <span className="wv-where">
          <b>{mini ? view.discipline.short : view.discipline.name}</b>
          <small>{view.where}</small>
        </span>
        {src ? (
          <span className="wv-mini-score">
            {view.veiled ? <Later size="s" id={match.id} /> : leadOf(view).join(":")}
          </span>
        ) : null}
        {mini ? null : (
          <TileTools match={match} name={name} onHide={onHide}>
            {src ? (
              <button
                type="button"
                className="wv-tool"
                onClick={onSound}
                aria-label={sound ? "Mute" : "Sound on"}
                title={sound ? "Mute" : "Sound on"}
              >
                {sound ? <Volume2 size={15} aria-hidden /> : <VolumeX size={15} aria-hidden />}
              </button>
            ) : null}
            {src ? (
              <button
                type="button"
                className="wv-tool"
                onClick={onFocus}
                aria-label={`Focus ${name}`}
                title="Focus"
              >
                <Maximize2 size={14} aria-hidden />
              </button>
            ) : null}
            {can ? (
              <button
                type="button"
                className="wv-tool"
                data-k={src ? "on" : undefined}
                onClick={() => onPlay(!src)}
                aria-label={src ? "Stop the broadcast" : "Play the broadcast"}
                title={src ? "Stop the broadcast" : "Play the broadcast"}
              >
                <Play size={14} aria-hidden data-fill="" />
              </button>
            ) : elsewhere ? (
              <a
                className="wv-tool"
                data-word=""
                href={broadcastOf(match)!.url}
                target="_blank"
                rel="noreferrer"
                aria-label={`Watch on ${platformOf(broadcastOf(match)!)}`}
              >
                {platformOf(broadcastOf(match)!)}
                <ArrowUpRight size={14} aria-hidden />
              </a>
            ) : null}
          </TileTools>
        )}
      </div>
    </article>
  );
}

/**
 * A match of a team game in focus: its broadcast, large, where the viewer asks for it, the
 * score, the maps, and the way to everything else on the match's own page.
 */
export function MatchFocus({
  match,
  board,
  width,
  playing,
  onPlay,
}: {
  match: Match;
  board: Board;
  width: number;
  playing: boolean;
  onPlay: (on: boolean) => void;
}) {
  const view = board.view(match);
  const room = useRoom();
  const src = playing ? streamOf(match, width, false) : undefined;
  // Until its broadcast plays here, a match in focus is the card the Live page leads with. Its
  // broadcast plays in the focus where it fits there, and otherwise in the dock, as on Live.
  if (!src)
    return (
      <div className="wv-mfocus">
        <Front
          view={view}
          board={board}
          size={room ? "stage" : "row"}
          chips={view.veiled}
          onWatch={streamOf(match, width, false) ? () => onPlay(true) : undefined}
        />
        <HowItGoes view={view} />
      </div>
    );
  return (
    <div className="wv-mfocus">
      <div className="wv-screen wv-screen-big">
        <iframe
          key={src}
          src={src}
          title={`${nameOfView(view)}: broadcast`}
          allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
          allowFullScreen
        />
      </div>
      <Scoreboard view={view} board={board} />
      <HowItGoes view={view} />
    </div>
  );
}
