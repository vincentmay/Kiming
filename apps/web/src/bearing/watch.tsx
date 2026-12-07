import "./chess/chess.css";
import "./pages-watch.css";
import { Atlas, type Match, type Tournament } from "@bearing/domain";
import { Link, useNavigate, useRouter } from "@tanstack/react-router";
import {
  Check,
  ChevronRight,
  LayoutGrid,
  ListChecks,
  Minus,
  RotateCcw,
  Search,
  Star,
  X,
} from "lucide-react";
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { lichessId, roundOf, useRoundsGames, withLive } from "../lib/chess-live";
import { rawOf } from "../lib/later";
import { useVeiled } from "../lib/world";
import { type Board, useBoard } from "./board";
import { Back } from "./links";
import { type MatchView, summarize } from "./model";
import { MatchRow } from "./rows";
import { Sheet } from "./sheet";
import { Disc, EventMark, Flag, GameIcon, Ping, Waiting } from "./ui";
import { ChessFocus, ChessTile, MatchFocus, MatchTile, chessResult, gameOf } from "./watch-tiles";

/**
 * Many games at once: every board of a round of chess, the matches of a Major's swiss round,
 * or whatever is being played anywhere. How it is laid out follows how many games are shown:
 * one fills the screen, a few share it so that all of them are in sight at once, many become a
 * wall to scroll. Any game can be put in focus, large, with the others in a rail beside it;
 * any game can be taken off the screen and brought back; every game leads to its own page.
 */

export interface WatchSearch {
  /** One event: its live games and the boards of the round under way. */
  e?: string;
  /** The games the viewer chose to see, by id, in place of all of them. */
  m?: string;
  /** Games added to those shown by themselves (a board beyond the top ones), by id. */
  a?: string;
  /** Games taken off the screen, by id. */
  x?: string;
  /** The game in focus. */
  f?: string;
}

/** A list without one of its entries, as an address writes it. */
function without(list: string[], id: string): string | undefined {
  return list.filter((x) => x !== id).join(",") || undefined;
}

/** In the view of everything being played, a round of chess shows its top boards only. */
const TOP_BOARDS = 12;
/**
 * At most this many rounds of chess are listened to: Lichess allows an address two lines at a
 * time. The boards of other rounds show the position the store last had.
 */
const ROUNDS = 2;

const TIERS = { S: 0, A: 1, B: 2, C: 3, D: 4 } as const;

/** A part of the screen: the games of one event (of one round, for chess). */
interface Section {
  key: string;
  t: Tournament;
  /** The round, for chess; otherwise empty. */
  round: string;
  matches: Match[];
  /** Games of the same round that are not shown here. */
  more: number;
}

function isChess(atlas: Atlas, m: Match): boolean {
  return atlas.tournamentOf(m).discipline === "chess";
}

/** Where a match stands in its round: a board's number, in chess. */
function boardOf(atlas: Atlas, m: Match): number {
  const at = atlas.roundOf(m)?.matchIds.indexOf(m.id) ?? -1;
  return at < 0 ? 999 : at;
}

/**
 * The games this view can show. A round of chess is watched whole, so the boards already
 * decided stay in it; of a team game, the matches being played.
 */
function candidatesOf(atlas: Atlas, e: string | undefined): Match[] {
  const out = new Map<string, Match>();
  for (const m of atlas.live()) {
    if (e && m.tournamentId !== e) continue;
    out.set(m.id, m);
    if (!isChess(atlas, m)) continue;
    for (const id of atlas.roundOf(m)?.matchIds ?? []) {
      const x = atlas.match(id);
      if (x && x.status !== "scheduled") out.set(x.id, x);
    }
  }
  return [...out.values()];
}

/** The order of the screen: what the viewer follows, then the higher events, then the rest. */
function sectionsOf(atlas: Atlas, matches: Match[], all: Match[]): Section[] {
  const by = new Map<string, Section>();
  for (const m of matches) {
    const chess = isChess(atlas, m);
    const key = chess ? `${m.tournamentId}/${m.roundId}` : m.tournamentId;
    const section = by.get(key) ?? {
      key,
      t: atlas.tournamentOf(m),
      round: chess ? (atlas.roundOf(m)?.name ?? "") : "",
      matches: [],
      more: 0,
    };
    section.matches.push(m);
    by.set(key, section);
  }
  for (const s of by.values()) {
    const chess = s.t.discipline === "chess";
    s.matches.sort((x, y) =>
      chess
        ? boardOf(atlas, x) - boardOf(atlas, y)
        : Number(y.status === "live") - Number(x.status === "live") ||
          x.scheduledAt.localeCompare(y.scheduledAt) ||
          x.id.localeCompare(y.id),
    );
    const shown = new Set(s.matches.map((m) => m.id));
    s.more = all.filter(
      (m) =>
        !shown.has(m.id) && (chess ? `${m.tournamentId}/${m.roundId}` : m.tournamentId) === s.key,
    ).length;
  }
  const followed = (s: Section) => s.matches.some((m) => atlas.isFollowed(m));
  return [...by.values()].sort(
    (x, y) =>
      Number(followed(y)) - Number(followed(x)) ||
      TIERS[x.t.tier] - TIERS[y.t.tier] ||
      y.matches.length - x.matches.length ||
      x.t.name.localeCompare(y.t.name),
  );
}

/**
 * What is shown when the viewer has not chosen: everything of one event; of everything being
 * played, a round of chess by its top boards and the boards of anyone the viewer follows.
 */
function defaultsOf(atlas: Atlas, candidates: Match[], e: string | undefined): Match[] {
  if (e) return candidates;
  return candidates.filter(
    (m) => !isChess(atlas, m) || boardOf(atlas, m) < TOP_BOARDS || atlas.isFollowed(m),
  );
}

/** The live chess of the games shown, as Lichess has it this second. */
function useHeardBoard(base: Board, shown: Match[], focus: string | undefined): Board {
  const rounds = useMemo(() => {
    const count = new Map<string, number>();
    for (const m of shown) {
      if (m.status !== "live" || !lichessId(m.id)) continue;
      const playing = m.games.find((g) => g.status === "live" && g.ref);
      const id = playing ? roundOf(playing) : m.games[0]?.ref ? undefined : lichessId(m.roundId);
      // The game in focus is listened to first.
      if (id) count.set(id, (count.get(id) ?? 0) + (m.id === focus ? 1000 : 1));
    }
    return [...count.entries()]
      .sort((x, y) => y[1] - x[1])
      .slice(0, ROUNDS)
      .map(([id]) => id);
  }, [shown, focus]);
  const heard = useRoundsGames(rounds);
  const raw = rawOf(base.atlas);
  const whole = useMemo(() => {
    if (!Object.keys(heard).length) return raw;
    let changed = false;
    const matches = raw.world.matches.map((m) => {
      if (!lichessId(m.id)) return m;
      const next = withLive(m, heard);
      if (next !== m) changed = true;
      return next;
    });
    return changed ? new Atlas({ ...raw.world, matches }) : raw;
  }, [raw, heard]);
  const atlas = useVeiled(whole);
  return useMemo(
    () => ({
      ...base,
      atlas,
      view: (m: Match) => summarize(atlas, m, base.now, base.times),
    }),
    [base, atlas],
  );
}

/**
 * The columns that show every tile as large as it can be while all of them stay in sight, or,
 * where that would make them too small, as many columns as tiles of the smallest size fit.
 * `across` is a tile's width for its height.
 */
function fit(
  n: number,
  width: number,
  height: number,
  across: (height: number) => number,
  least: number,
  gap: number,
): { cols: number; size: number } {
  if (n <= 0 || width <= 0) return { cols: 1, size: width };
  let best = { cols: 1, size: 0 };
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    const w = (width - gap * (cols - 1)) / cols;
    const h = (height - gap * (rows - 1)) / rows;
    const size = Math.min(w, across(h));
    if (size > best.size) best = { cols, size };
  }
  if (best.size >= least) return best;
  const cols = Math.max(1, Math.floor((width + gap) / (least + gap)));
  return { cols, size: (width - gap * (cols - 1)) / cols };
}

/**
 * The width of an element and how much of the window's height is left under its top. A ref
 * that is a callback, so that it measures the element whenever it appears (the page may first
 * show that it is waiting).
 */
function useRoom<T extends HTMLElement>(): [(el: T | null) => void, number, number] {
  const [el, setEl] = useState<T | null>(null);
  const [room, setRoom] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    if (!el) return;
    const measure = () => {
      const top = el.getBoundingClientRect().top + window.scrollY;
      // The capsule at the foot of a phone's screen takes its share.
      const foot = window.matchMedia("(max-width: 899.98px)").matches ? 96 : 24;
      setRoom({ width: el.clientWidth, height: Math.max(320, window.innerHeight - top - foot) });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [el]);
  return [setEl, room.width, room.height];
}

/** A round of chess at a glance: how many games are decided, and how. */
function RoundBar({ matches }: { matches: Match[] }) {
  let white = 0;
  let draw = 0;
  let black = 0;
  let live = 0;
  for (const m of matches) {
    if (m.veiled) continue;
    const { game } = gameOf(m);
    const result = chessResult(game);
    if (result === "1–0") white++;
    else if (result === "0–1") black++;
    else if (result) draw++;
    else if (m.status === "live") live++;
  }
  const done = white + draw + black;
  const all = done + live;
  if (!all || !done) return live ? <span className="wv-count">{`${live} live`}</span> : null;
  const part = (n: number) => `${(n / all) * 100}%`;
  return (
    <span
      className="wv-round"
      title={`White won ${white}, ${draw} drawn, Black won ${black}; ${live} being played`}
    >
      <span className="wv-roundbar" aria-hidden>
        <i data-k="w" style={{ width: part(white) }} />
        <i data-k="d" style={{ width: part(draw) }} />
        <i data-k="b" style={{ width: part(black) }} />
      </span>
      <span className="wv-count">{`${done} of ${all} decided`}</span>
    </span>
  );
}

function SectionHead({
  section,
  scoped,
  compact,
}: {
  section: Section;
  /** The view is of this one event: its name is the page's. */
  scoped: boolean;
  compact?: boolean;
}) {
  const { t, round, matches, more } = section;
  const live = matches.filter((m) => m.status === "live").length;
  return (
    <div className="wv-sh" data-compact={compact ? "" : undefined}>
      {scoped ? null : (
        <Link to="/tournament/$tournamentId" params={{ tournamentId: t.id }} className="wv-sh-name">
          {t.image ? (
            <EventMark image={t.image} size={compact ? 18 : 22} game={t.discipline} />
          ) : null}
          <b>{t.name}</b>
          <ChevronRight size={15} aria-hidden />
        </Link>
      )}
      {round ? <span className="wv-sh-round">{round}</span> : null}
      {t.discipline === "chess" ? (
        <RoundBar matches={matches} />
      ) : live ? (
        <span className="wv-count">
          <Ping />
          <span>{`${live} live`}</span>
        </span>
      ) : null}
      {more && !compact && !scoped ? (
        <Link to="/watch" search={{ e: t.id }} className="wv-sh-more">
          All {matches.length + more} boards
          <ChevronRight size={15} aria-hidden />
        </Link>
      ) : null}
    </div>
  );
}

/** What the list of games is narrowed to: everything, what is live, what the viewer follows… */
type Filter = "all" | "live" | "following" | "shown" | `game:${string}`;

/** Text as a search compares it: no case, no accents ("Ding Liren" for "ding", "Gukesh" for "gukesh"). */
const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

interface PickRow {
  match: Match;
  view: MatchView;
  followed: boolean;
  text: string;
}

/** Choosing the games on the screen: found by name, narrowed by kind, by event or one by one. */
function Picker({
  open,
  onClose,
  sections,
  shown,
  onChoose,
  onAll,
  onOnly,
  board,
}: {
  open: boolean;
  onClose: () => void;
  sections: Section[];
  shown: Set<string>;
  onChoose: (ids: string[], on: boolean) => void;
  onAll: () => void;
  onOnly: (ids: string[]) => void;
  board: Board;
}) {
  const total = sections.reduce((n, s) => n + s.matches.length, 0);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Games on screen"
      line={`${shown.size} of ${total} on screen. Pick the ones you want to watch.`}
      className={total > 6 ? "wv-pick wv-pick-tall" : "wv-pick"}
    >
      <PickerBody
        sections={sections}
        shown={shown}
        onChoose={onChoose}
        onAll={onAll}
        onOnly={onOnly}
        onDone={onClose}
        board={board}
      />
    </Sheet>
  );
}

function PickerBody({
  sections,
  shown,
  onChoose,
  onAll,
  onOnly,
  onDone,
  board,
}: {
  sections: Section[];
  shown: Set<string>;
  onChoose: (ids: string[], on: boolean) => void;
  onAll: () => void;
  onOnly: (ids: string[]) => void;
  onDone: () => void;
  board: Board;
}) {
  const { atlas } = board;
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const groups = useMemo(
    () =>
      sections.map((s) => ({
        s,
        rows: s.matches.map((match): PickRow => {
          const view = board.view(match);
          const names = view.sides.flatMap((x) => [x.name, x.label, x.full ?? ""]);
          return {
            match,
            view,
            followed: atlas.isFollowed(match),
            text: fold([s.t.name, s.round, view.where, ...names].join(" ")),
          };
        }),
      })),
    [sections, board, atlas],
  );
  const every = groups.flatMap((g) => g.rows);
  const games = [...new Map(every.map((r) => [r.view.discipline.id, r.view.discipline])).values()];
  const passes = (r: PickRow, k: Filter) =>
    k === "all"
      ? true
      : k === "live"
        ? r.view.live
        : k === "following"
          ? r.followed
          : k === "shown"
            ? shown.has(r.match.id)
            : r.view.discipline.id === k.slice(5);
  const count = (k: Filter) => every.filter((r) => passes(r, k)).length;
  const words = fold(query).split(/\s+/).filter(Boolean);
  const found = groups
    .map((g) => ({
      ...g,
      rows: g.rows.filter((r) => passes(r, filter) && words.every((w) => r.text.includes(w))),
    }))
    .filter((g) => g.rows.length);
  const followed = every.filter((r) => r.followed).map((r) => r.match.id);
  const filters: { k: Filter; label: ReactNode; title?: string }[] = [
    { k: "all", label: "All" },
    { k: "live", label: "Live" },
    ...(followed.length ? [{ k: "following" as const, label: "Following" }] : []),
    { k: "shown", label: "On screen" },
    ...(games.length > 1
      ? games.map((d) => ({
          k: `game:${d.id}` as const,
          label: (
            <>
              <GameIcon game={d.id} size={14} />
              {d.short}
            </>
          ),
          title: d.name,
        }))
      : []),
  ];

  return (
    <>
      <div className="wv-pick-bar">
        <label className="wv-pick-find">
          <Search size={16} aria-hidden />
          <span className="bx-only">Find a game</span>
          <input
            type="search"
            placeholder="Player, team or event"
            value={query}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => setQuery(event.target.value)}
          />
          {query ? (
            <button type="button" aria-label="Clear the search" onClick={() => setQuery("")}>
              <X size={14} aria-hidden />
            </button>
          ) : null}
        </label>
        <div className="wv-pick-filters" role="group" aria-label="Show">
          {filters.map(({ k, label, title }) => (
            <button
              key={k}
              type="button"
              aria-pressed={filter === k}
              title={title}
              onClick={() => setFilter(filter === k && k !== "all" ? "all" : k)}
            >
              {label}
              <small>{count(k)}</small>
            </button>
          ))}
        </div>
      </div>

      <div className="wv-pick-list">
        {found.map(({ s, rows }) => {
          const ids = rows.map((r) => r.match.id);
          const on = ids.filter((id) => shown.has(id)).length;
          const all = on === ids.length;
          // Taking every game of the section off the screen is refused if it would leave it empty.
          const stuck = all && shown.size <= on;
          const t = s.t;
          return (
            <section key={s.key} className="wv-pick-sec">
              <div className="wv-pick-h" data-one={ids.length === 1 ? "" : undefined}>
                {ids.length > 1 ? (
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={all ? true : on ? "mixed" : false}
                    aria-label={`All games of ${t.name}${s.round ? `, ${s.round}` : ""}`}
                    className="wv-pick-every"
                    disabled={stuck}
                    onClick={() => onChoose(ids, !all)}
                  >
                    <span className="wv-check">
                      {all ? (
                        <Check size={13} strokeWidth={3} aria-hidden />
                      ) : on ? (
                        <Minus size={13} strokeWidth={3} aria-hidden />
                      ) : null}
                    </span>
                  </button>
                ) : null}
                <span className="wv-pick-mark">
                  {t.image ? (
                    <EventMark image={t.image} size={28} game={t.discipline} />
                  ) : (
                    <GameIcon game={t.discipline} size={16} />
                  )}
                </span>
                <span className="wv-pick-ht">
                  <b>{t.name}</b>
                  <small>
                    {ids.length > 1
                      ? [s.round, `${on} of ${ids.length} shown`].filter(Boolean).join(" · ")
                      : (rows[0]?.view.discipline.name ?? "")}
                  </small>
                </span>
                {ids.length > 1 ? (
                  <button
                    type="button"
                    className="wv-pick-only"
                    onClick={() => {
                      onOnly(ids);
                      onDone();
                    }}
                  >
                    Only these
                  </button>
                ) : null}
              </div>
              <ul>
                {rows.map((r) => (
                  <PickLine
                    key={r.match.id}
                    row={r}
                    board={board}
                    on={shown.has(r.match.id)}
                    last={shown.size === 1}
                    onPress={() => onChoose([r.match.id], !shown.has(r.match.id))}
                  />
                ))}
              </ul>
            </section>
          );
        })}
        {found.length ? null : (
          <div className="wv-pick-none">
            <Search size={22} aria-hidden />
            <b>{query ? `Nothing found for “${query.trim()}”` : "No games here"}</b>
            <button
              type="button"
              className="bx-btn"
              data-k="quiet"
              onClick={() => {
                setQuery("");
                setFilter("all");
              }}
            >
              Show every game
            </button>
          </div>
        )}
      </div>

      <div className="wv-pick-foot">
        <button type="button" className="bx-btn" data-k="quiet" onClick={onAll}>
          <RotateCcw size={15} aria-hidden />
          Start over
        </button>
        {followed.length ? (
          <button
            type="button"
            className="bx-btn"
            data-k="quiet"
            onClick={() => {
              onOnly(followed);
              onDone();
            }}
          >
            <Star size={15} aria-hidden />
            Only mine
          </button>
        ) : null}
        <button type="button" className="bx-btn" data-k="main" onClick={onDone}>
          Done
        </button>
      </div>
    </>
  );
}

/** A side's points in a game of chess that is over: 1, ½ or 0. */
function pointsOf(match: Match, seat: number): string | undefined {
  const { game } = gameOf(match);
  if (!game || game.status !== "finished" || game.winner === undefined) return undefined;
  if (game.winner === "draw") return "½";
  return game.winner === seat ? "1" : "0";
}

/** One game in the picker: both sides on their own lines, the score beside each, and how it stands. */
function PickLine({
  row,
  board,
  on,
  last,
  onPress,
}: {
  row: PickRow;
  board: Board;
  on: boolean;
  last: boolean;
  onPress: () => void;
}) {
  const { match, view, followed } = row;
  const chess = view.discipline.id === "chess";
  const hidden = !!(match.veiled || view.veiled);
  const { game, index } = gameOf(match);
  const first = chess ? (game?.firstSide ?? 0) : 0;
  const seats = chess ? [first, 1 - first] : view.sides.map((_, i) => i);
  const scores = seats.map((i) =>
    hidden
      ? undefined
      : chess
        ? pointsOf(match, i)
        : view.headline.length === view.sides.length
          ? view.headline[i]
          : undefined,
  );
  const numbers = scores.map((x) => (x === "½" ? 0.5 : Number(x)));
  const best = Math.max(...numbers.filter((x) => !Number.isNaN(x)));
  const decided = !view.live && scores.every((x) => x !== undefined);
  const unit = view.discipline.unit.one;
  const state = hidden
    ? "Hidden"
    : view.live
      ? chess
        ? `Move ${game?.chess?.move ?? 1}`
        : match.games.length > 1
          ? `${unit[0]!.toUpperCase()}${unit.slice(1)} ${index + 1}`
          : "Live"
      : match.status === "finished"
        ? "Final"
        : "";
  const at = chess ? boardOf(board.atlas, match) : 999;
  const name = view.solo ? view.where : view.sides.map((x) => x.name).join(" v ");
  return (
    <li>
      <button
        type="button"
        role="checkbox"
        aria-checked={on}
        aria-label={name}
        className="wv-pl"
        data-done={match.status === "finished" ? "" : undefined}
        disabled={on && last}
        onClick={onPress}
      >
        <span className="wv-check">
          {on ? <Check size={13} strokeWidth={3} aria-hidden /> : null}
        </span>
        {chess && at < 999 ? <span className="wv-pl-no">{at + 1}</span> : null}
        <span className="wv-pl-sides">
          {view.solo || view.sides.length < 2 ? (
            <span className="wv-pl-side">
              <b>{view.where || view.tournament.name}</b>
            </span>
          ) : (
            seats.map((i, n) => {
              const side = view.sides[i];
              if (!side) return null;
              const player = chess && side.id ? board.atlas.player(side.id) : undefined;
              return (
                <span
                  key={i}
                  className="wv-pl-side"
                  data-won={decided && numbers[n] === best ? "" : undefined}
                >
                  {chess ? (
                    <>
                      <span className={n === 0 ? "wv-pl-pawn" : "wv-pl-pawn wv-pl-dark"} />
                      <Flag country={player?.country} keep />
                      {player?.title ? <i>{player.title}</i> : null}
                    </>
                  ) : (
                    <Disc side={side} size={20} />
                  )}
                  <b>{side.name}</b>
                  {player?.rating ? <small>{player.rating.value}</small> : null}
                  {scores[n] !== undefined ? <em>{scores[n]}</em> : null}
                </span>
              );
            })
          )}
        </span>
        <span className="wv-pl-state" data-live={view.live && !hidden ? "" : undefined}>
          {followed ? <Star size={12} className="wv-pl-star" aria-label="Followed" /> : null}
          {view.live && !hidden ? <Ping /> : null}
          {state}
        </span>
      </button>
    </li>
  );
}

const listOf = (s: string | undefined) => (s ? s.split(",").filter(Boolean) : []);

export function WatchPage({ e, m, a, x: hidden, f }: WatchSearch) {
  const base = useBoard(undefined, e ? { event: e } : undefined);
  const navigate = useNavigate();
  const [picking, setPicking] = useState(false);
  const [hideDone, setHideDone] = useState(false);
  const [playing, setPlaying] = useState<Set<string>>(() => new Set());
  const [sound, setSound] = useState<string>();

  const first = base.atlas;
  // A game that ends while the viewer looks stays on the screen, decided, until they hide it.
  const seen = useRef(new Set<string>());
  const candidates = useMemo(() => {
    const now = candidatesOf(first, e);
    const ids = new Set(now.map((x) => x.id));
    const ended = [...seen.current].flatMap((id) => {
      const x = ids.has(id) ? undefined : first.match(id);
      return x && x.status === "finished" && (!e || x.tournamentId === e) ? [x] : [];
    });
    for (const id of ids) seen.current.add(id);
    return [...now, ...ended];
  }, [first, e]);
  const chosen = !!(m || a || hidden);
  const defaults = useMemo(() => defaultsOf(first, candidates, e), [first, candidates, e]);
  const shownFirst = useMemo(() => {
    if (m) return listOf(m).flatMap((id) => first.match(id) ?? []);
    const out = new Set(listOf(hidden));
    const added = listOf(a).flatMap((id) => first.match(id) ?? []);
    return [...defaults, ...added].filter(
      (x, i, list) => !out.has(x.id) && list.findIndex((y) => y.id === x.id) === i,
    );
  }, [m, a, hidden, first, defaults]);
  const board = useHeardBoard(base, shownFirst, f);
  const { atlas } = board;

  // The same games, as the live line has them now.
  const all = useMemo(
    () => [
      ...new Map(
        [...candidates, ...shownFirst].map((x) => [x.id, atlas.match(x.id) ?? x]),
      ).values(),
    ],
    [candidates, shownFirst, atlas],
  );
  const shownAll = useMemo(
    () => shownFirst.map((x) => atlas.match(x.id) ?? x),
    [shownFirst, atlas],
  );
  const done = (x: Match) => x.status === "finished";
  const anyDone = shownAll.some(done);
  const shown = hideDone ? shownAll.filter((x) => !done(x) || x.id === f) : shownAll;
  const shownIds = useMemo(() => new Set(shownAll.map((x) => x.id)), [shownAll]);
  const sections = useMemo(() => sectionsOf(atlas, shown, all), [atlas, shown, all]);
  const pickable = useMemo(() => sectionsOf(atlas, all, all), [atlas, all]);
  const ordered = sections.flatMap((s) => s.matches);
  const focus = f ? ordered.find((x) => x.id === f) : undefined;
  // One game on the screen is in focus by itself.
  const alone = !focus && ordered.length === 1 ? ordered[0] : undefined;
  const focused = focus ?? alone;

  // ---- What the viewer does ----
  const set = (next: Partial<WatchSearch>) =>
    void navigate({
      to: "/watch",
      search: (s: WatchSearch) => {
        const out = { ...s, ...next };
        for (const k of Object.keys(out) as (keyof WatchSearch)[]) if (!out[k]) delete out[k];
        return out;
      },
      replace: true,
    });
  const router = useRouter();
  const stepped = useRef(false);
  const act = useRef({
    focus: (_id: string | undefined) => {},
    hide: (_id: string) => {},
  });
  act.current = {
    // Focusing a game is a step the way back undoes: from the grid it is a new entry, and
    // letting go of it goes back to that grid, where the step was taken here.
    focus: (id) => {
      if (id && !f) {
        stepped.current = true;
        void navigate({ to: "/watch", search: (s: WatchSearch) => ({ ...s, f: id }) });
        return;
      }
      if (!id && f && stepped.current) {
        stepped.current = false;
        return router.history.back();
      }
      set({ f: id });
    },
    // The address keeps what changed from what is shown by itself, so that it stays short.
    hide: (id) => {
      if (shownAll.length <= 1) return;
      const out = f === id ? undefined : f;
      if (m) return set({ m: without(listOf(m), id), f: out });
      if (listOf(a).includes(id)) return set({ a: without(listOf(a), id), f: out });
      set({ x: [...listOf(hidden), id].join(","), f: out });
    },
  };
  // Games put on or taken off the screen. The address keeps only what differs from what is shown
  // by itself, unless the viewer chose an exact list.
  const choose = (ids: string[], on: boolean) => {
    const next = new Set(shownIds);
    for (const id of ids) {
      if (on) next.add(id);
      else next.delete(id);
    }
    if (!next.size) return;
    const out = f && !next.has(f) ? undefined : f;
    if (m) return set({ m: [...next].join(","), f: out });
    const usual = new Set(defaults.map((x) => x.id));
    set({
      a: [...next].filter((id) => !usual.has(id)).join(",") || undefined,
      x: [...usual].filter((id) => !next.has(id)).join(",") || undefined,
      f: out,
    });
  };
  const only = (ids: string[]) => {
    if (!ids.length) return;
    set({
      m: ids.join(","),
      a: undefined,
      x: undefined,
      f: f && ids.includes(f) ? f : undefined,
    });
  };
  const reset = () => set({ m: undefined, a: undefined, x: undefined });
  const play = (id: string, on: boolean) => {
    setPlaying((was) => {
      const next = new Set(was);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
    // The first broadcast started has its sound; the next ones start muted.
    if (on && !sound) setSound(id);
    if (!on && sound === id) setSound(undefined);
  };

  // Escape lets go of the game in focus, where no sheet or menu is open.
  useEffect(() => {
    if (!focus) return;
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || document.querySelector("dialog[open]")) return;
      act.current.focus(undefined);
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [focus]);

  // ---- How it is laid out ----
  const [area, width, height] = useRoom<HTMLDivElement>();
  const chessMost = ordered.filter((x) => isChess(atlas, x)).length >= ordered.length / 2;
  // Events with a game or two share a row, so their headings take a row or two in all.
  const headed = sections.length > 1 || !(e && sections.length === 1);
  const heads = headed ? 46 * Math.min(sections.length, 2) : 0;
  const phone = width < 600;
  const grid = fit(
    ordered.length,
    width,
    height - heads,
    // A board's tile: the board with a player's line over and under it, and one under that.
    chessMost ? (h) => h - 76 : (h) => ((h - 46) * 16) / 9,
    phone ? 150 : chessMost ? 172 : 240,
    12,
  );
  // A match's screen needs more width than a board: where a column is narrower, it takes two.
  const spanOf = (x: Match) =>
    isChess(atlas, x) ? 1 : Math.min(grid.cols, Math.ceil((phone ? 300 : 240) / grid.size));
  const wide = width >= 1000;
  const rail = Math.min(420, Math.max(300, width * 0.3));

  const tile = (x: Match, mini: boolean, size: number) =>
    isChess(atlas, x) ? (
      <ChessTile
        key={x.id}
        match={x}
        board={board}
        mini={mini}
        onFocus={() => act.current.focus(x.id)}
        onHide={shownAll.length > 1 ? () => act.current.hide(x.id) : undefined}
      />
    ) : (
      <MatchTile
        key={x.id}
        match={x}
        board={board}
        mini={mini}
        width={size}
        playing={!mini && playing.has(x.id)}
        sound={sound === x.id}
        onPlay={(on) => play(x.id, on)}
        onSound={() => setSound((s) => (s === x.id ? undefined : x.id))}
        onFocus={() => act.current.focus(x.id)}
        onHide={shownAll.length > 1 ? () => act.current.hide(x.id) : undefined}
      />
    );

  // ---- The page ----
  const t = e ? atlas.tournament(e) : undefined;
  const title = t ? t.name : "Live now";
  const liveCount = shownAll.filter((x) => x.status === "live").length;

  if (!candidates.length && !shownFirst.length) {
    if (base.loading) return <Waiting inner at="watch" />;
    const soon = (e ? atlas.matchesOf(e) : atlas.upcoming())
      .filter((x) => x.status === "scheduled")
      .sort((x, y) => x.scheduledAt.localeCompare(y.scheduledAt))
      .slice(0, 6);
    return (
      <>
        <Back />
        <div className="wv-empty">
          <LayoutGrid size={28} aria-hidden />
          <h1>
            {t ? `Nothing of ${t.short || t.name} is being played` : "Nothing is being played"}
          </h1>
          <p>Every game being played shows up here, side by side, as soon as it starts.</p>
        </div>
        {soon.length ? (
          <>
            <h2 className="bx-h2">Next</h2>
            <div className="bx-rows">
              {soon.map((x) => (
                <MatchRow key={x.id} match={x} board={board} day />
              ))}
            </div>
          </>
        ) : null}
      </>
    );
  }

  const controls: ReactNode = (
    <div className="wv-acts">
      {anyDone ? (
        <button
          type="button"
          className="wv-chip"
          aria-pressed={hideDone}
          onClick={() => setHideDone((h) => !h)}
        >
          Hide finished
        </button>
      ) : null}
      {focused ? (
        <Link to="/match/$matchId" params={{ matchId: focused.id }} className="wv-chip">
          Match page
          <ChevronRight size={15} aria-hidden />
        </Link>
      ) : null}
      {focus ? (
        <button type="button" className="wv-chip" onClick={() => act.current.focus(undefined)}>
          <LayoutGrid size={15} aria-hidden />
          All games
        </button>
      ) : null}
      <button type="button" className="wv-chip" onClick={() => setPicking(true)}>
        <ListChecks size={15} aria-hidden />
        {shownAll.length === all.length
          ? `${all.length} ${all.length === 1 ? "game" : "games"}`
          : `${shownAll.length} of ${all.length}`}
      </button>
      {chosen ? (
        <button
          type="button"
          className="wv-chip"
          onClick={reset}
          aria-label="Show every game again"
          title="Show every game again"
        >
          <X size={15} aria-hidden />
          Reset
        </button>
      ) : null}
    </div>
  );

  const scoped = !!e && sections.length === 1;
  const wallSpan = (s: Section) =>
    Math.min(
      grid.cols,
      s.matches.reduce((n, x) => n + spanOf(x), 0),
    );
  // Beside a game in focus, the others small, by event.
  const railList = (list: Section[]) =>
    list.map((s) => (
      <section key={s.key} className="wv-sec">
        {list.length > 1 || !scoped ? <SectionHead section={s} scoped={scoped} compact /> : null}
        <div className="wv-grid" data-mini="">
          {s.matches.map((x) => tile(x, true, rail))}
        </div>
      </section>
    ));

  const others = sections
    .map((s) => ({ ...s, matches: s.matches.filter((x) => x.id !== focused?.id) }))
    .filter((s) => s.matches.length);

  const focusPanel = focused ? (
    <div className="wv-focus" data-alone={alone ? "" : undefined}>
      {isChess(atlas, focused) ? (
        <ChessFocus match={focused} board={board} />
      ) : (
        <MatchFocus
          match={focused}
          board={board}
          width={wide && others.length ? width - rail - 24 : width}
          playing={playing.has(focused.id)}
          onPlay={(on) => play(focused.id, on)}
        />
      )}
    </div>
  ) : null;

  return (
    <div className="wv-root">
      <Back />
      <header className="wv-head">
        <div>
          <h1>
            {t?.image ? <EventMark image={t.image} size={30} game={t.discipline} /> : null}
            {title}
          </h1>
          <p>
            {liveCount ? (
              <>
                <Ping />
                {liveCount} live
              </>
            ) : (
              "Nothing live"
            )}
            {scoped && sections[0]?.round ? ` · ${sections[0].round}` : ""}
            {scoped && sections[0] && sections[0].t.discipline === "chess" ? (
              <RoundBar matches={sections[0].matches} />
            ) : null}
          </p>
        </div>
        {controls}
      </header>

      <div ref={area} className="wv-area">
        {focused ? (
          <div
            className="wv-split"
            data-wide={wide && others.length ? "" : undefined}
            style={{ "--rail": `${rail}px` } as CSSProperties}
          >
            {focusPanel}
            {others.length ? (
              <aside className="wv-rail" aria-label="The other games">
                {railList(others)}
              </aside>
            ) : null}
          </div>
        ) : !sections.length ? (
          <div className="wv-empty">
            <LayoutGrid size={28} aria-hidden />
            <h1>Every game here is over</h1>
            <button
              type="button"
              className="bx-btn"
              data-k="quiet"
              onClick={() => setHideDone(false)}
            >
              Show the finished games
            </button>
          </div>
        ) : (
          <div
            className="wv-wall"
            style={{
              gridTemplateColumns: `repeat(${grid.cols}, minmax(0, ${Math.floor(grid.size)}px))`,
            }}
          >
            {sections.map((s) => (
              <section
                key={s.key}
                className="wv-sec"
                data-narrow={wallSpan(s) < 2 ? "" : undefined}
                style={{ gridColumn: `span ${wallSpan(s)}` }}
              >
                {sections.length > 1 || !scoped ? (
                  <SectionHead section={s} scoped={scoped} />
                ) : null}
                {s.matches.map((x) => {
                  const span = spanOf(x);
                  return span > 1 ? (
                    <div key={x.id} className="wv-cell" style={{ gridColumn: `span ${span}` }}>
                      {tile(x, false, grid.size * span + 12 * (span - 1))}
                    </div>
                  ) : (
                    tile(x, false, grid.size)
                  );
                })}
              </section>
            ))}
          </div>
        )}
      </div>

      <Picker
        open={picking}
        onClose={() => setPicking(false)}
        sections={pickable}
        shown={shownIds}
        onChoose={choose}
        onAll={reset}
        onOnly={only}
        board={board}
      />
    </div>
  );
}
