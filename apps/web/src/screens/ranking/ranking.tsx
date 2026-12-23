import type { Atlas, Ranking } from "@bearing/domain";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { ACTIVE_DAYS } from "@bearing/domain/predict";
import { ChevronDown, EyeOff, History as HistoryIcon, Star } from "lucide-react";
import {
  type CSSProperties,
  Fragment,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { Board } from "~/view/board";
import { useBoard } from "~/view/board";
import { groupName, isRated, useLeagueNames, useRatings, useTopLeagues } from "~/data/ratings";
import { Mark, nameOfPlace } from "~/parts/ratings/places";
import { Spark } from "~/parts/ratings/spark";
import { AboutRatings } from "~/parts/ratings/about";
import { LeaguePicks, regionOf } from "./leagues";
import { useRatingsManifest } from "~/data/rating-history";
import { Back } from "~/parts/back";
import { Go } from "~/parts/go";
import { gamesOf } from "~/view/live";
import { usePickInSight } from "~/ui/tabs";
import { CardSky } from "~/ui/sky/sky";
import { MyGamesButton, useGame } from "~/parts/game-picks";
import {
  KIMING_RATING,
  type Place,
  type System,
  type SystemId,
  placedOnly,
  rankedGames,
  useSystems,
} from "~/view/ranking-systems";
import { GameIcon } from "~/parts/marks/game";
import { fact, Meta } from "~/ui/facts";
import { Problem } from "~/ui/problem";
import { Segmented } from "~/ui/segmented";
import { TopCard } from "~/ui/sky/top-card";
import { Waiting } from "~/ui/waiting";

export { KIMING_RATING };

/** A ranking's name with its day written the way every day in Bearing is. */
export function rankingTitle(ranking: Ranking, board: Board): string {
  return ranking.title.replace(/\d{4}-\d{2}-\d{2}$/, (day) => dayOf(day, board));
}

/** A day the way every day in Kiming is written, with its year. */
export function dayOf(day: string, board: Board): string {
  return `${board.times.date(`${day}T12:00:00Z`)} ${day.slice(0, 4)}`;
}

/** The month of a day, for a list that comes out once a month: "December 2026". */
function monthOf(day: string): string {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** A place's figure: a rating is a figure, points are counted. */
function amount(value: number, system: System): string {
  return system.unit === "rating" ? String(value) : value.toLocaleString("en");
}

/** Places gained or lost since the last update: up in the accent, down quietly. */
export function Move({ change }: { change?: number }) {
  if (!change) return <span className="bx-mv" />;
  return (
    <span
      className="bx-mv"
      data-up={change > 0 ? "" : undefined}
      aria-label={change > 0 ? `up ${change}` : `down ${-change}`}
    >
      {change > 0 ? `▲ ${change}` : `▼ ${-change}`}
    </span>
  );
}

const DAY = 24 * 60 * 60 * 1000;
/** Weeks back a Kiming rating's change is counted over, where its weeks are kept. */
const CHANGE_WEEKS = 4;

/** A rating's change over the last weeks, from its line; undefined where no line is kept. */
function changeOf(place: Place, now: number): number | "new" | undefined {
  const trend = place.trend;
  if (!trend?.length) return undefined;
  // Rated for less time than that: a change from its first rating would be of another length.
  if (trend.length <= CHANGE_WEEKS) return "new";
  // Without a match in that time only the others moved: that is no change of theirs.
  if (place.lastPlayed && now - place.lastPlayed > CHANGE_WEEKS * 7 * DAY) return 0;
  return place.value - trend.at(-1 - CHANGE_WEEKS)!;
}

/** Points gained or lost, signed: up in the accent, down quietly, level as a dash. */
function Change({ by }: { by: number | "new" | undefined }) {
  // Not read yet, or no line kept: a dash would say that nothing changed.
  if (by === undefined) return <span className="bx-rr-q" />;
  if (by === "new")
    return (
      <span className="bx-rr-c" title={`Rated for less than ${CHANGE_WEEKS} weeks`}>
        New
      </span>
    );
  return (
    <span className="bx-rr-c" data-up={by > 0 ? "" : undefined}>
      {by > 0 ? `+${by}` : by < 0 ? `−${-by}` : "–"}
    </span>
  );
}

/**
 * A figure of someone with a result kept from the viewer: it moved with that result, and would
 * tell it. A quiet sign, not the blur a press reveals: there is no one result to show here.
 */
function Withheld() {
  return (
    <span
      className="bx-rr-hid"
      role="img"
      aria-label="Hidden with your scores"
      title="Hidden with your scores"
    >
      <EyeOff size={15} aria-hidden />
    </span>
  );
}

/** The game's other ranking: whose it is, and the place it gives a team of this table. */
interface Beside {
  name: string;
  /** How many places are known, where the list goes on after them. */
  known?: number;
  of: (place: Place) => number | undefined;
}

/** One column of a table after the names: its heading and what a place shows in it. */
interface Column {
  key: string;
  head: ReactNode;
  /** `wide`: left out on a phone, where the names need the room. */
  wide?: boolean;
  width: number;
  /** Narrower on a phone, where a rating goes without how far it may be off. */
  phone?: number;
  cell: (place: Place) => ReactNode;
}

/**
 * The columns a system's table has, each under its own heading, the figure it is sorted by
 * last but for what is measured from it. Kiming's rating: its change over four weeks and its
 * half year as a line, where the weeks are kept. Somebody else's ranking: places moved, where
 * it says. Kiming's live chess rating: FIDE's list, the live rating, and what the rounds since
 * the list added.
 */
function columnsOf(
  system: System,
  shown: Place[],
  full: boolean,
  about: ReactNode,
  now: number,
  beside: Beside | undefined,
): Column[] {
  const live = shown.some((p) => p.fide !== undefined);
  const rating = system.unit === "rating";
  // Kiming's own table in full has its two columns from the start: the half years come a moment
  // after the ratings, and the rows would move aside for them.
  const own = full && system.id === "kiming" && shown.some((p) => !p.kept);
  const weeks = Math.max(...shown.map((p) => p.trend?.length ?? 0));
  // All six-month lines of a table share one scale: the steepest climb fills the height.
  const steepest = Math.max(
    40,
    ...shown.map((p) => (p.trend?.length ? Math.max(...p.trend) - Math.min(...p.trend) : 0)),
  );
  const out: Column[] = [];
  if (system.moves)
    out.push({
      key: "moved",
      head: (
        <>
          Moved
          <small>last update</small>
        </>
      ),
      width: 66,
      phone: 58,
      cell: (p) => (p.change ? <Move change={p.change} /> : <span className="bx-rr-q">–</span>),
    });
  if (beside)
    out.push({
      key: "beside",
      head: (
        <>
          {beside.name}
          <small>place</small>
        </>
      ),
      wide: true,
      width: 96,
      cell: (p) => {
        const there = beside.of(p);
        const beyond = beside.known ? `${beside.known}+` : "–";
        return <span className="bx-rr-q">{there ? `#${there}` : beyond}</span>;
      },
    });
  if (shown.some((p) => p.overall !== undefined))
    out.push({
      key: "overall",
      head: (
        <>
          Place
          <small>all leagues</small>
        </>
      ),
      wide: true,
      width: 66,
      cell: (p) => <span className="bx-rr-q">{p.overall ? `#${p.overall}` : ""}</span>,
    });
  if (shown.some((p) => p.parts))
    for (const [key, head] of [
      ["standard", "Classical"],
      ["rapid", "Rapid"],
      ["blitz", "Blitz"],
    ] as const)
      out.push({
        key,
        head,
        wide: true,
        width: 74,
        cell: (p) =>
          p.kept ? <Withheld /> : <span className="bx-rr-q">{p.parts?.[key] ?? "–"}</span>,
      });
  if (live)
    out.push({
      key: "fide",
      head: "FIDE",
      wide: true,
      width: 50,
      cell: (p) => <span className="bx-rr-q">{p.fide ?? ""}</span>,
    });
  if (own || (!live && shown.some((p) => !p.kept && changeOf(p, now) !== undefined))) {
    if (own)
      out.push({
        key: "trend",
        head: "6 months",
        wide: true,
        width: 200,
        cell: (p) =>
          p.kept ? (
            <Withheld />
          ) : (
            <Spark values={p.trend} of={weeks} range={steepest} width={160} height={26} />
          ),
      });
    out.push({
      key: "change",
      head: (
        <>
          Change
          <small>{CHANGE_WEEKS} weeks</small>
        </>
      ),
      width: 96,
      phone: 44,
      cell: (p) => (p.kept ? <Withheld /> : <Change by={changeOf(p, now)} />),
    });
  }
  out.push({
    key: "value",
    head: (
      <>
        {live
          ? "Live"
          : rating
            ? system.keeper === "FIDE"
              ? "FIDE"
              : system.speed === "overall"
                ? "Overall"
                : "Rating"
            : "Points"}
        {about}
      </>
    ),
    width: full && shown.some((p) => p.deviation) ? 116 : 90,
    // The heading and its (i) side by side.
    phone: about ? 64 : 50,
    cell: (p) =>
      p.kept ? (
        <Withheld />
      ) : (
        <span className="bx-rr-v">
          {amount(p.value, system)}
          {full && p.deviation && !p.unsure && !(p.idle && p.lastPlayed) ? (
            <small aria-label={`give or take ${p.deviation}`}>±{p.deviation}</small>
          ) : null}
        </span>
      ),
  });
  if (live && shown.some((p) => !p.kept))
    out.push({
      key: "since",
      head: (
        <>
          Change
          <small>vs FIDE</small>
        </>
      ),
      width: 64,
      phone: 54,
      cell: (p) => (p.kept ? <Withheld /> : <Change by={p.delta} />),
    });
  return out;
}

/**
 * The places of a system as a table, as many as asked for: the number, who, and the system's
 * columns under their headings (`columnsOf`). Teams Kiming lists without a number, as they have
 * not played for a while, stand under the numbered ones, under a line that says why; a short
 * table leaves them out. `full` adds a chess title or a league under a name, how far a rating
 * may be off beside it, and its half year as a line.
 */
export function PlaceRows({
  system,
  board,
  limit,
  full = false,
  about,
  idleDays,
  at,
  also = [],
  beside,
}: {
  system: System;
  board: Board;
  limit?: number;
  full?: boolean;
  /** The (i) that explains the figure, beside its heading. */
  about?: ReactNode;
  /** Days without a series after which the game's teams are listed without a number. */
  idleDays?: number;
  /** The one a link came from: its row is marked. */
  at?: string;
  /** Places further down that are the viewer's own, under the rows of a table not yet opened. */
  also?: Place[];
  beside?: Beside;
}) {
  const { atlas, times } = board;
  const isOut = (p: Place) => !!p.unsure || (!!p.idle && !!p.lastPlayed);
  const placed = system.places.filter((p) => !isOut(p));
  // The surest reason first: a team that plays but is not placed is the one looked for.
  const outs = system.places.filter(isOut).sort((a, b) => Number(!!b.unsure) - Number(!!a.unsure));
  // A closed table still says where the ones are that would stand in it by their rating: a
  // reader looks for them there, and would think them forgotten.
  const last = limit !== undefined ? placed[limit - 1]?.value : undefined;
  const listed = placed.slice(0, limit);
  const top =
    last === undefined
      ? [...listed, ...outs].slice(0, limit)
      : [
          ...listed,
          ...(full ? outs.filter((p) => p.unsure && p.value >= last).slice(0, NEAR) : []),
        ];
  const shown = [...top, ...also.filter((p) => !top.includes(p))];
  const mixed = new Set(shown.map((p) => p.league)).size > 1;
  const columns = columnsOf(system, shown, full, about, board.now, beside);
  const who = shown.some((p) => (p.kind ?? atlas.competitor(p.id)?.kind) === "player")
    ? "Player"
    : "Team";
  const style = {
    "--cols": columns.map((c) => `${c.width}px`).join(" "),
    "--cols-phone": columns
      .filter((c) => !c.wide)
      .map((c) => `${c.phone ?? c.width}px`)
      .join(" "),
  } as CSSProperties;
  return (
    <div className={`bx-panel bx-rr${full ? " bx-rx-t" : ""}`} data-table="" style={style}>
      <div className="bx-rr-row bx-rr-head">
        <span className="bx-rr-n" aria-label="Place">
          #
        </span>
        <span aria-hidden />
        <span>{who}</span>
        {columns.map((c) => (
          <span key={c.key} data-wide={c.wide ? "" : undefined}>
            {c.head}
          </span>
        ))}
      </div>
      {shown.map((p, i) => {
        const known = p.id ? atlas.competitor(p.id) : undefined;
        // One Kiming does not hold here, whose page opens all the same (a chess player in no
        // event at hand).
        const to = known ?? (p.id && p.kind ? { kind: p.kind, id: p.id } : undefined);
        const out = isOut(p);
        // A league says where a team plays, where the table has more than one; a tier is how Kiming sorts
        // events, which no reader of a table asked about. Of the titles only the rarer ones: at
        // the top of chess everyone is a grandmaster.
        const league =
          full && mixed && p.league && !p.league.startsWith("tier:") ? p.leagueName : undefined;
        const sub = full ? [fact.tag(league), p.note === "GM" ? "" : p.note].filter(Boolean) : [];
        const body = (
          <>
            <span className="bx-rr-n">{out ? "–" : p.rank}</span>
            <Mark place={p} board={board} size={30} />
            <span className="bx-rr-who">
              <b>
                <span>{nameOfPlace(board, p)}</span>
                {to && atlas.followsCompetitor(to.id) ? (
                  <Star size={13} className="bx-starred" aria-label="You follow this" />
                ) : null}
              </b>
              {p.gone ? (
                <small>Roster now at {p.gone}</small>
              ) : p.unsure ? (
                <small>
                  {p.rebuilt ? "New line-up" : "Too uncertain"}, ±{p.deviation}
                </small>
              ) : out ? (
                <small>Last played {times.date(p.lastPlayed!)}</small>
              ) : sub.length ? (
                <small>
                  <Meta wrap facts={sub} />
                </small>
              ) : null}
            </span>
            {columns.map((c) => (
              <span key={c.key} className="bx-rr-cell" data-wide={c.wide ? "" : undefined}>
                {c.cell(p)}
              </span>
            ))}
          </>
        );
        const key = p.id || p.name;
        const state = out ? "idle" : undefined;
        const row = to ? (
          <Go
            key={key}
            to={{ kind: to.kind, id: to.id }}
            className="bx-rr-row"
            data-k={state}
            data-at={at && at === p.id ? "" : undefined}
          >
            {body}
          </Go>
        ) : (
          <div key={key} className="bx-rr-row" data-k={state}>
            {body}
          </div>
        );
        if (i === top.length)
          return (
            <Fragment key={key}>
              <div className="bx-rr-rule">
                <span>Further down, yours</span>
              </div>
              {row}
            </Fragment>
          );
        // The first team without a number stands under the line that says why it has none.
        return out && i === listed.length ? (
          <Fragment key={key}>
            <div className="bx-rr-rule">
              <span>
                Not ranked
                <small>{whyOut(shown.filter(isOut), idleDays ?? 90)}</small>
              </span>
            </div>
            {row}
          </Fragment>
        ) : (
          row
        );
      })}
    </div>
  );
}

/** Why the teams under a table have no number, in the words their rows need: "Too uncertain, or … ". */
function whyOut(outs: Place[], days: number): string {
  const why = [
    outs.some((p) => p.unsure && !p.gone) ? "rating too uncertain" : "",
    outs.some((p) => p.gone) ? "roster gone to another team" : "",
    outs.some((p) => p.idle) ? `no series in the last ${days} days` : "",
  ].filter(Boolean);
  const said = why.length > 1 ? `${why.slice(0, -1).join(", ")} or ${why.at(-1)}` : (why[0] ?? "");
  return said.charAt(0).toUpperCase() + said.slice(1);
}

/** Chess's tables by time control, in this order. */
const SPEED_TABS: { speed: NonNullable<System["speed"]>; label: string }[] = [
  { speed: "standard", label: "Classical" },
  { speed: "rapid", label: "Rapid" },
  { speed: "blitz", label: "Blitz" },
  { speed: "overall", label: "Overall" },
];

/**
 * The system a game's rankings open on: Kiming's own first (R1), which for chess is its live
 * rating of classical chess, FIDE's list beside it in the same table.
 */
export function firstSystem(systems: System[]): System | undefined {
  return (
    systems.find((s) => s.id === "kiming") ?? systems.find((s) => s.id === "live") ?? systems[0]
  );
}

/**
 * The systems of a game as tabs, where it has more than one. Chess's tables are picked by time
 * control alone, each as Kiming keeps it live, FIDE's figure a column beside it.
 */
export function SystemTabs({
  systems,
  value,
  onChange,
  keepers = false,
}: {
  systems: System[];
  value: SystemId;
  onChange: (id: SystemId) => void;
  /** Chess: also whose list it is, Kiming's live one or FIDE's own. */
  keepers?: boolean;
}) {
  // Whose list was chosen, kept over a control only one of them has ("Overall").
  const keeper = useRef<string>(undefined);
  if (systems.length < 2) return null;
  if (systems.every((s) => s.speed)) {
    const current = systems.find((s) => s.id === value) ?? systems[0]!;
    const speeds = SPEED_TABS.filter((t) => systems.some((s) => s.speed === t.speed));
    const kept = systems.filter((s) => s.speed === current.speed);
    const pickSpeed = (speed: string) => {
      const same = systems.filter((s) => s.speed === speed);
      if (kept.length > 1) keeper.current = current.keeper;
      const next = same.find((s) => s.keeper === keeper.current) ?? same[0];
      if (next) onChange(next.id);
    };
    return (
      <div className="bx-rr-seg">
        <Segmented
          label="Time control"
          value={current.speed!}
          onChange={pickSpeed}
          options={speeds.map((t) => ({ value: t.speed, label: t.label }))}
        />
        {keepers && kept.length > 1 ? (
          <Segmented
            label="Whose rating"
            value={current.id}
            onChange={onChange}
            options={[...kept]
              .sort((a, b) => Number(b.keeper === "Kiming") - Number(a.keeper === "Kiming"))
              .map((s) => ({
                value: s.id,
                label: s.keeper === "Kiming" ? "Kiming live" : "FIDE's list",
              }))}
          />
        ) : null}
      </div>
    );
  }
  return (
    <div className="bx-rr-seg">
      <Segmented
        label="Which ranking"
        value={value}
        onChange={onChange}
        options={systems.map((s) => ({ value: s.id, label: s.tab }))}
      />
    </div>
  );
}

const NONE: string[] = [];
/** The visits whose table has been opened at the row asked for already. */
const SHOWN = new Set<string>();

/** How many places a long table shows before it is opened. */
const FIRST = 20;
/** And how many without a number, whose rating would put them among those. */
const NEAR = 3;

/** Kiming's places looked up while a table is closed (`useSystems`). */
const LOOKED_UP = 50;

/** A team's name with the words that differ between sources taken out, to match it by. */
function keyOf(name: string): string {
  return name
    .toLowerCase()
    .replace(/\b(team|esports?|gaming|club|gg)\b/g, "")
    .replace(/[^a-z0-9]/g, "");
}

/**
 * Where a game's other ranking puts the teams of this one, by their ids or else by their names:
 * two sources do not always agree on which of a team's ids is the one. `into` is the id a team
 * goes by at Kiming where Valve lists it under one it had before.
 */
function placesIn(other: System, board: Board, into: (id: string) => string | undefined) {
  const byId = new Map<string, number>();
  const byName = new Map<string, number>();
  for (const p of placedOnly(other).places) {
    if (p.id) for (const id of [p.id, into(p.id)]) if (id) byId.set(id, p.rank);
    for (const name of [p.name, nameOfPlace(board, p)]) if (name) byName.set(keyOf(name), p.rank);
  }
  return (p: Place): number | undefined =>
    (p.id ? (byId.get(p.id) ?? byId.get(into(p.id) ?? "")) : undefined) ??
    byName.get(keyOf(nameOfPlace(board, p))) ??
    byName.get(keyOf(p.name));
}

/** The ids somebody else's ranking of a game lists its teams under, where Kiming rates them too. */
function theirIds(atlas: Atlas, game: string): string[] {
  if (!isRated(game)) return NONE;
  const theirs = atlas.world.rankings.find((r) => r.discipline === game);
  return theirs?.entries.flatMap((e) => e.competitorId || []).slice(0, 60) ?? NONE;
}

/**
 * The teams somebody else's ranking lists under an id that carries on as another at Kiming
 * (Valve's BetBoom, now BB Team): by that id, the team they are now.
 */
export function useCarried(
  atlas: Atlas,
  game: string,
  wanted = true,
): (id: string) => string | undefined {
  const ids = useMemo(() => (wanted ? theirIds(atlas, game) : NONE), [atlas, game, wanted]);
  const ratings = useRatings(ids);
  return (id) => ratings.get(id)?.into?.team;
}

const LAST = "bearing.ranking.v1";

/** The ranking last looked at on this device, and the table last chosen for each game. */
interface LastRanking {
  game?: string;
  by?: Record<string, SystemId>;
}

function lastRanking(): LastRanking {
  try {
    return (JSON.parse(localStorage.getItem(LAST) ?? "{}") as LastRanking | null) ?? {};
  } catch {
    return {};
  }
}

function keepRanking(next: LastRanking): void {
  const had = lastRanking();
  try {
    localStorage.setItem(LAST, JSON.stringify({ ...had, ...next, by: { ...had.by, ...next.by } }));
  } catch {
    // Without storage the tab opens on the first game again.
  }
}

/**
 * The game the Rankings tab opens on: the one last looked at there, the one picked on Live, else
 * the first of My games.
 */
export function useFirstRanking(): string | undefined {
  const { atlas } = useBoard();
  const [picked] = useGame();
  const games = rankedGames(atlas);
  const mine = atlas.world.follows.filter((f) => f.kind === "discipline").map((f) => f.id);
  const [last] = useState(() => lastRanking().game);
  return (
    games.find((g) => g === last) ??
    games.find((g) => g === picked) ??
    games.find((g) => mine.includes(g)) ??
    games[0]
  );
}

/**
 * The Rankings tab: one game's whole table in one of its systems, as far down as the system is
 * kept, with the games over it to move between them. Without a choice it opens on Kiming's own
 * (`firstSystem`). Where the game has a second ranking, its place is a column of the table.
 */
export function RankingPage({
  discipline,
  by: chosen,
  league: asked,
  all,
  at,
}: {
  discipline: string;
  by?: SystemId;
  /**
   * Kiming's table of one league's teams alone (`ps-league-293`), or of `all` leagues: without
   * it League shows its top leagues, unless a link asks for one team's row (`at`).
   */
  league?: string;
  /** The whole table, in the address so that a reload and Back find it open. */
  all?: boolean;
  /** The team or player a link came from: the table opens at its row. */
  at?: string;
}) {
  const own = useBoard();
  // Without a table in the address the one chosen here before; a link to somebody's row says
  // which it means.
  const by = chosen ?? (at || asked ? undefined : lastRanking().by?.[discipline]);
  useEffect(() => {
    if (!at) keepRanking({ game: discipline });
  }, [discipline, at]);
  const best = useTopLeagues(discipline);
  const league = asked === "all" ? undefined : asked;
  const top = !asked && !at;
  const among = top && best?.size ? best : undefined;
  const {
    systems,
    board,
    waiting: reading,
  } = useSystems(own, discipline, {
    league,
    among,
    shown: all || at ? Infinity : LOOKED_UP,
    trends: true,
  });
  // Which leagues are the top ones is known a moment after the table.
  const waiting = reading || (top && !best);
  const names = useLeagueNames(discipline);
  const bar = usePickInSight(discipline, [...gamesOf(own.atlas)].join());
  const navigate = useNavigate();
  // The way to the history is there once the history is.
  const { manifest: history } = useRatingsManifest(discipline);
  const found = systems.find((s) => s.id === (league ? "kiming" : by)) ?? firstSystem(systems);
  const into = useCarried(own.atlas, discipline);
  // A link from a team's place opens the table at its row, the first time this visit is shown;
  // coming back to it goes to where the viewer was instead.
  const visit = useRouterState({ select: (s) => s.location.state.__TSR_key ?? "" });
  const ready = !!at && !!found?.places.some((p) => p.id === at);
  useEffect(() => {
    if (!ready || SHOWN.has(visit)) return;
    // A moment later, as arriving on a page puts it at its top first; and again while the rows
    // above it are still coming in, unless the viewer has begun to move.
    const show = () => {
      SHOWN.add(visit);
      const row = document.querySelector(".bx-rr-row[data-at]");
      const y = row?.getBoundingClientRect().y ?? 0;
      if (row && (y < 80 || y > window.innerHeight - 120)) row.scrollIntoView({ block: "center" });
    };
    const timers = [80, 400, 1000].map((ms) => setTimeout(show, ms));
    const stop = () => timers.forEach(clearTimeout);
    const moves = ["wheel", "touchstart", "keydown", "pointerdown"] as const;
    for (const move of moves) addEventListener(move, stop, { passive: true, once: true });
    return () => {
      stop();
      for (const move of moves) removeEventListener(move, stop);
    };
  }, [ready, visit]);
  const { atlas } = board;
  // Until the table asked for is known, or without a choice Kiming's own, none is shown: another
  // would stand there for a moment and then be replaced under the reader's eyes.
  const early =
    waiting &&
    ((top && !best) || !systems.some((s) => s.id === (league ? "kiming" : (by ?? "kiming"))));
  // The way to the other games stands over a game without a ranking too.
  const follows = own.atlas.world.follows;
  const own1 = (g: string) => follows.some((x) => x.kind === "discipline" && x.id === g);
  const games = rankedGames(own.atlas).sort((a, b) => Number(own1(b)) - Number(own1(a)));
  const picks =
    games.length > 1 ? (
      <nav className="bx-picks bx-games bx-rx-games" aria-label="Game" ref={bar}>
        {games.map((g) => (
          <Link
            key={g}
            to="/ranking/$discipline"
            params={{ discipline: g }}
            aria-current={g === discipline ? "page" : undefined}
          >
            <GameIcon game={g} size={16} />
            {atlas.discipline(g).short}
          </Link>
        ))}
      </nav>
    ) : null;
  if (!systems.length || early) {
    if (waiting) return <Waiting at="ranking" />;
    return (
      <>
        {picks ?? <Back />}
        <Problem title="There is no ranking for this game.">
          Kiming has a ranking only where somebody keeps one for the game, or where it has enough
          results to rate the teams itself.
        </Problem>
      </>
    );
  }
  const kiming = systems.find((s) => s.id === "kiming");
  // A team the other list knows by name alone is the one Kiming rates under that name.
  const named = new Map(
    (found!.id === "official" ? (kiming?.places ?? []) : []).map((p) => [
      keyOf(nameOfPlace(board, p)),
      p.id,
    ]),
  );
  const system =
    found!.id === "official"
      ? {
          ...found!,
          places: found!.places.map((p) => ({
            ...p,
            id: into(p.id) ?? (p.id || named.get(keyOf(p.name)) || ""),
          })),
        }
      : found!;
  const kimingShown = system.id === "kiming";
  const official = systems.find((s) => s.id === "official");
  const other = league
    ? undefined
    : system.id === official?.id
      ? kiming
      : kimingShown
        ? official
        : undefined;
  const beside =
    other && official?.unit === "points"
      ? {
          name: other.tab.replace(/\s*(ranking|rating)$/i, ""),
          known: other === official ? official.places.length : undefined,
          of: placesIn(other, board, into),
        }
      : undefined;
  const d = atlas.discipline(discipline as Ranking["discipline"]);
  const who = d.competitor === "team" ? "teams" : "players";
  const ranked = system.places.filter((p) => !p.idle && !p.unsure).length;
  const count = system.places.length;
  // How fresh Kiming's own table is: the last match any team in it has played.
  const last = kimingShown ? Math.max(0, ...system.places.map((p) => p.lastPlayed ?? 0)) : 0;
  const counted = last ? new Date(last).toISOString() : undefined;
  // Whether the game has been played since, by anyone.
  const played = atlas.world.matches.some(
    (m) =>
      m.status === "finished" &&
      atlas.tournamentOf(m).discipline === discipline &&
      Date.parse(m.scheduledAt) > last + DAY,
  );
  const open = !!all || system.places.findIndex((p) => p.id === at) >= FIRST;
  // The viewer's own that the table does not show yet: the ones it shows are starred in it.
  const mine = system.places
    .slice(open ? count : FIRST)
    .filter((p) => p.id && atlas.followsCompetitor(p.id));
  const choose = (id: SystemId) => {
    keepRanking({ by: { [discipline]: id } });
    void navigate({
      to: "/ranking/$discipline",
      params: { discipline },
      search: {
        by: id,
        ...(id === "kiming" && asked ? { league: asked } : {}),
        ...(all && { all: true }),
      },
      replace: true,
      resetScroll: false,
    });
  };
  const showAll = (whole: boolean) =>
    void navigate({
      to: "/ranking/$discipline",
      params: { discipline },
      search: {
        ...(by && { by }),
        ...(asked ? { league: asked } : at ? { league: "all" } : {}),
        ...(whole && { all: true }),
      },
      replace: true,
      resetScroll: false,
    });
  const rest = count - FIRST;
  // The (i) stands beside the figure it explains: Kiming's rating, or its live chess rating.
  const about = kimingShown ? (
    <AboutRatings game={discipline} />
  ) : system.keeper === "Kiming" ? (
    <AboutRatings topic="chess" />
  ) : undefined;
  return (
    <>
      {picks}
      <TopCard className="bx-stage">
        <CardSky />
        <div className="bx-ent-in">
          <div className="bx-eh">
            <div>
              <h1>
                {kimingShown && league ? (
                  <>
                    {groupName(league, names.get(league))}{" "}
                    <span className="bx-hush">
                      {regionOf(groupName(league, names.get(league))) ?? d.short}
                    </span>
                  </>
                ) : (
                  d.name
                )}
              </h1>
              <p>
                <Meta
                  wrap
                  facts={[
                    // Which ranking it is stands in the tabs right under the card, where there are any.
                    systems.length < 2 ? fact.lead(system.title) : null,
                    // Somebody else's list is the top of a longer one; Kiming's has all it ranks.
                    system.id === "kiming" ? `${ranked} ${who} ranked` : `Top ${ranked} ${who}`,
                    // After days without a match it says so: the table is not old, nothing was played.
                    counted
                      ? board.now - last > 2 * DAY && !played
                        ? `No match since ${board.times.date(counted)}`
                        : `With every match until ${board.times.date(counted)}`
                      : null,
                    // FIDE publishes a list a month; the day kept here is when Kiming read it.
                    system.keeper === "FIDE" && system.day
                      ? `${monthOf(system.day)} list`
                      : system.day
                        ? `Updated ${dayOf(system.day, board)}`
                        : null,
                    system.since
                      ? `FIDE's ${monthOf(system.since)} list and every rated game since`
                      : null,
                  ]}
                />
              </p>
              {/* A live table's line of facts says it already: the list it starts from, and since. */}
              {system.about && !(system.since && system.speed !== "overall") ? (
                <p className="bx-rr-about">{system.about}</p>
              ) : null}
            </div>
            <div className="bx-eh-acts">
              {kiming && !league && history ? (
                <Link
                  to="/eras/$discipline"
                  params={{ discipline }}
                  className="bx-btn"
                  data-k="quiet"
                >
                  <HistoryIcon size={17} aria-hidden />
                  History
                </Link>
              ) : null}
              <MyGamesButton game={d} />
            </div>
          </div>
        </div>
      </TopCard>
      <SystemTabs systems={systems} value={system.id} onChange={choose} keepers />
      {kimingShown ? (
        <LeaguePicks game={discipline} league={league ?? (among ? undefined : "all")} />
      ) : null}
      {system.places.some((p) => p.kept) ? (
        <p className="bx-rr-why">
          <EyeOff size={15} aria-hidden />
          Ratings that would tell a result you have hidden are left out.
        </p>
      ) : null}
      <PlaceRows
        system={system}
        board={board}
        full
        limit={open ? undefined : FIRST}
        also={mine}
        about={about}
        idleDays={kimingShown ? ACTIVE_DAYS[discipline] : undefined}
        at={at}
        beside={beside}
      />
      {rest > 0 ? (
        <button
          type="button"
          className="bx-rr-all"
          aria-expanded={open}
          onClick={() => showAll(!open)}
        >
          {open ? "Show fewer" : "Show the whole table"}
          <ChevronDown size={16} aria-hidden />
        </button>
      ) : null}
    </>
  );
}
