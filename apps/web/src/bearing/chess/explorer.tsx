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

/** "1–0", "½–½", "0–1". */
function score(result: string): string {
  return result === "1-0" ? "1–0" : result === "0-1" ? "0–1" : result === "1/2-1/2" ? "½–½" : "–";
}

/** White's wins, the draws and Black's wins, as a bar with their shares written in. */
function Results({ white, draws, black }: { white: number; draws: number; black: number }) {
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
      {parts.map(([k, n]) =>
        n ? (
          <i key={k} data-k={k} style={{ flexGrow: n }}>
            {part(n) >= 12 ? `${part(n)}%` : ""}
          </i>
        ) : null,
      )}
    </div>
  );
}

/** One game of the archive, to open: who played, how it ended, when. */
function GameLink({ g }: { g: RefGame }) {
  const h = g.header;
  const white = shownName(h[2]).family;
  const black = shownName(h[6]).family;
  const elo = [h[4], h[8]].filter(Boolean);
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
      {elo.length ? (
        <i className="bx-num">{Math.round(elo.reduce((a, b) => a + b) / elo.length)}</i>
      ) : (
        <i />
      )}
      <em data-k={h[9]}>{score(h[9])}</em>
    </Link>
  );
}

/** The best games, ranked again across both sources by the players' mean rating. */
function bestOf(games: RefGame[], n: number): RefGame[] {
  const elo = (g: RefGame) => {
    const e = [g.header[4], g.header[8]].filter(Boolean);
    return e.length ? e.reduce((a, b) => a + b) / e.length : 0;
  };
  return [...games].sort((a, b) => elo(b) - elo(a)).slice(0, n);
}

function GamesOf({ view }: { view: PositionView }) {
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
  const games = bestOf(best.games, 4);
  // The first: the earliest game read here, unless a day before it is known without its game
  // (a lone game's day is in its header alone, so the latest of each source counts too).
  const dayOf = (g: RefGame) => dayOrdinal(trustedDay(g.source, g.header[0]), true);
  const dated = (marks.games ?? []).filter((g) => dayOf(g)).sort((a, b) => dayOf(a) - dayOf(b));
  const first =
    dated[0] && (!view.first || dayOf(dated[0]) <= view.first.day) ? dated[0] : undefined;
  const latest = dated.filter((g) => g !== first).at(-1);
  const shown = new Set(games.map((g) => g.id));
  const line = (label: string, g: RefGame | undefined) =>
    g && !shown.has(g.id) ? (
      <p className="bx-ex-mark">
        <span>{label}</span>
        <Link to="/game/$gameId" params={{ gameId: g.id }}>
          {shownName(g.header[2]).family} – {shownName(g.header[6]).family}
        </Link>
        <small>{longDay(g.header[0])}</small>
      </p>
    ) : null;
  return (
    <>
      <div className="bx-ex-games">
        {games.map((g) => (
          <GameLink key={g.id} g={g} />
        ))}
      </div>
      {line("First", first)}
      {view.games > 1 && latest?.id !== first?.id ? line("Latest", latest) : null}
    </>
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
  day,
  plies,
  onGo,
}: {
  novelty: Novelty;
  keys: Key[];
  sans: string[];
  /** The game of the archive judged as of its day; none for a game being played. */
  game?: SelfGame;
  day?: string;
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
        Known ground to move {Math.ceil(novelty.depth / 2)}, as deep as the archive’s positions go.
      </p>
    );
  }
  const games = before.view?.games;
  // A game of the archive: what came after its day is no matter here, only since when.
  const first = before.view?.first?.day;
  const since = first ? String(Math.floor(first / 512)) : undefined;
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
          ? `No game before ${day ? longDay(day) : "it"} had reached the position after it.`
          : "No game in the archive had reached the position after it."}
        {game
          ? since
            ? ` The position before it had been reached since ${since}.`
            : ""
          : games
            ? ` The position before it was known from ${count.format(games)} game${games === 1 ? "" : "s"}.`
            : ""}
        {game && followers
          ? ` ${count.format(followers)} later game${followers === 1 ? "" : "s"} reached it too.`
          : ""}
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
  day,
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
  /** The game's day, for a game of the archive. */
  day?: string;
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
  if (position.state === "off" || (position.state === "waiting" && !depth)) return null;
  const view = position.view;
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
            day={day}
            plies={plies}
            onGo={onGo}
          />
        ) : null}
        {!at ? (
          <p className="bx-ex-none">
            The archive’s positions go to move {Math.ceil(depth / 2)}; this one is past them.
          </p>
        ) : position.state === "failed" ? (
          <p className="bx-ex-none">The archive did not answer.</p>
        ) : !view ? (
          <i className="bx-ex-wait" />
        ) : !view.games ? (
          <p className="bx-ex-none">
            {self
              ? "No other game of the archive reached this position."
              : "No game of the archive reached this position."}
          </p>
        ) : (
          <>
            <Results white={view.white} draws={view.draws} black={view.black} />
            <NextMoves fen={fen} view={view} onPlay={onPlay} />
            <GamesOf view={view} />
          </>
        )}
      </div>
    </>
  );
}
