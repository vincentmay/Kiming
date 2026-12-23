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
import { lichessId, roundOf, useRoundsGames, withLive } from "~/data/chess-live";
import { rawOf } from "~/viewer/hidden-scores";
import { acrossOf, fit } from "./wall";
import { bundle } from "~/view/live";
import { useVeiled } from "~/data/world/atlas";
import { type Board, useBoard } from "~/view/board";
import { Back } from "~/parts/back";
import { usePrevious } from "~/view/trail";
import { type MatchView, summarize } from "~/view/match";
import { ListedRow } from "~/parts/rows/round-line";
import { Sheet } from "~/ui/sheet";
import { Disc } from "~/parts/marks/disc";
import { EventMark } from "~/parts/marks/event";
import { Flag } from "~/parts/marks/flag";
import { GameIcon } from "~/parts/marks/game";
import { Ping } from "~/ui/ping";
import { Waiting } from "~/ui/waiting";
import { ChessFocus, ChessTile, MatchFocus, MatchTile, chessResult, gameOf, leadOf } from "./tiles";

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
  /** "live": the games that are over are left out. */
  only?: "live";
}

/** The games last chosen for the wall of everything, for as long as the tab is open. */
const WALL = "kiming.wall.v1";
type Wall = Pick<WatchSearch, "m" | "a" | "x" | "only">;

function readWall(): Wall | undefined {
  try {
    const kept = JSON.parse(sessionStorage.getItem(WALL) ?? "null") as Wall | null;
    return kept && Object.values(kept).some(Boolean) ? kept : undefined;
  } catch {
    return undefined;
  }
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
  /** Every game of the round, for chess, shown here or not: what the count of it goes by. */
  whole: Match[];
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
      whole: chess ? (atlas.roundOf(m)?.matchIds ?? []).flatMap((id) => atlas.match(id) ?? []) : [],
      more: 0,
    };
    section.matches.push(m);
    by.set(key, section);
  }
  for (const s of by.values()) {
    const chess = s.t.discipline === "chess";
    s.matches.sort(
      (x, y) =>
        // What is being played comes before what has ended, in a round of chess as anywhere.
        Number(y.status === "live") - Number(x.status === "live") ||
        (chess
          ? boardOf(atlas, x) - boardOf(atlas, y)
          : x.scheduledAt.localeCompare(y.scheduledAt) || x.id.localeCompare(y.id)),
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
  let hidden = false;
  for (const m of matches) {
    if (m.veiled) hidden = true;
    const { game } = gameOf(m);
    const result = chessResult(game);
    if (result === "1–0") white++;
    else if (result === "0–1") black++;
    else if (result) draw++;
    else if (m.status === "live") live++;
  }
  const done = white + draw + black;
  const all = matches.length;
  if (!done || hidden) return live ? <span className="wv-count">{`${live} live`}</span> : null;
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
        <RoundBar matches={section.whole} />
      ) : live && matches.length > 1 ? (
        // One game under its event's name needs no count: its tile says it is live.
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

/** What the list of games is narrowed to: everything, what the viewer follows, or one game. */
type Filter = "all" | "following" | `game:${string}`;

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
  board,
}: {
  open: boolean;
  onClose: () => void;
  sections: Section[];
  shown: Set<string>;
  onChoose: (ids: string[], on: boolean) => void;
  /** Back to what is shown by itself; undefined while nothing was changed. */
  onAll?: () => void;
  board: Board;
}) {
  const total = sections.reduce((n, s) => n + s.matches.length, 0);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Choose matches"
      line={`${shown.size} of ${total} on screen`}
      className={total > 6 ? "wv-pick wv-pick-tall" : "wv-pick"}
    >
      <PickerBody
        sections={sections}
        shown={shown}
        onChoose={onChoose}
        onAll={onAll}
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
  onDone,
  board,
}: {
  sections: Section[];
  shown: Set<string>;
  onChoose: (ids: string[], on: boolean) => void;
  onAll?: () => void;
  onDone: () => void;
  board: Board;
}) {
  const { atlas } = board;
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const groups = useMemo(() => {
    // A game in My games is the viewer's too, as on the schedule.
    const own = new Set(
      atlas.world.follows.filter((f) => f.kind === "discipline").map((f) => f.id),
    );
    return sections.map((s) => ({
      s,
      rows: s.matches.map((match): PickRow => {
        const view = board.view(match);
        const names = view.sides.flatMap((x) => [x.name, x.label, x.full ?? ""]);
        return {
          match,
          view,
          followed: atlas.isFollowed(match) || own.has(atlas.tournamentOf(match).discipline),
          text: fold(
            [
              s.t.name,
              s.round,
              view.where,
              view.discipline.name,
              view.discipline.short,
              ...names,
            ].join(" "),
          ),
        };
      }),
    }));
  }, [sections, board, atlas]);
  const every = groups.flatMap((g) => g.rows);
  const games = [...new Map(every.map((r) => [r.view.discipline.id, r.view.discipline])).values()];
  const passes = (r: PickRow, k: Filter) =>
    k === "all" ? true : k === "following" ? r.followed : r.view.discipline.id === k.slice(5);
  const count = (k: Filter) => every.filter((r) => passes(r, k)).length;
  const words = fold(query).split(/\s+/).filter(Boolean);
  const found = groups
    .map((g) => ({
      ...g,
      rows: g.rows.filter((r) => passes(r, filter) && words.every((w) => r.text.includes(w))),
    }))
    .filter((g) => g.rows.length);
  const followed = every.filter((r) => r.followed);
  const filters: { k: Filter; label: ReactNode; title?: string }[] = [
    { k: "all", label: "All" },
    ...(followed.length ? [{ k: "following" as const, label: "Following" }] : []),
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
          const named = (
            <>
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
            </>
          );
          return (
            <section key={s.key} className="wv-pick-sec">
              <div className="wv-pick-h" data-one={ids.length === 1 ? "" : undefined}>
                {ids.length > 1 ? (
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={all ? true : on ? "mixed" : false}
                    aria-label={`All matches of ${t.name}${s.round ? `, ${s.round}` : ""}`}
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
                    {named}
                  </button>
                ) : (
                  named
                )}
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
        {onAll ? (
          <button type="button" className="bx-btn" data-k="quiet" onClick={onAll}>
            <RotateCcw size={15} aria-hidden />
            Reset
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
  // The series, as on the tile.
  const lead = leadOf(view);
  const scores = seats.map((i) =>
    hidden
      ? undefined
      : chess
        ? pointsOf(match, i)
        : lead.length === view.sides.length
          ? lead[i]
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
        ? "Ended"
        : "";
  const at = chess ? boardOf(board.atlas, match) : 999;
  const name = view.solo ? view.where : view.sides.map((x) => x.name).join(" vs ");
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

export function WatchPage({ e, m, a, x: hidden, f, only }: WatchSearch) {
  const base = useBoard(undefined, e ? { event: e } : undefined);
  const navigate = useNavigate();
  const [picking, setPicking] = useState(false);
  const hideDone = only === "live";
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
  // Coming back to the wall by its plain address finds it as it was left. Of games that are gone
  // by then nothing is asked: an exact list of which none is left is dropped.
  const settled = useRef(false);
  useEffect(() => {
    if (e || !candidates.length) return;
    if (!settled.current) {
      settled.current = true;
      const kept = chosen || only ? undefined : readWall();
      const left = kept?.m ? listOf(kept.m).filter((id) => first.match(id)) : [];
      if (kept && (!kept.m || left.length)) {
        void navigate({
          to: "/watch",
          search: (s: WatchSearch) => ({ ...s, ...kept, ...(kept.m && { m: left.join(",") }) }),
          replace: true,
        });
        return;
      }
    }
    try {
      sessionStorage.setItem(WALL, JSON.stringify({ m, a, x: hidden, only }));
    } catch {
      // Private windows keep nothing: the wall then starts over.
    }
  }, [e, m, a, hidden, only, chosen, candidates.length, first, navigate]);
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
  // The list holds what the wall may show: with the finished ones hidden, those are not in it.
  const pickable = useMemo(
    () => sectionsOf(atlas, hideDone ? all.filter((x) => x.status !== "finished") : all, all),
    [atlas, all, hideDone],
  );
  const visible = useMemo(() => new Set(shown.map((x) => x.id)), [shown]);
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
  const previous = usePrevious();
  const stepped = useRef(false);
  const gone = useRef<string>(undefined);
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
      const at = ordered.findIndex((x) => x.id === id);
      gone.current = (ordered[at + 1] ?? ordered[at - 1])?.id;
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
  const choice = useRef<HTMLButtonElement>(null);
  const reset = () => {
    set({ m: undefined, a: undefined, x: undefined });
    // The button pressed goes with the choice: a keyboard goes on from the one beside it.
    choice.current?.focus({ preventScroll: true });
  };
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

  // A tile that is pressed goes, and another view comes: the keyboard goes on from the way back
  // out of the focus, and after it from the tile it came from.
  const out = useRef<HTMLButtonElement>(null);
  const last = useRef<string>(undefined);
  // A game taken off the screen by the keyboard leaves it on the next one.
  useEffect(() => {
    const next = gone.current;
    gone.current = undefined;
    if (!next || (document.activeElement && document.activeElement !== document.body)) return;
    document
      .querySelector<HTMLElement>(`.wv-hit[data-match="${CSS.escape(next)}"]`)
      ?.focus({ preventScroll: true });
  }, [shownIds]);
  useEffect(() => {
    const lost = !document.activeElement || document.activeElement === document.body;
    if (f && lost) out.current?.focus({ preventScroll: true });
    if (!f && last.current && lost)
      document
        .querySelector<HTMLElement>(`.wv-hit[data-match="${CSS.escape(last.current)}"]`)
        ?.focus();
    last.current = f;
  }, [f]);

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
  const boards = ordered.filter((x) => isChess(atlas, x)).length;
  const chessMost = boards >= ordered.length / 2;
  // Events with a game or two share a row, so their headings take a row or two in all.
  const headed = sections.length > 1 || !(e && sections.length === 1);
  const heads = headed ? 46 * Math.min(sections.length, 2) : 0;
  const phone = width < 600;
  const grid = fit(
    ordered.length,
    width,
    height - heads,
    acrossOf(boards, ordered.length - boards),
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
  const title = t ? t.name : "Multi-view";
  const liveCount = shownAll.filter((x) => x.status === "live").length;
  const doneCount = shownAll.length - liveCount;

  if (!candidates.length && !shownFirst.length) {
    if (base.loading) return <Waiting inner at="watch" />;
    const soon = (e ? atlas.matchesOf(e) : atlas.upcoming())
      .filter((x) => x.status === "scheduled")
      .sort((x, y) => x.scheduledAt.localeCompare(y.scheduledAt));
    return (
      <>
        <Back />
        <div className="wv-empty">
          <LayoutGrid size={28} aria-hidden />
          <h1>
            {t ? `Nothing of ${t.short || t.name} is being played` : "Nothing is being played"}
          </h1>
          <p>Every game being played shows up here, side by side, as soon as it starts.</p>
          <div className="wv-ways">
            {e && atlas.live().length ? (
              <Link to="/watch" className="bx-btn" data-k="main">
                <LayoutGrid size={15} aria-hidden />
                Everything being played
              </Link>
            ) : null}
            {t ? (
              <Link
                to="/tournament/$tournamentId"
                params={{ tournamentId: t.id }}
                className="bx-btn"
                data-k="quiet"
              >
                {t.short || t.name}
                <ChevronRight size={15} aria-hidden />
              </Link>
            ) : null}
          </div>
        </div>
        {soon.length ? (
          <>
            <h2 className="bx-h2">Next</h2>
            <div className="bx-rows">
              {/* A round of many boards is one line, not the whole of what is next. */}
              {bundle(atlas, soon)
                .slice(0, 6)
                .map((item) => (
                  <ListedRow
                    key={item.kind === "match" ? item.match.id : item.key}
                    item={item}
                    board={board}
                  />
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
          onClick={() => set({ only: hideDone ? undefined : "live" })}
        >
          Hide finished
        </button>
      ) : null}
      {/* The card of a match in focus has its own way to the match's page; a board, or a
          broadcast that plays, has none. */}
      {focused && (isChess(atlas, focused) || playing.has(focused.id)) ? (
        <Link to="/match/$matchId" params={{ matchId: focused.id }} className="wv-chip">
          Open match
          <ChevronRight size={15} aria-hidden />
        </Link>
      ) : null}
      {focus ? (
        <button
          type="button"
          ref={out}
          className="wv-chip"
          onClick={() => act.current.focus(undefined)}
        >
          <LayoutGrid size={15} aria-hidden />
          Back to all matches
        </button>
      ) : null}
      {/* From the whole Multi-view the way back leads there already. */}
      {/* Beside a match in focus the way back to this event's others is enough. */}
      {e &&
      !focus &&
      !previous?.startsWith("/watch") &&
      atlas.live().some((x) => x.tournamentId !== e) ? (
        <Link to="/watch" className="wv-chip">
          <LayoutGrid size={15} aria-hidden />
          All live matches
        </Link>
      ) : null}
      <button type="button" className="wv-chip" ref={choice} onClick={() => setPicking(true)}>
        <ListChecks size={15} aria-hidden />
        Choose matches
      </button>
      {chosen ? (
        <button type="button" className="wv-chip" onClick={reset}>
          <X size={15} aria-hidden />
          Clear choice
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
        {list.length > 1 || !scoped ? <SectionHead section={s} scoped={!!e} compact /> : null}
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
      {/* The way to the event is the way back; its title is no second one. */}
      <Back parent={t ? { kind: "tournament", id: t.id } : undefined} />
      <header className="wv-head">
        <div>
          <h1>
            {t?.image ? <EventMark image={t.image} size={30} game={t.discipline} /> : null}
            {title}
          </h1>
          <p>
            {/* Of everything being played, each event's heading says how many it has. */}
            {!t && focused && isChess(atlas, focused) ? (
              <span>{atlas.tournamentOf(focused).name}</span>
            ) : null}
            {t && liveCount ? (
              <span className="wv-live">
                <Ping />
                {`${liveCount} live`}
              </span>
            ) : liveCount ? null : (
              <span>Nothing live</span>
            )}
            {t && doneCount && t.discipline !== "chess" ? <span>{doneCount} ended</span> : null}
            {all.length > shown.length ? <span>{all.length - shown.length} not shown</span> : null}
            {scoped && sections[0]?.round ? <span>{sections[0].round}</span> : null}
            {scoped && sections[0] && sections[0].t.discipline === "chess" ? (
              <RoundBar matches={sections[0].whole} />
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
              onClick={() => set({ only: undefined })}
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
                // In one column of several; alone in a phone's one column its heading may wrap.
                data-narrow={wallSpan(s) < 2 && grid.cols > 1 ? "" : undefined}
                style={{ gridColumn: `span ${wallSpan(s)}` }}
              >
                {sections.length > 1 || !scoped ? <SectionHead section={s} scoped={!!e} /> : null}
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
        shown={visible}
        onChoose={choose}
        onAll={chosen ? reset : undefined}
        board={board}
      />
    </div>
  );
}
