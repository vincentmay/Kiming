import "./ranking.css";

import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { ChevronDown, EyeOff, History as HistoryIcon } from "lucide-react";
import { useEffect } from "react";
import type { Ranking } from "@bearing/domain";
import { ACTIVE_DAYS } from "@bearing/domain/predict";
import { useCarried } from "~/data/carried-ratings";
import { useRatingsManifest } from "~/data/rating-history";
import { groupName, useLeagueNames, useTopLeagues } from "~/data/ratings";
import { Back } from "~/parts/back";
import { MyGamesButton } from "~/parts/game-picks";
import { GameIcon } from "~/parts/marks/game";
import { AboutRatings } from "~/parts/ratings/about";
import { nameOfPlace } from "~/parts/ratings/places";
import { fact, Meta } from "~/ui/facts";
import { Problem } from "~/ui/problem";
import { CardSky } from "~/ui/sky/sky";
import { TopCard } from "~/ui/sky/top-card";
import { usePickInSight } from "~/ui/tabs";
import { Waiting } from "~/ui/waiting";
import { type Board, useBoard } from "~/view/board";
import { gamesOf } from "~/view/live";
import {
  KIMING_RATING,
  type Place,
  placedOnly,
  type System,
  type SystemId,
} from "~/view/ranking/system";
import { rankedGames, useSystems } from "~/view/ranking/systems";
import { monthOf } from "./columns";
import { keepRanking, lastRanking } from "./last";
import { LeaguePicks, regionOf } from "./leagues";
import { PlaceRows } from "./place-rows";
import { firstSystem, SystemTabs } from "./system-tabs";
import { DAY, noonOf } from "@bearing/domain/days";

export { KIMING_RATING };

/** A day the way every day in Kiming is written, with its year. */
function dayOf(day: string, board: Board): string {
  return `${board.times.date(noonOf(day))} ${day.slice(0, 4)}`;
}

/** The visits whose table has been opened at the row asked for already. */
const SHOWN = new Set<string>();

/** How many places a long table shows before it is opened. */
const FIRST = 20;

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
