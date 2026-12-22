import "./explorer.css";

import { chessLine } from "@bearing/domain";
import { dayOrdinal, trustedDay } from "@bearing/domain/positions";
import { Link } from "@tanstack/react-router";
import { Sparkles } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { shownName } from "../../lib/history";
import {
  type Key,
  type Novelty,
  type PositionView,
  type RefGame,
  type SelfGame,
  usePosition,
  useRefGames,
  useStrays,
} from "../../lib/positions";
import { eventName, longDay } from "../history";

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

/** "1–0", "½–½", "0–1". */
function score(result: string): string {
  return result === "1-0" ? "1–0" : result === "0-1" ? "0–1" : result === "1/2-1/2" ? "½–½" : "–";
}

/** White's wins, the draws and Black's wins, as a bar with their shares written in. */
function Results({
  white,
  draws,
  black,
  told = false,
}: {
  white: number;
  draws: number;
  black: number;
  /** Say in words who won, where the share has room for it. */
  told?: boolean;
}) {
  const all = white + draws + black;
  if (!all) return null;
  const part = (n: number) => Math.round((n / all) * 100);
  const parts = [
    ["w", white, "White won"],
    ["d", draws, "Drawn"],
    ["b", black, "Black won"],
  ] as const;
  return (
    <div
      className="bx-ex-bar"
      role="img"
      aria-label={parts.map(([, n, said]) => `${said} ${part(n)}%`).join(", ")}
    >
      {parts.map(([k, n, said]) =>
        n ? (
          <i key={k} data-k={k} style={{ flexGrow: n }}>
            {part(n) >= (told ? (k === "d" ? 20 : 28) : 12)
              ? `${told ? `${said} ` : ""}${part(n)}%`
              : part(n) >= 12
                ? `${part(n)}%`
                : ""}
          </i>
        ) : null,
      )}
    </div>
  );
}

/**
 * The two players' ratings on average. Nobody has been rated over 3000: such a figure is a slip
 * of the record, and is left out.
 */
const meanElo = (h: RefGame["header"]): number => {
  const e = [h[4], h[8]].filter((n) => n && n <= 3000);
  return e.length ? e.reduce((a, b) => a + b) / e.length : 0;
};

/** One game of the archive, to open: who played, how it ended, when. */
function GameLink({ g }: { g: RefGame }) {
  const h = g.header;
  const white = shownName(h[2]).family;
  const black = shownName(h[6]).family;
  const elo = meanElo(h);
  return (
    <Link to="/game/$gameId" params={{ gameId: g.id }} className="bx-ex-game">
      <span>
        <b>
          {white} – {black}
        </b>
        <small>
          {[eventName(g.event), h[0].slice(0, 4)].filter(Boolean).join(" · ") || "Undated"}
        </small>
      </span>
      {elo ? (
        <i className="bx-num" title="The two players' ratings, on average">
          avg {Math.round(elo)}
        </i>
      ) : (
        <i />
      )}
      <em data-k={h[9]}>{score(h[9])}</em>
    </Link>
  );
}

/**
 * A game by its players and its year: the same for every record of it, whoever kept it. A record
 * may write a name the other way round ("Bobby Fischer"), so only its last word counts.
 */
export function refKey(h: RefGame["header"]): string {
  const family = (raw: string) => shownName(raw).family.split(" ").at(-1);
  return [String(h[0] ?? "").slice(0, 4), family(h[2]), family(h[6])].join("|").toLowerCase();
}

/**
 * Every game once: one kept by two sources, or twice by one, is one game. `deep`: the position is
 * one that hardly any game reached, where the same two players a year apart are a slip of the
 * record's year.
 */
function once(games: RefGame[], own?: string, deep = false): RefGame[] {
  const seen = new Set(own ? [own] : []);
  return games.filter((g) => {
    const key = refKey(g.header);
    const year = Number(key.slice(0, 4));
    const near = deep && year ? [year - 1, year, year + 1].map((y) => y + key.slice(4)) : [key];
    if (near.some((k) => seen.has(k))) return false;
    seen.add(key);
    return true;
  });
}

/** So few games reached a position that all of them can be read. */
const FEW = 8;
/** So many games reached it that it is the start of an opening, or of the game. */
const COMMON = 100_000;

/** A program at the board, by how such games name their players. */
const PROGRAM =
  /\b(\d+ ?cpu|x64|w32|bmi2|avx2?|popcnt|nn|stockfish|leela|lc0|alphazero|komodo|houdini|rybka|senpai|fritz|shredder|hiarcs|ethereal|critter|deep blue|berserk|tarnished|obsidian|dragon \d|20\d{6}|\d+\.\d+)\b/i;
const played = (g: RefGame) => !PROGRAM.test(`${g.header[2]} ${g.header[6]}`);

/** Before then a day in the record is more often a slip than a game. */
const FIRST_YEAR = 1834;

/** The best games between people, ranked again across both sources by the mean rating. */
function bestOf(all: RefGame[], n: number, own?: string, deep?: boolean): RefGame[] {
  const games = once(all, own, deep);
  const people = games.filter(played);
  return (people.length ? people : games)
    .sort((a, b) => meanElo(b.header) - meanElo(a.header))
    .slice(0, n);
}

function GamesOf({ view, own }: { view: PositionView; own?: string }) {
  // Four of each source's best, enough to rank; the first and the latest beside them.
  const top = useMemo(() => {
    const per = new Map<string, number>();
    return view.top.filter((t) => {
      const n = per.get(t.source) ?? 0;
      per.set(t.source, n + 1);
      return n < 4;
    });
  }, [view]);
  const best = useRefGames(top);
  const named = view.first?.ref !== undefined ? [{ ...view.first, ref: view.first.ref }] : [];
  const marks = useRefGames([...named, ...view.latest]);
  if (best.failed) return null;
  if (!best.games) return <i className="bx-ex-wait" style={{ height: 96 }} />;
  const deep = view.games <= FEW;
  const games = bestOf(best.games, 4, own, deep);
  // The first is said only where the day of the first game is known, and the game read is of
  // that day: the earliest of the latest games is not the first.
  const dayOf = (g: RefGame) => dayOrdinal(trustedDay(g.source, g.header[0]), true);
  const dated = once(marks.games ?? [], own, deep)
    .filter((g) => dayOf(g) >= FIRST_YEAR * 512 && played(g))
    .sort((a, b) => dayOf(a) - dayOf(b));
  const before = view.first && view.first.day >= FIRST_YEAR * 512 ? view.first.day : undefined;
  const first = dated[0] && before && dayOf(dated[0]) <= before ? dated[0] : undefined;
  const latest = dated.filter((g) => g !== first).at(-1);
  const shown = new Set(games.map((g) => refKey(g.header)));
  const line = (label: string, g: RefGame | undefined) =>
    g && !shown.has(refKey(g.header)) ? (
      <p className="bx-ex-mark">
        <span>{label}</span>
        <Link to="/game/$gameId" params={{ gameId: g.id }}>
          {shownName(g.header[2]).family} – {shownName(g.header[6]).family}
        </Link>
        <small>{longDay(g.header[0])}</small>
      </p>
    ) : null;
  if (!games.length) return null;
  // Of a position that everybody reaches, no first or latest game is worth naming.
  const told = view.games < COMMON;
  return (
    <div className="bx-ex-list">
      <div className="bx-ex-games">
        {games.map((g) => (
          <GameLink key={g.id} g={g} />
        ))}
      </div>
      {told ? line("First", first) : null}
      {told && view.games > 1 && latest?.id !== first?.id ? line("Latest", latest) : null}
    </div>
  );
}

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
