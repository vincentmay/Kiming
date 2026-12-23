import { Link } from "@tanstack/react-router";
import { useMemo } from "react";
import { dayOrdinal, trustedDay } from "@bearing/domain/positions";
import { shownName } from "~/data/history";
import { type PositionView, type RefGame, useRefGames } from "~/data/positions";
import { eventName, longDay } from "~/screens/player/chess-history";

/** "1–0", "½–½", "0–1". */
function score(result: string): string {
  return result === "1-0" ? "1–0" : result === "0-1" ? "0–1" : result === "1/2-1/2" ? "½–½" : "–";
}

/** White's wins, the draws and Black's wins, as a bar with their shares written in. */
export function Results({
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
export function once(games: RefGame[], own?: string, deep = false): RefGame[] {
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
export const FEW = 8;

/** So many games reached it that it is the start of an opening, or of the game. */
const COMMON = 100_000;

/** A program at the board, by how such games name their players. */
const PROGRAM =
  /\b(\d+ ?cpu|x64|w32|bmi2|avx2?|popcnt|nn|stockfish|leela|lc0|alphazero|komodo|houdini|rybka|senpai|fritz|shredder|hiarcs|ethereal|critter|deep blue|berserk|tarnished|obsidian|dragon \d|20\d{6}|\d+\.\d+)\b/i;

const played = (g: RefGame) => !PROGRAM.test(`${g.header[2]} ${g.header[6]}`);

/** Before then a day in the record is more often a slip than a game. */
export const FIRST_YEAR = 1834;

/** The best games between people, ranked again across both sources by the mean rating. */
function bestOf(all: RefGame[], n: number, own?: string, deep?: boolean): RefGame[] {
  const games = once(all, own, deep);
  const people = games.filter(played);
  return (people.length ? people : games)
    .sort((a, b) => meanElo(b.header) - meanElo(a.header))
    .slice(0, n);
}

export function GamesOf({ view, own }: { view: PositionView; own?: string }) {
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
