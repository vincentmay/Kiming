import { useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { ChevronRight, X } from "lucide-react";
import { useMemo } from "react";
import {
  commonsPicture,
  filterGames,
  type HistoryFilter,
  type HistoryGame,
  type HistoryResult,
  type HistorySource,
  type HistorySpeed,
  statsOf,
  type Tally,
} from "@bearing/domain/chess-history";
import { hintGame, roundWord, shownName, usePlayerHistory } from "~/data/history";
import { HistoryCredit, MARKED } from "~/parts/chess/archive";
import { Disc } from "~/parts/marks/disc";
import { useKeptValue } from "~/ui/kept";
import { Segmented } from "~/ui/segmented";
import { fideSide } from "~/view/fide-side";
import { dayLabel, eventName, longDay } from "~/view/history-days";
import { count } from "~/view/words";
import { Breakdown, type Line, Summary } from "./chess-breakdown";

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

type Key = keyof HistoryFilter;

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
