import "./pages-history.css";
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
  scoreOf,
  statsOf,
} from "@bearing/domain/chess-history";
import { Link } from "@tanstack/react-router";
import { ChevronDown, ChevronRight, Search as SearchIcon, X } from "lucide-react";
import { useMemo, useState } from "react";
import { hintGame, shownName, usePerson, usePlayerHistory } from "../lib/history";
import { fideSide } from "./lists";
import { Disc } from "./ui";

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
  return /^(unknown|\?+|-+)$/i.test(event.trim()) ? "" : event;
}

/** A month and year, or the year alone where the record has no month. */
const monthOf = (day: string) =>
  dayPrecision(day) === "year" ? day.slice(0, 4) : MONTH.format(at(day));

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
        <b>{t[1]}</b> won
      </span>
      <span>
        <b>{t[2]}</b> drawn
      </span>
      <span>
        <b>{t[3]}</b> lost
      </span>
    </span>
  );
}

/** One choice of a filter: its name, how many games it leaves, pressed or not. */
function Pick({
  on,
  label,
  count,
  onPress,
  title,
}: {
  on: boolean;
  label: string;
  count?: number;
  onPress: () => void;
  title?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      title={title}
      disabled={!on && count === 0}
      onClick={onPress}
    >
      <span>{label}</span>
      {count !== undefined ? <small>{count}</small> : null}
    </button>
  );
}

type Key = keyof HistoryFilter;

/** Of each choice, how many games the other filters leave with it. */
function countsBy<V>(
  games: HistoryGame[],
  filter: HistoryFilter,
  key: Key,
  of: (g: HistoryGame) => V,
): Map<V, number> {
  const rest = { ...filter, [key]: undefined };
  const out = new Map<V, number>();
  for (const g of filterGames(games, rest)) {
    const v = of(g);
    out.set(v, (out.get(v) ?? 0) + 1);
  }
  return out;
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
          Score over {games} {games === 1 ? "game" : "games"}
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
        <span>
          <b>{percent(stats.colours[0])}</b>
          <small>With White</small>
        </span>
        <span>
          <b>{percent(stats.colours[1])}</b>
          <small>With Black</small>
        </span>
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

/** Two players' games against each other, from the first one's side. */
function HeadToHead({
  me,
  them,
  games,
}: {
  me: { id: string; name: string; picture?: string };
  them: { id: string; name: string; title?: string; picture?: string };
  games: HistoryGame[];
}) {
  const s = statsOf({ id: me.id, name: me.name }, games);
  const t = s.all;
  const against: Tally = [t[0], t[3], t[2], t[1]];
  const mine = shownName(me.name);
  const theirs = shownName(them.name);
  return (
    <section className="bx-panel bx-hx-h2h" aria-label={`${mine.name} against ${theirs.name}`}>
      <div className="bx-hx-h2h-top">
        <span className="bx-hx-who">
          <Disc side={fideSide(me.id, mine.name, { image: me.picture })} size={40} />
          <b>{mine.family}</b>
        </span>
        <span className="bx-hx-score">
          <b>{scoreOf(t)}</b>
          <i>–</i>
          <b>{scoreOf(against)}</b>
        </span>
        <Link
          to="/player/$playerId"
          params={{ playerId: them.id }}
          className="bx-hx-who"
          data-k="them"
        >
          <b>{theirs.family}</b>
          <Disc side={fideSide(them.id, theirs.name, { image: them.picture })} size={40} />
        </Link>
      </div>
      <Bar t={t} />
      <div className="bx-hx-h2h-foot">
        <Wdl t={t} />
        <span>
          {s.years.length > 1
            ? `${s.years.at(-1)![0]}–${s.years[0]![0]}`
            : String(s.years[0]?.[0] ?? "")}
        </span>
      </div>
    </section>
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
      {/* Who they played, and with which pieces: a small white or black stone on the face. */}
      <span className="bx-hx-face" aria-hidden>
        <Disc
          side={fideSide(g.opponent?.id || `name-${opp?.name ?? g.id}`, opp?.name ?? "?", {
            image: g.opponent?.picture && commonsPicture(g.opponent.picture),
          })}
          size={34}
        />
        <span className="bx-hx-side" data-c={g.colour ? "b" : "w"} />
      </span>
      <span className="bx-hx-main">
        <b>
          {g.opponent?.title ? <em>{g.opponent.title}</em> : null}
          {opp?.name ?? "Unknown"}
          {g.theirs ? <small>{g.theirs}</small> : null}
        </b>
        <span>
          {marked ? <i className="bx-hx-tag">{marked.tag}</i> : null}
          {[eventName(g.event), g.round.name && `Round ${g.round.name.replace(/^0+(?=\d)/, "")}`]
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
 * A chess player's games on record, from the archive's files: what they add up to, filters that
 * show at once how many games each choice leaves, a head-to-head once an opponent is picked,
 * and the games themselves, newest first, each opening on the board.
 */
export function ChessHistory({ pid, name }: { pid: string; name?: string }) {
  const history = usePlayerHistory(pid);
  const person = usePerson(pid);
  const [filter, setFilter] = useState<HistoryFilter>({});
  const [shown, setShown] = useState(PAGE);
  const [openings, setOpenings] = useState(false);
  const [typed, setTyped] = useState("");
  const games = history.games;
  const set = (key: Key, value: HistoryFilter[Key]) => {
    setFilter((f) => ({ ...f, [key]: f[key] === value ? undefined : value }));
    setShown(PAGE);
  };
  const facets = useMemo(() => {
    if (!games) return undefined;
    return {
      year: countsBy(games, filter, "year", (g) => g.year),
      colour: countsBy(games, filter, "colour", (g) => g.colour),
      result: countsBy(games, filter, "result", (g) => g.result),
      speed: countsBy(games, filter, "speed", (g) => g.speed),
      family: countsBy(games, filter, "family", (g) => g.family),
      opponent: countsBy(games, filter, "opponent", (g) => g.opponent?.id ?? ""),
    };
  }, [games, filter]);
  const left = useMemo(() => (games ? filterGames(games, filter) : []), [games, filter]);
  const own = useMemo(
    () =>
      history.player && games
        ? statsOf(history.player, games, { openings: 40, opponents: 400 })
        : undefined,
    [history.player, games],
  );

  if (history.state === "none" || history.state === "failed") return null;
  const stats = history.stats ?? own;
  const who = history.player?.name ?? name ?? "";
  const filtered = Object.values(filter).some((v) => v !== undefined);
  const years = stats?.years.map((y) => y[0]) ?? [];
  const speeds = (stats?.speeds ?? []).map((s) => s[0]).filter((s) => s);
  const families = (own?.openings ?? stats?.openings ?? []).map((o) => o[0]);
  const opponents = own?.opponents ?? stats?.opponents ?? [];
  const q = typed.trim().toLowerCase();
  const people = (
    q ? opponents.filter((o) => o[1].toLowerCase().includes(q)) : opponents.slice(0, 12)
  ).slice(0, 12);
  const picked = filter.opponent ? opponents.find((o) => o[0] === filter.opponent) : undefined;
  const count = (map: Map<unknown, number> | undefined, key: unknown) =>
    map ? (map.get(key) ?? 0) : undefined;

  return (
    <section className="bx-hx" aria-label="Games on record">
      <h2 className="bx-h2">
        Games on record
        <small>
          {history.count
            ? `${history.count.toLocaleString("en-GB")} ${fromWhere(history.sources)}`
            : fromWhere(history.sources)}
        </small>
      </h2>
      {stats ? <Summary stats={stats} games={stats.all[0]} /> : <i className="bx-hx-wait" />}

      <div className="bx-hx-filters">
        {years.length > 1 ? (
          <div className="bx-picks bx-hx-picks" role="group" aria-label="Year">
            <Pick
              on={filter.year === undefined}
              label="All years"
              count={games ? filterGames(games, { ...filter, year: undefined }).length : undefined}
              onPress={() => set("year", undefined)}
            />
            {years.map((y) => (
              <Pick
                key={y}
                on={filter.year === y}
                label={yearName(y)}
                count={count(facets?.year, y)}
                onPress={() => set("year", y)}
              />
            ))}
          </div>
        ) : null}
        <div className="bx-picks bx-hx-picks" role="group" aria-label="Colour, result and speed">
          {(["White", "Black"] as const).map((c, i) => (
            <Pick
              key={c}
              on={filter.colour === i}
              label={c}
              count={count(facets?.colour, i)}
              onPress={() => set("colour", i as 0 | 1)}
            />
          ))}
          <i className="bx-hx-gap" aria-hidden />
          {RESULTS.map((r) => (
            <Pick
              key={r.k}
              on={filter.result === r.k}
              label={r.label}
              count={count(facets?.result, r.k)}
              onPress={() => set("result", r.k)}
            />
          ))}
          {speeds.length > 1 ? <i className="bx-hx-gap" aria-hidden /> : null}
          {speeds.length > 1
            ? speeds.map((s) => (
                <Pick
                  key={s}
                  on={filter.speed === s}
                  label={SPEEDS[s]}
                  count={count(facets?.speed, s)}
                  onPress={() => set("speed", s)}
                />
              ))
            : null}
        </div>
        {families.length ? (
          <div
            className="bx-picks bx-hx-picks"
            data-wrap={openings ? "" : undefined}
            role="group"
            aria-label="Opening"
          >
            {(openings ? families : families.slice(0, 8)).map((f) => (
              <Pick
                key={f}
                on={filter.family === f}
                label={f}
                count={count(facets?.family, f)}
                onPress={() => set("family", f)}
              />
            ))}
            {families.length > 8 ? (
              <button
                type="button"
                className="bx-hx-more"
                aria-expanded={openings}
                onClick={() => setOpenings(!openings)}
              >
                <span>{openings ? "Fewer" : `All ${families.length} openings`}</span>
                <ChevronDown size={15} aria-hidden data-open={openings ? "" : undefined} />
              </button>
            ) : null}
          </div>
        ) : null}
        {opponents.length ? (
          <div className="bx-hx-opps">
            <label className="bx-hx-find">
              <SearchIcon size={16} aria-hidden />
              <span className="bx-only">Find an opponent</span>
              <input
                type="search"
                placeholder="Opponent"
                value={typed}
                autoComplete="off"
                spellCheck={false}
                onChange={(e) => setTyped(e.target.value)}
              />
            </label>
            <div className="bx-picks bx-hx-picks" role="group" aria-label="Opponent">
              {picked && !people.some((p) => p[0] === picked[0]) ? (
                <Pick
                  on
                  label={shownName(picked[1]).family}
                  count={count(facets?.opponent, picked[0])}
                  onPress={() => set("opponent", picked[0])}
                />
              ) : null}
              {people.map((o) => (
                <Pick
                  key={o[0]}
                  on={filter.opponent === o[0]}
                  label={shownName(o[1]).family}
                  title={shownName(o[1]).name}
                  count={count(facets?.opponent, o[0])}
                  onPress={() => set("opponent", o[0])}
                />
              ))}
            </div>
          </div>
        ) : null}
      </div>

      {picked && games ? (
        <HeadToHead
          me={{ id: pid, name: who, picture: person.picture }}
          them={{
            id: picked[0],
            name: picked[1],
            picture: (() => {
              const p = games.find((g) => g.opponent?.id === picked[0])?.opponent?.picture;
              return p && commonsPicture(p);
            })(),
          }}
          games={filterGames(games, { opponent: picked[0] })}
        />
      ) : null}

      {games ? (
        <>
          <div className="bx-cap">
            <span>
              {filtered ? `${left.length} of ${games.length} games` : `${games.length} games`}
            </span>
            {filtered ? (
              <button
                type="button"
                className="bx-hx-clear"
                onClick={() => {
                  setFilter({});
                  setTyped("");
                  setShown(PAGE);
                }}
              >
                <X size={14} aria-hidden />
                Clear
              </button>
            ) : (
              <span>Newest first</span>
            )}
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
