import {
  type GameMark,
  type HistoryFilter,
  type HistoryGame,
  type HistoryResult,
  type HistorySource,
  type HistorySpeed,
  ATTRIBUTIONS,
  type PlayerStats,
  type Tally,
  commonsPicture,
  dayPrecision,
  filterGames,
  statsOf,
} from "@bearing/domain/chess-history";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { ChevronRight, Search as SearchIcon, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { hintGame, roundWord, shownName, usePlayerHistory } from "~/data/history";
import { fideSide } from "~/screens/schedule/schedule";
import { Sheet } from "~/ui/sheet";
import { useKeptValue } from "~/parts/rows/match-row";
import { Disc } from "~/parts/marks/disc";
import { Segmented } from "~/ui/segmented";

/** Games shown at first, and added by each press of "more". */
const PAGE = 40;

const SPEEDS: Record<HistorySpeed, string> = {
  s: "Classical",
  r: "Rapid",
  b: "Blitz",
  "": "Other",
};
const RESULTS: { k: HistoryResult; label: string }[] = [
  { k: "w", label: "Won" },
  { k: "d", label: "Drawn" },
  { k: "l", label: "Lost" },
];
const MARK: Record<HistoryResult, string> = { w: "1", d: "½", l: "0", u: "–" };

/** What a game that does not count is called, on its row and its page. */
export const MARKED: Record<GameMark, { tag: string; says: string }> = {
  e: {
    tag: "Exhibition",
    says: "Played as an exhibition: on record, but left out of the score and the peak rating.",
  },
  s: {
    tag: "Set position",
    says: "Not a game played here: the moves that lead to the position an exhibition was played from, as the broadcast showed them. Left out of the score.",
  },
};

const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const MON = new Intl.DateTimeFormat("en-GB", { month: "short", timeZone: "UTC" });
const MONTH = new Intl.DateTimeFormat("en-GB", {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const LONG = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const LONG_MONTH = new Intl.DateTimeFormat("en-GB", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
/** Noon of a day, of the first of a month where only the month is known, for formatting. */
const at = (day: string) =>
  new Date(`${day.length >= 10 ? day.slice(0, 10) : `${day.slice(0, 7)}-01`}T12:00:00Z`);

/**
 * A game's day as precise as the record is, never more: "11 Jul" (and the year beside it),
 * "Jul", or nothing but the year. Old games often have only a year.
 */
export function dayLabel(day: string): { day: string; year: string } {
  const p = dayPrecision(day);
  if (p === "none") return { day: "–", year: "Undated" };
  const year = day.slice(0, 4);
  if (p === "year") return { day: year, year: "" };
  return { day: p === "day" ? DAY.format(at(day)) : MON.format(at(day)), year };
}

/** A day in full, as precise as the record is: "Tue, 11 July 1972", "July 1972", "1858". */
export function longDay(day: string): string {
  const p = dayPrecision(day);
  if (p === "none") return "Undated";
  if (p === "year") return day.slice(0, 4);
  return p === "day" ? LONG.format(at(day)) : LONG_MONTH.format(at(day));
}

/** An event's name, or nothing where the record says it does not know ("Unknown", "?"). */
export function eventName(event: string): string {
  return /^(unknown|\?+|-+)$/i.test(event.trim()) ? "" : event.replace(/\s*\|\s*/g, ", ");
}

/** A month and year, or the year alone where the record has no month. */
const monthOf = (day: string) =>
  dayPrecision(day) === "year" ? day.slice(0, 4) : MONTH.format(at(day));

/** A count as it is written everywhere on the page: "5,088". */
const count = (n: number) => n.toLocaleString("en-GB");

/** The share of points: wins and half the draws, of the games with a result. */
function percent(t: Tally): string {
  const decided = t[1] + t[2] + t[3];
  return decided ? `${Math.round(((t[1] + t[2] / 2) / decided) * 100)}%` : "–";
}

/** Wins, draws and losses as one bar, each part as wide as its share. */
function Bar({ t }: { t: Tally }) {
  const all = Math.max(1, t[1] + t[2] + t[3]);
  return (
    <span className="bx-hx-bar" aria-hidden>
      <i data-k="w" style={{ width: `${(t[1] / all) * 100}%` }} />
      <i data-k="d" style={{ width: `${(t[2] / all) * 100}%` }} />
      <i data-k="l" style={{ width: `${(t[3] / all) * 100}%` }} />
    </span>
  );
}

/** The four numbers of a tally, as a line: "312 won · 400 drawn · 111 lost". */
function Wdl({ t }: { t: Tally }) {
  return (
    <span className="bx-hx-wdl">
      <span>
        <b>{count(t[1])}</b> won
      </span>
      <span>
        <b>{count(t[2])}</b> drawn
      </span>
      <span>
        <b>{count(t[3])}</b> lost
      </span>
    </span>
  );
}

type Key = keyof HistoryFilter;

/** One line of a breakdown: what it is, and how the games of it went. */
interface Line<K> {
  k: K;
  label: string;
  title?: string;
  t: Tally;
}

/** Lines a breakdown shows on the page; the rest are in its sheet. */
const SHORT = 6;
/** From this many lines on, the sheet has a search over them. */
const SEARCHED = 15;
/** Lines a sheet draws before a search: a long career has met thousands. */
const LISTED = 200;

/**
 * The games split one way (by opening, opponent or year): each line with its score and how
 * many games, in the order `order` names. Pressing a line narrows everything else to it; pressing it
 * again lets go. The page shows the first few, so that the three stand level whatever their
 * length; the whole list, with a search where it is long, opens in a sheet.
 */
function Breakdown<K>({
  title,
  many,
  order,
  lines,
  on,
  onPick,
  bare,
}: {
  title: string;
  /** What the lines are, for the sheet: "openings". */
  many: string;
  /** How the lines come: "most played first". */
  order: string;
  lines: Line<K>[];
  on: K | undefined;
  onPick: (k: K) => void;
  /** Of games picked by how they ended there is no score to tell: only how many. */
  bare?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const field = useRef<HTMLInputElement>(null);
  // The sheet opens to search: the field takes the keys once the sheet has taken the focus.
  useEffect(() => {
    if (!open) return;
    const t = requestAnimationFrame(() => field.current?.focus());
    return () => cancelAnimationFrame(t);
  }, [open]);
  const picked = on === undefined ? undefined : lines.find((l) => l.k === on);
  const short = lines.slice(0, SHORT);
  // The line picked stays in sight, at the top, when it is not among the first.
  const shown = picked && !short.includes(picked) ? [picked, ...short.slice(0, SHORT - 1)] : short;
  const q = typed.trim().toLowerCase();
  const found = q ? lines.filter((l) => l.label.toLowerCase().includes(q)) : lines;
  const listed = q ? found : found.slice(0, LISTED);
  const searched = lines.length >= SEARCHED;
  const close = () => {
    setOpen(false);
    setTyped("");
  };
  const rows = (of: Line<K>[]) =>
    of.map((l) => (
      <button
        key={String(l.k)}
        type="button"
        aria-pressed={l.k === on}
        title={l.title}
        onClick={() => {
          onPick(l.k);
          close();
        }}
      >
        <span>{l.label}</span>
        {bare ? null : (
          <>
            <Bar t={l.t} />
            <b>{percent(l.t)}</b>
          </>
        )}
        <small>{count(l.t[0])}</small>
      </button>
    ));
  const head = (
    <div className="bx-hx-bd-head" data-bare={bare ? "" : undefined}>
      <h3>{title}</h3>
      {bare ? null : <span aria-hidden>Score</span>}
      <span aria-hidden>Games</span>
    </div>
  );
  return (
    <section className="bx-panel bx-hx-bd" aria-label={title}>
      {head}
      <div className="bx-hx-bd-rows" data-bare={bare ? "" : undefined}>
        {rows(shown)}
        {!shown.length ? <p className="bx-hx-bd-none">None</p> : null}
      </div>
      {lines.length > SHORT ? (
        <button
          type="button"
          className="bx-hx-more"
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => setOpen(true)}
        >
          {searched ? <SearchIcon size={14} aria-hidden /> : null}
          <span>{searched ? `Search all ${lines.length}` : `All ${lines.length}`}</span>
          {searched ? null : <ChevronRight size={15} aria-hidden />}
        </button>
      ) : null}
      <Sheet
        open={open}
        onClose={close}
        title={title}
        line={`${lines.length} ${many}, ${order}`}
        className={searched ? "bx-hx-sheet bx-hx-long" : "bx-hx-sheet"}
      >
        {searched ? (
          <label className="bx-hx-find">
            <SearchIcon size={15} aria-hidden />
            <span className="bx-only">Find</span>
            <input
              type="search"
              placeholder={`Find ${many.replace(/s$/, "")}`}
              value={typed}
              autoComplete="off"
              spellCheck={false}
              ref={field}
              onChange={(e) => setTyped(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter" || !q || !found[0]) return;
                e.preventDefault();
                onPick(found[0].k);
                close();
              }}
            />
          </label>
        ) : null}
        {head}
        <div className="bx-hx-bd-rows" data-bare={bare ? "" : undefined}>
          {open ? rows(listed) : null}
          {!found.length ? <p className="bx-hx-bd-none">No {many} by that name</p> : null}
          {listed.length < found.length ? (
            <p className="bx-hx-bd-none">
              The {LISTED} {order.replace(/ first$/, "")}: search for the other{" "}
              {found.length - LISTED}
            </p>
          ) : null}
        </div>
      </Sheet>
    </section>
  );
}

/** What the page shows of a player's numbers: the stats file first, then the games' own. */
function Summary({ stats, games }: { stats: PlayerStats; games: number }) {
  const t = stats.all;
  const marked = stats.marked ?? 0;
  if (!games && marked)
    return (
      <div className="bx-panel bx-hx-none">
        <b>Only exhibitions on record</b>
        <span>
          {marked === 1 ? "One game" : `${marked} games`} played for show or from a set position:
          listed below, and left out of the score.
        </span>
      </div>
    );
  const span =
    stats.first.slice(0, 4) === stats.last.slice(0, 4)
      ? stats.first.slice(0, 4)
      : `${stats.first.slice(0, 4)}–${stats.last.slice(0, 4)}`;
  return (
    <div className="bx-panel bx-hx-sum">
      <div className="bx-hx-big">
        <b>{percent(t)}</b>
        <span>
          Score over {count(games)} {games === 1 ? "game" : "games"}
        </span>
      </div>
      <div className="bx-hx-split">
        <Bar t={t} />
        <Wdl t={t} />
      </div>
      <div className="bx-hx-figs">
        {stats.peak ? (
          <span>
            <b>{stats.peak[0]}</b>
            <small>Peak classical, {monthOf(stats.peak[1])}</small>
          </span>
        ) : null}
        {/* A colour with no games (the list narrowed to the other) says nothing. */}
        {(["White", "Black"] as const).map((c, i) =>
          stats.colours[i]![0] ? (
            <span key={c}>
              <b>{percent(stats.colours[i]!)}</b>
              <small>With {c}</small>
            </span>
          ) : null,
        )}
        <span>
          <b>{span}</b>
          <small>On record</small>
        </span>
      </div>
      {marked ? (
        <p className="bx-hx-marked">
          {marked} {marked === 1 ? "exhibition game" : "exhibition games"} not counted
        </p>
      ) : null}
    </div>
  );
}

/** One game of the list: when, against whom with which colour, how it went, where. */
function GameRow({ g }: { g: HistoryGame }) {
  const opp = g.opponent ? shownName(g.opponent.name) : undefined;
  const marked = g.mark ? MARKED[g.mark] : undefined;
  const when = dayLabel(g.day);
  return (
    <Link
      to="/game/$gameId"
      params={{ gameId: g.id }}
      className="bx-hx-row"
      onClick={() => hintGame(g)}
      aria-label={`${opp?.name ?? "Unknown"}, ${g.colour ? "Black" : "White"}, ${
        RESULTS.find((r) => r.k === g.result)?.label ?? "no result"
      }${marked ? `, ${marked.tag.toLowerCase()}` : ""}, ${longDay(g.day)}`}
    >
      <span className="bx-hx-day">
        <b>{when.day}</b>
        {when.year ? <small>{when.year}</small> : null}
      </span>
      <span className="bx-hx-face" aria-hidden>
        <Disc
          side={fideSide(g.opponent?.id || `name-${opp?.name ?? g.id}`, opp?.name ?? "?", {
            image: g.opponent?.picture && commonsPicture(g.opponent.picture),
          })}
          size={34}
        />
      </span>
      <span className="bx-hx-main">
        <b>
          {g.opponent?.title ? <em>{g.opponent.title}</em> : null}
          {opp?.name ?? "Unknown"}
          {g.theirs ? <small>{g.theirs}</small> : null}
        </b>
        <span>
          {marked ? <i className="bx-hx-tag">{marked.tag}</i> : null}
          {[
            // Which pieces the player had whose page it is, under the other's name.
            g.colour ? "with Black" : "with White",
            eventName(g.event),
            roundWord(g.round.name),
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
        {g.opening || g.eco ? (
          <span className="bx-hx-op">
            {g.eco ? <i>{g.eco}</i> : null}
            {g.opening}
          </span>
        ) : null}
      </span>
      <span className="bx-hx-res" data-k={g.result} data-marked={g.mark ? "" : undefined}>
        {MARK[g.result]}
      </span>
      <ChevronRight size={16} aria-hidden className="bx-hx-go" />
    </Link>
  );
}

function Skeleton() {
  return (
    <div className="bx-panel bx-hx-list" aria-hidden>
      {[62, 48, 70, 54, 40].map((w) => (
        <div key={w} className="bx-hx-row" data-k="wait">
          <span className="bx-hx-day">
            <i />
          </span>
          <span className="bx-hx-face">
            <i />
          </span>
          <span className="bx-hx-main">
            <i style={{ width: `${w}%` }} />
            <i style={{ width: `${w - 20}%` }} />
          </span>
        </div>
      ))}
    </div>
  );
}

/** Where the games come from and under which licence: said wherever they are shown. */
export function HistoryCredit({
  game,
  sources = ["lichess-broadcast"],
}: {
  game?: string;
  sources?: HistorySource[];
}) {
  // Each source under its own licence, the broadcasts' first (they are the newer games).
  return (
    <>
      {sources.map((source) => {
        const a = ATTRIBUTIONS[source];
        return (
          <p key={source} className="bx-pp-src bx-hx-src">
            <span>
              {sources.length > 1 && source === "lumbra" ? "Older games from " : "Games from "}
              <a
                href={(source === "lichess-broadcast" && game) || a.url}
                target="_blank"
                rel="noreferrer"
              >
                {a.by}
              </a>
              {a.creator ? ` by ${a.creator}` : null}
            </span>
            <a href={a.licenseUrl} target="_blank" rel="noreferrer license">
              {a.license}
            </a>
            <span>{a.changes}</span>
          </p>
        );
      })}
    </>
  );
}

/** Where the games on a page come from, in a few words. */
function fromWhere(sources: HistorySource[]): string {
  if (sources.length > 1) return "from Lumbra's Gigabase and broadcasts";
  return sources[0] === "lumbra" ? "from Lumbra's Gigabase" : "from broadcasts";
}

/** A year of the list, or the games no year is known of. */
const yearName = (y: number) => (y ? String(y) : "Undated");

/**
 * A chess player's games on record, from the archive's files: what they add up to, split by
 * opening, opponent and year with the score of each, any of which narrows the rest when
 * pressed; a head-to-head once an opponent is picked, and the games themselves, newest first,
 * each opening on the board.
 */
/** The words the choices are kept under in the address. */
const COLOURS = ["white", "black"] as const;
const PACE: Record<string, HistorySpeed> = { classical: "s", rapid: "r", blitz: "b" };
const ENDED: Record<string, HistoryResult> = { won: "w", drawn: "d", lost: "l" };
const wordOf = (words: Record<string, string>, value: string | undefined) =>
  Object.keys(words).find((k) => words[k] === value);

/** What the list is narrowed to, kept in the address: a reload, Back and a link show the same. */
function useFilter(): [HistoryFilter, (next: HistoryFilter) => void] {
  const navigate = useNavigate();
  const search = useLocation({ select: (l) => l.search }) as Record<string, unknown>;
  const text = (key: string) => (typeof search[key] === "string" ? search[key] : undefined);
  const [colour, speed, result] = [text("colour"), text("speed"), text("result")];
  const [family, opponent, year] = [text("opening"), text("opponent"), Number(search.year)];
  const filter = useMemo((): HistoryFilter => {
    const at = COLOURS.indexOf(colour as "white");
    return {
      ...(at >= 0 && { colour: at as 0 | 1 }),
      ...(speed && PACE[speed] && { speed: PACE[speed] }),
      ...(result && ENDED[result] && { result: ENDED[result] }),
      ...(family && { family }),
      ...(opponent && { opponent }),
      ...(Number.isInteger(year) && { year }),
    };
  }, [colour, speed, result, family, opponent, year]);
  return [
    filter,
    (next) =>
      void navigate({
        to: ".",
        search: ((was: Record<string, unknown>) => ({
          ...was,
          colour: next.colour === undefined ? undefined : COLOURS[next.colour],
          speed: wordOf(PACE, next.speed),
          result: wordOf(ENDED, next.result),
          opening: next.family,
          opponent: next.opponent,
          year: next.year,
        })) as never,
        replace: true,
        resetScroll: false,
      }),
  ];
}

export function ChessHistory({ pid, name }: { pid: string; name?: string }) {
  const history = usePlayerHistory(pid);
  const [filter, setFilter] = useFilter();
  const [shown, setShown] = useKeptValue(`history:${pid}`, () => PAGE);
  const client = useQueryClient();
  const games = history.games;
  const who = history.player?.name ?? name ?? "";
  // Kept by its id and name: the files' player is a new object at every read, and each new one
  // would count the whole record over again.
  const meId = history.player?.id ?? pid;
  const me = useMemo(() => ({ id: meId, name: who }), [meId, who]);
  /** Presses a choice, or lets it go when it is the one already pressed. */
  const set = (key: Key, value: HistoryFilter[Key]) => {
    setFilter({ ...filter, [key]: filter[key] === value ? undefined : value });
    setShown(PAGE);
  };
  /** Sets a choice of a control that always has one (All, White, Black). */
  const put = (key: Key, value: HistoryFilter[Key]) => {
    setFilter({ ...filter, [key]: value });
    setShown(PAGE);
  };
  const left = useMemo(() => (games ? filterGames(games, filter) : []), [games, filter]);
  // Each split counts the games every other choice leaves: picking an opening leaves the years
  // of that opening, and the openings still all there to switch between.
  const split = useMemo(() => {
    if (!games) return undefined;
    const rest = (key: Key) => statsOf(me, filterGames(games, { ...filter, [key]: undefined }));
    return {
      now: statsOf(me, left),
      speeds: rest("speed").speeds,
      years: rest("year").years,
      openings: rest("family").openings,
      opponents: rest("opponent").opponents,
    };
  }, [games, filter, left, me]);
  // The whole record, where no stats file tells it: its peak is the player's, whatever is picked.
  const whole = useMemo(
    () => (games && !history.stats ? statsOf(me, games) : undefined),
    [games, history.stats, me],
  );

  if (history.state === "none") return null;
  if (history.state === "failed")
    return (
      <section className="bx-hx" aria-label="Games on record">
        <h2 className="bx-h2">Games on record</h2>
        <p className="bx-hx-failed">
          The archive of games did not answer.
          <button
            type="button"
            className="bx-btn"
            onClick={() => void client.resetQueries({ queryKey: ["history"] })}
          >
            Try again
          </button>
        </p>
      </section>
    );
  const filtered = Object.values(filter).some((v) => v !== undefined);
  // Until the games are in, the stats file tells the whole record.
  const all = history.stats ?? whole;
  const narrowed = filtered ? split?.now : undefined;
  // What is picked is counted on its own; the peak stays the career's.
  const stats = narrowed ? { ...narrowed, peak: all?.peak } : all;
  const years = split?.years ?? stats?.years ?? [];
  const openings = split?.openings ?? stats?.openings ?? [];
  const opponents = split?.opponents ?? stats?.opponents ?? [];
  // Every speed there is with the other choices, so that picking one leaves the others to pick.
  const had = (history.stats?.speeds ?? split?.speeds ?? []).map((s) => s[0]);
  const speeds = (["s", "r", "b"] as const).filter((s) => had.includes(s));
  // The opponent picked, from the games themselves: the stats file keeps only the most met.
  const picked = filter.opponent
    ? games?.find((g) => g.opponent?.id === filter.opponent)?.opponent
    : undefined;
  const tallyOf = (r: (string | number)[]): Tally => r.slice(-4) as Tally;
  /**
   * A line picked stays in its table, at nought, when another choice leaves none of its games:
   * it can still be let go where it was picked.
   */
  const keep = <K,>(lines: Line<K>[], on: K | undefined, label: string): Line<K>[] =>
    on === undefined || lines.some((l) => l.k === on)
      ? lines
      : [{ k: on, label, t: [0, 0, 0, 0] }, ...lines];
  const reset = () => {
    setFilter({});
    setShown(PAGE);
  };

  return (
    <section className="bx-hx" aria-label="Games on record">
      <h2 className="bx-h2">
        Games on record
        <small>
          {history.count
            ? `${count(history.count)} ${fromWhere(history.sources)}`
            : fromWhere(history.sources)}
          {history.through ? `, up to ${longDay(history.through)}` : ""}
        </small>
      </h2>

      <div className="bx-hx-ctl">
        <Segmented
          label="Colour"
          value={filter.colour === undefined ? "all" : String(filter.colour)}
          options={[
            { value: "all", label: "Any colour" },
            { value: "0", label: "White" },
            { value: "1", label: "Black" },
          ]}
          onChange={(v) => put("colour", v === "all" ? undefined : (Number(v) as 0 | 1))}
        />
        {speeds.length > 1 ? (
          <Segmented
            label="Time control"
            value={filter.speed ?? "all"}
            options={[
              { value: "all", label: "Any speed" },
              ...speeds.map((s) => ({ value: s, label: SPEEDS[s] })),
            ]}
            onChange={(v) => put("speed", v === "all" ? undefined : (v as HistorySpeed))}
          />
        ) : null}
        <Segmented
          label="Result"
          value={filter.result ?? "all"}
          options={[
            { value: "all", label: "Any result" },
            ...RESULTS.map((r) => ({ value: r.k, label: r.label })),
          ]}
          onChange={(v) => put("result", v === "all" ? undefined : (v as HistoryResult))}
        />
        {filtered ? (
          <button type="button" className="bx-hx-clear" onClick={reset}>
            <X size={14} aria-hidden />
            Clear all
          </button>
        ) : null}
      </div>

      {/* Nothing left to sum up says itself, under the list's own words. */}
      {/* Of games picked by how they ended there is no score to tell. */}
      {filter.result ? null : stats && !(filtered && !stats.all[0]) ? (
        <Summary stats={stats} games={stats.all[0]} />
      ) : stats ? null : (
        <i className="bx-hx-wait" />
      )}

      {stats ? (
        <div className="bx-hx-bds">
          <Breakdown
            title="Openings"
            many="openings"
            order="most played first"
            lines={keep(
              openings.map((o) => ({ k: o[0], label: o[0], t: tallyOf(o) })),
              filter.family,
              filter.family ?? "",
            )}
            on={filter.family}
            onPick={(k) => set("family", k)}
            bare={!!filter.result}
          />
          <Breakdown
            title="Opponents"
            many="opponents"
            order="most met first"
            lines={keep(
              opponents.map((o) => {
                const n = shownName(o[1]);
                return { k: o[0], label: n.name, title: n.name, t: tallyOf(o) };
              }),
              filter.opponent,
              picked ? shownName(picked.name).name : "",
            )}
            on={filter.opponent}
            onPick={(k) => set("opponent", k)}
            bare={!!filter.result}
          />
          <Breakdown
            title="Years"
            many="years"
            order="newest first"
            lines={keep(
              years.map((y) => ({ k: y[0], label: yearName(y[0]), t: tallyOf(y) })),
              filter.year,
              filter.year === undefined ? "" : yearName(filter.year),
            )}
            on={filter.year}
            onPick={(k) => set("year", k)}
            bare={!!filter.result}
          />
        </div>
      ) : null}

      {games ? (
        <>
          <div className="bx-cap">
            <span>
              {filtered
                ? `${count(left.length)} of ${count(games.length)} games`
                : `${count(games.length)} games`}
            </span>
            <span>Newest first</span>
          </div>
          {left.length ? (
            <div className="bx-panel bx-hx-list">
              {left.slice(0, shown).map((g) => (
                <GameRow key={g.id} g={g} />
              ))}
            </div>
          ) : (
            <p className="bx-quiet">No game on record is all of these.</p>
          )}
          {left.length > shown ? (
            <button
              type="button"
              className="bx-btn bx-hx-next"
              onClick={() => setShown(shown + PAGE * 2)}
            >
              {Math.min(PAGE * 2, left.length - shown)} more
              <small>of {left.length - shown}</small>
            </button>
          ) : null}
        </>
      ) : (
        <Skeleton />
      )}
      <HistoryCredit sources={history.sources} />
    </section>
  );
}
