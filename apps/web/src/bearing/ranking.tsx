import "./pages-event.css";
import "./pages-rank.css";
import type { Ranking } from "@bearing/domain";
import { Link, useNavigate } from "@tanstack/react-router";
import { ChevronDown, Moon, Star } from "lucide-react";
import { useState } from "react";
import type { Board } from "./board";
import { useBoard } from "./board";
import { groupName, useLeagueNames } from "../lib/ratings";
import {
  Mark,
  Movers,
  RangeBar,
  RatingRange,
  SideBySide,
  Spark,
  nameOfPlace,
  rangeOf,
} from "./charts";
import { AboutRatings } from "./about-ratings";
import { LiveChange } from "./chess-ratings";
import { LeaguePicks, Leagues } from "./leagues";
import { Back, Go } from "./links";
import { CardSky } from "./sky";
import { RosterTag } from "./strength";
import { MyGamesButton } from "./games";
import {
  KIMING_LIVE,
  KIMING_RATING,
  type Place,
  type System,
  type SystemId,
  keepersOf,
  placedOnly,
  rankedGames,
  useSystems,
} from "./systems";
import { Meta, Problem, Segmented, TopCard, Waiting, fact } from "./ui";

export { KIMING_RATING };

/** A ranking's name with its day written the way every day in Bearing is. */
export function rankingTitle(ranking: Ranking, board: Board): string {
  return ranking.title.replace(/\d{4}-\d{2}-\d{2}$/, (day) => dayOf(day, board));
}

/** A day the way every day in Kiming is written, with its year. */
export function dayOf(day: string, board: Board): string {
  return `${board.times.date(`${day}T12:00:00Z`)} ${day.slice(0, 4)}`;
}

/** A place's figure: a rating is a figure, points are counted. */
function amount(place: Place, system: System): string {
  return system.unit === "rating" ? String(place.value) : place.value.toLocaleString("en");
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

/**
 * The places of a system, as many as asked for: the number, who, places moved where the system
 * says, and the figure. `full` adds under each name what the figure rests on (series, the last
 * one played, a chess title) and under each rating how far it may be off.
 */
export function PlaceRows({
  system,
  board,
  limit,
  full = false,
}: {
  system: System;
  board: Board;
  limit?: number;
  full?: boolean;
}) {
  const { atlas, times } = board;
  const shown = system.places.slice(0, limit);
  // Kiming's strengths: each with the stretch it may be off on the table's own scale, and its
  // weeks as a line, where the store keeps them.
  const scale = rangeOf(shown);
  const trend = shown.some((p) => (p.trend?.length ?? 0) > 1);
  return (
    <div
      className="bx-panel bx-rr"
      data-moves={system.moves ? "" : undefined}
      data-trend={trend ? "" : undefined}
    >
      {shown.map((p) => {
        const known = p.id ? atlas.competitor(p.id) : undefined;
        // One Kiming does not hold here, whose page opens all the same (a chess player in no
        // event at hand).
        const to = known ?? (p.id && p.kind ? { kind: p.kind, id: p.id } : undefined);
        const sub = full
          ? [
              p.note,
              // Kiming's live rating: the FIDE rating it rests on, named as FIDE's.
              p.fide !== undefined ? `FIDE ${p.fide}` : undefined,
              p.series ? `${p.series} series` : undefined,
              p.lastPlayed ? `last ${times.date(p.lastPlayed)}` : undefined,
            ].filter(Boolean)
          : [];
        const tag = full ? p.leagueName : undefined;
        // RATINGS-V2.md §11.3: a greyed place, listed in rating order without a number, says
        // when the team last played, in the short table as in the long one.
        const idle = !!p.idle && !!p.lastPlayed;
        const body = (
          <>
            <span className="bx-rr-n">
              {idle ? <Moon size={14} aria-label="Inactive" /> : p.rank}
            </span>
            <Mark place={p} board={board} size={30} />
            <span className="bx-rr-who">
              <b>
                <span>{nameOfPlace(board, p)}</span>
                {to && atlas.followsCompetitor(to.id) ? (
                  <Star size={13} className="bx-starred" aria-label="You follow this" />
                ) : null}
              </b>
              {idle ? (
                <small>Last played {times.date(p.lastPlayed!)}</small>
              ) : sub.length || tag || p.rebuilt ? (
                <small>
                  {p.rebuilt ? <RosterTag kind="rebuilt" /> : null}
                  {sub.length || tag ? <Meta wrap facts={[fact.tag(tag), ...sub]} /> : null}
                </small>
              ) : null}
            </span>
            {system.moves ? <Move change={p.change} /> : null}
            {trend ? <Spark values={p.trend} /> : null}
            <span className="bx-rr-v">
              <span>
                {amount(p, system)}
                {full && p.deviation ? (
                  <small aria-label={`give or take ${p.deviation}`}> ±{p.deviation}</small>
                ) : null}
              </span>
              {p.delta ? <LiveChange change={p.delta} /> : null}
              {scale && p.deviation ? (
                <RangeBar value={p.value} deviation={p.deviation} {...scale} />
              ) : null}
            </span>
          </>
        );
        const key = p.id || p.name;
        const state = idle ? "idle" : undefined;
        return to ? (
          <Go key={key} to={{ kind: to.kind, id: to.id }} className="bx-rr-row" data-k={state}>
            {body}
          </Go>
        ) : (
          <div key={key} className="bx-rr-row" data-k={state}>
            {body}
          </div>
        );
      })}
    </div>
  );
}

/** Chess's tables by time control, in this order. */
const SPEED_TABS: { speed: NonNullable<System["speed"]>; label: string }[] = [
  { speed: "standard", label: "Standard" },
  { speed: "rapid", label: "Rapid" },
  { speed: "blitz", label: "Blitz" },
  { speed: "overall", label: "Overall" },
];

/**
 * The systems of a game as tabs, where it has more than one. Chess's tables are picked by time
 * control, and then by who keeps them: FIDE's list, or Kiming's live rating beside it.
 */
export function SystemTabs({
  systems,
  value,
  onChange,
}: {
  systems: System[];
  value: SystemId;
  onChange: (id: SystemId) => void;
}) {
  if (systems.length < 2) return null;
  if (systems.every((s) => s.speed)) {
    const current = systems.find((s) => s.id === value) ?? systems[0]!;
    const speeds = SPEED_TABS.filter((t) => systems.some((s) => s.speed === t.speed));
    const keepers = systems.filter((s) => s.speed === current.speed);
    const pickSpeed = (speed: string) => {
      const same = systems.filter((s) => s.speed === speed);
      const next = same.find((s) => s.keeper === current.keeper) ?? same[0];
      if (next) onChange(next.id);
    };
    return (
      <div className="bx-rr-seg" data-two={keepers.length > 1 ? "" : undefined}>
        <Segmented
          label="Time control"
          value={current.speed!}
          onChange={pickSpeed}
          options={speeds.map((t) => ({ value: t.speed, label: t.label }))}
        />
        {keepers.length > 1 ? (
          <Segmented
            label="Whose rating"
            value={current.id}
            onChange={onChange}
            options={keepers.map((s) => ({
              value: s.id,
              label: s.keeper === "Kiming" ? KIMING_LIVE : (s.keeper ?? s.tab),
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

/** How many places a long table shows before it is opened. */
const FIRST = 20;

/**
 * Kiming's places looked up while a table is closed (`useSystems`): its first rows, and the
 * charts beside it, which reach further down to find a team another ranking places high.
 */
export const LOOKED_UP = 50;

/**
 * A game's whole table in one of its systems, as far down as the system is kept, with what can
 * be drawn from it beside. Without a choice it opens on the table somebody else keeps, where
 * there is one: a team's figure of that ranking leads here.
 */
export function RankingPage({
  discipline,
  by,
  league,
}: {
  discipline: string;
  by?: SystemId;
  /** Kiming's table of one group of teams alone (`tier:a`). */
  league?: string;
}) {
  const own = useBoard();
  const [open, setOpen] = useState(false);
  const { systems, board, waiting } = useSystems(own, discipline, {
    league,
    shown: open ? Infinity : LOOKED_UP,
  });
  const names = useLeagueNames(discipline);
  const navigate = useNavigate();
  const { atlas } = board;
  if (!systems.length) {
    if (waiting) return <Waiting inner at="ranking" />;
    return (
      <>
        <Back />
        <Problem title="There is no ranking for this game.">
          Kiming has a ranking only where somebody keeps one for the game, or where it has enough
          results to rate the teams itself.
        </Problem>
      </>
    );
  }
  const system =
    systems.find((s) => s.id === (league ? "kiming" : by)) ??
    systems.find((s) => s.id === "official") ??
    systems[0]!;
  const kimingShown = system.id === "kiming";
  const kiming = systems.find((s) => s.id === "kiming");
  const official = systems.find((s) => s.id === "official");
  const d = atlas.discipline(discipline as Ranking["discipline"]);
  const who = d.competitor === "team" ? "teams" : "players";
  const count = system.places.length;
  const games = rankedGames(own.atlas);
  const mine = system.places.filter((p) => p.id && atlas.followsCompetitor(p.id));
  const choose = (id: SystemId) =>
    void navigate({
      to: "/ranking/$discipline",
      params: { discipline },
      search: { by: id, ...(id === "kiming" && league ? { league } : {}) },
      replace: true,
      resetScroll: false,
    });
  const rest = count - FIRST;
  return (
    <>
      <Back />
      <TopCard className="bx-stage">
        <CardSky />
        <div className="bx-ent-in">
          <div className="bx-eh">
            <div>
              <h1>
                {kimingShown && league ? (
                  <>
                    {groupName(league, names.get(league))}{" "}
                    <span className="bx-hush">{system.title}</span>
                  </>
                ) : (
                  system.title
                )}
              </h1>
              <p>
                <Meta
                  wrap
                  facts={[
                    fact.lead(d.name),
                    `${count} ${who}`,
                    system.day ? dayOf(system.day, board) : null,
                  ]}
                />
              </p>
              {system.about ? <p className="bx-rr-about">{system.about}</p> : null}
            </div>
            <div className="bx-eh-acts">
              <MyGamesButton game={d} />
            </div>
          </div>
          {games.length > 1 ? (
            <nav className="bx-picks bx-e-picks" aria-label="Game">
              {games.map((g) => (
                <Link
                  key={g}
                  to="/ranking/$discipline"
                  params={{ discipline: g }}
                  replace
                  aria-current={g === discipline ? "page" : undefined}
                >
                  <small>{keepersOf(own.atlas, g)}</small>
                  {atlas.discipline(g).short}
                </Link>
              ))}
            </nav>
          ) : null}
        </div>
      </TopCard>
      <SystemTabs systems={systems} value={system.id} onChange={choose} />
      {kimingShown ? <LeaguePicks game={discipline} league={league} /> : null}
      <div className="bx-e-cols bx-rr-cols">
        <div>
          <h2 className="bx-h2">
            <span className="bx-rr-h">
              {system.unit === "rating" ? "By rating" : "By points"}
              {kimingShown ? <AboutRatings /> : null}
            </span>
            <small>
              {count} {who}
            </small>
          </h2>
          <PlaceRows system={system} board={board} full limit={open ? undefined : FIRST} />
          {rest > 0 ? (
            <button
              type="button"
              className="bx-rr-all"
              aria-expanded={open}
              onClick={() => setOpen(!open)}
            >
              {open ? "Show fewer" : `Show all ${count}`}
              <ChevronDown size={16} aria-hidden />
            </button>
          ) : null}
        </div>
        <div className="bx-rr-side">
          {mine.length ? (
            <>
              <h2 className="bx-h2">Yours</h2>
              <PlaceRows system={{ ...system, places: mine }} board={board} />
            </>
          ) : null}
          {system.places.some((p) => p.deviation) ? (
            <RatingRange system={placedOnly(system)} board={board} />
          ) : null}
          {system.moves ? <Movers system={system} board={board} /> : null}
          {kiming && official && official.unit === "points" && !league ? (
            <SideBySide left={official} right={placedOnly(kiming)} board={board} />
          ) : null}
          {kimingShown && !league ? <Leagues game={discipline} board={board} /> : null}
        </div>
      </div>
    </>
  );
}
