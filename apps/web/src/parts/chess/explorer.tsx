import { Sparkles } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { chessLine } from "@bearing/domain";
import {
  type Key,
  type Novelty,
  type PositionView,
  type SelfGame,
  usePosition,
  useRefGames,
  useStrays,
} from "~/data/positions";
import { FEW, FIRST_YEAR, GamesOf, once, Results } from "./position-games";

/**
 * A value that settles: what was asked a moment ago, while the viewer is still stepping. Values
 * are told apart by what they say (`id`), not by being the same object: a game being played
 * hands over new ones with every move.
 */
function useSettled<T>(value: T, id: string, ms: number): { value: T; moving: boolean } {
  const [settled, setSettled] = useState({ value, id });
  useEffect(() => {
    if (id === settled.id) return;
    const timer = setTimeout(() => setSettled({ value, id }), ms);
    return () => clearTimeout(timer);
    // The value goes with its id.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, ms, settled.id]);
  return { value: id === settled.id ? value : settled.value, moving: id !== settled.id };
}

const count = new Intl.NumberFormat("en-GB");

const NONE: PositionView["top"] = [];

/** The moves played from here, most played first: a press plays one on the board. */
function NextMoves({
  fen,
  view,
  onPlay,
}: {
  fen: string;
  view: PositionView;
  onPlay: (uci: string) => void;
}) {
  const moves = view.next
    .slice(0, 6)
    .map((m) => ({ ...m, san: chessLine(fen, [m.uci], 1)[0]?.san }))
    .filter((m) => m.san);
  if (!moves.length) return null;
  const most = moves[0]!.games;
  return (
    <div className="bx-ex-moves">
      {moves.map((m) => (
        <button
          key={m.uci}
          type="button"
          onClick={() => onPlay(m.uci)}
          title={`Play ${m.san} on the board`}
        >
          <b>{m.san}</b>
          <span className="bx-num">{count.format(m.games)}</span>
          <span
            className="bx-ex-share"
            style={{ width: `${Math.max(8, (m.games / most) * 100)}%` }}
          >
            <Results white={m.white} draws={m.draws} black={m.black} />
          </span>
        </button>
      ))}
    </div>
  );
}

/**
 * Where the game left known ground: the move no game before had played (for a game of the
 * archive, no game before its day), with a press that goes there.
 */
function NoveltyNote({
  novelty,
  keys,
  sans,
  game,
  plies,
  onGo,
}: {
  novelty: Novelty;
  keys: Key[];
  sans: string[];
  /** The game of the archive judged as of its day; none for a game being played. */
  game?: SelfGame;
  plies: number;
  onGo: (ply: number) => void;
}) {
  const at = novelty.novelty;
  // How many games reached the position before the novelty, and the one after it later.
  const before = usePosition(at ? keys[at - 1] : undefined, game);
  const after = usePosition(at && game ? keys[at] : undefined, game);
  const written = (ply: number) =>
    `${Math.ceil(ply / 2)}${ply % 2 ? "." : "…"} ${sans[ply - 1] ?? ""}`;
  if (!at) {
    if (novelty.known >= plies)
      return (
        <p className="bx-ex-novelty" data-k="known">
          {game
            ? "Every move had been played before."
            : "Every move so far has been played before."}
        </p>
      );
    return (
      <p className="bx-ex-novelty" data-k="known">
        Every move up to move {Math.ceil(novelty.depth / 2)} had been played before.
      </p>
    );
  }
  const games = before.view?.games;
  // A game of the archive: what came after its day is no matter here, only since when.
  const first = before.view?.first?.day;
  const since = first && first >= FIRST_YEAR * 512 ? String(Math.floor(first / 512)) : undefined;
  const followers = after.view?.games ?? 0;
  return (
    <div className="bx-ex-novelty">
      <button type="button" onClick={() => onGo(at)} title="Go to the move">
        <Sparkles size={14} aria-hidden />
        {game ? "New at the time" : "Novelty"}
        <b>{written(at)}</b>
      </button>
      <span>
        {game
          ? "Nobody had played it in this position before."
          : "Nobody in the archive has played it in this position."}
        {game
          ? since
            ? ` The position itself was known since ${since}.`
            : ""
          : games
            ? ` The position itself is known from ${count.format(games)} game${games === 1 ? "" : "s"}.`
            : ""}
        {/* One alone may be this game itself, on record a second time. */}
        {game && followers > 1 ? ` ${count.format(followers)} later games followed it.` : ""}
      </span>
    </div>
  );
}

/**
 * Beside a game, the archive's knowledge of the position on the board: how many games reached
 * it and how they ended, the moves played from it, the best games and the first; and where the
 * game itself left known ground.
 */
export function Explorer({
  fen,
  at,
  self,
  game,
  novelty,
  keys,
  sans,
  own,
  plies,
  depth,
  onPlay,
  onGo,
}: {
  fen: string;
  /** The position's key, where it is one the index can know (no deeper than its depth). */
  at: Key | undefined;
  /** The game looked at, where the position is on its line: it comes off the numbers. */
  self?: SelfGame & { next?: string };
  /** The game of the archive, wherever the board stands: its novelty is judged as of its day. */
  game?: SelfGame;
  novelty?: Novelty;
  keys: Key[];
  sans: string[];
  /** The game of the archive itself (`refKey`): its other records are not other games. */
  own?: string;
  plies: number;
  depth: number;
  onPlay: (uci: string) => void;
  onGo: (ply: number) => void;
}) {
  // Stepping through the moves asks nothing until the board stands still a moment.
  const id = `${at?.join(":") ?? "-"}|${self ? `${self.source}:${self.ref}:${self.next ?? ""}` : ""}`;
  const settled = useSettled({ at, self }, id, 250);
  const settledAt = settled.value.at;
  const settledSelf = settled.value.self;
  const position = usePosition(settledAt, settledSelf);
  const found = position.view;
  // A move the index has for this position that cannot be played in it is another position's,
  // filed under the same mark: its games come off, and those named are looked through.
  const alien = useMemo(
    () => found?.next.filter((m) => !chessLine(fen, [m.uci], 1)[0]?.san) ?? [],
    [found, fen],
  );
  const mixed = alien.length > 0 && !settled.moving;
  const strange = useMemo(() => (mixed ? alien.map((m) => m.uci) : []), [mixed, alien]);
  const named = useMemo(
    () => (found ? [...found.top, ...found.latest, ...(found.first ? [found.first] : [])] : NONE),
    [found],
  );
  const { strays, settled: sifted } = useStrays(settledAt, named, strange);
  const all = useMemo(() => {
    if (!found || !mixed) return found;
    const less = (of: "games" | "white" | "draws" | "black") =>
      Math.max(0, found[of] - alien.reduce((n, m) => n + m[of], 0));
    const own = (g: { source: string; ref?: number }) => !strays.has(`${g.source}:${g.ref ?? -1}`);
    return {
      ...found,
      games: less("games"),
      white: less("white"),
      draws: less("draws"),
      black: less("black"),
      next: found.next.filter((m) => !alien.includes(m)),
      top: found.top.filter(own),
      latest: found.latest.filter(own),
      first: found.first && own(found.first) ? found.first : undefined,
    };
  }, [found, mixed, alien, strays]);
  // Where the games are few enough to be read, each counts once however many records it has.
  const few = all && all.games <= FEW && all.top.length >= all.games ? all.top : NONE;
  const read = useRefGames(few);
  const view = useMemo(() => {
    if (!all || !few.length || read.games?.length !== few.length) return all;
    const games = once(read.games, own, true);
    const ended = (result: string) => games.filter((g) => g.header[9] === result).length;
    return {
      ...all,
      games: games.length,
      white: ended("1-0"),
      draws: ended("1/2-1/2"),
      black: ended("0-1"),
      next: all.next.map((m) => ({ ...m, games: Math.min(m.games, games.length) })),
    };
  }, [all, few, read.games, own]);
  if (position.state === "off" || (position.state === "waiting" && !depth)) return null;
  const moving = settled.moving;
  return (
    <>
      <div className="bx-cap">
        <span>In the archive</span>
        {view && !moving && view.games ? (
          <span className="bx-num">
            {count.format(view.games)} game{view.games === 1 ? "" : "s"}
          </span>
        ) : null}
      </div>
      <div className="bx-ex" data-moving={moving ? "" : undefined}>
        {novelty ? (
          <NoveltyNote
            novelty={novelty}
            keys={keys}
            sans={sans}
            game={game}
            plies={plies}
            onGo={onGo}
          />
        ) : null}
        {!at ? (
          <p className="bx-ex-none">
            Earlier games are compared up to move {Math.ceil(depth / 2)}.
          </p>
        ) : position.state === "failed" ? (
          <p className="bx-ex-none">The archive did not answer.</p>
        ) : !view || !sifted ? (
          <i className="bx-ex-wait" />
        ) : !view.games ? (
          <p className="bx-ex-none">
            {self
              ? "No other game of the archive reached this position."
              : "No game of the archive reached this position."}
          </p>
        ) : (
          <>
            <Results white={view.white} draws={view.draws} black={view.black} told />
            <NextMoves fen={fen} view={view} onPlay={onPlay} />
            <GamesOf view={view} own={own} />
          </>
        )}
      </div>
    </>
  );
}
