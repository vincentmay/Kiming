import "./ranking.css";

import { Link, useNavigate } from "@tanstack/react-router";
import { ChevronDown, EyeOff } from "lucide-react";
import { useEffect } from "react";
import type { Ranking } from "@bearing/domain";
import { ACTIVE_DAYS } from "@bearing/domain/predict";
import { useCarried } from "~/data/carried-ratings";
import { useRatingsManifest } from "~/data/rating-history";
import { groupName, useLeagueNames, useTopLeagues } from "~/data/ratings";
import { Back } from "~/parts/back";
import { GameIcon } from "~/parts/marks/game";
import { AboutRatings } from "~/parts/ratings/about";
import { Problem } from "~/ui/problem";
import { usePickInSight } from "~/ui/tabs";
import { Waiting } from "~/ui/waiting";
import { type Board, useBoard } from "~/view/board";
import { gamesOf } from "~/view/live";
import type { SystemId } from "~/view/ranking/system";
import { rankedGames, useSystems } from "~/view/ranking/systems";
import { besideOf, withKimingIds } from "./beside";
import { RankingCard } from "./card";
import { keepRanking, lastRanking } from "./last";
import { LeaguePicks } from "./leagues";
import { useOpenAtRow } from "./open-at";
import { PlaceRows } from "./place-rows";
import { firstSystem, SystemTabs } from "./system-tabs";

/** How many places a long table shows before it is opened. */
const FIRST = 20;

/** Kiming's places looked up while a table is closed (`useSystems`). */
const LOOKED_UP = 50;

/** What the address says of the table. */
interface Asked {
  by?: SystemId;
  /**
   * Kiming's table of one league's teams alone (`ps-league-293`), or of `all` leagues: without
   * it League shows its top leagues, unless a link asks for one team's row (`at`).
   */
  league?: string;
  /** The whole table, in the address so that a reload and Back find it open. */
  all?: true;
  /** The team or player a link came from: the table opens at its row. */
  at?: string;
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
}: { discipline: string } & Asked) {
  const own = useBoard();
  // Without a table in the address the one chosen here before; a link to somebody's row says
  // which it means.
  const by = chosen ?? (at || asked ? undefined : lastRanking().by?.[discipline]);
  useEffect(() => {
    if (!at) keepRanking({ game: discipline });
  }, [discipline, at]);
  const league = asked === "all" ? undefined : asked;
  // Which leagues are the top ones is known a moment after the table.
  const best = useTopLeagues(discipline);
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
  const into = useCarried(own.atlas, discipline);
  const names = useLeagueNames(discipline);
  // The way to the history is there once the history is.
  const { manifest: history } = useRatingsManifest(discipline);
  const found = systems.find((s) => s.id === (league ? "kiming" : by)) ?? firstSystem(systems);
  useOpenAtRow(!!at && !!found?.places.some((p) => p.id === at));

  // Until the table asked for is known, or without a choice Kiming's own, none is shown: another
  // would stand there for a moment and then be replaced under the reader's eyes.
  const unsettled = top && !best;
  const waiting = reading || unsettled;
  const wanted = league ? "kiming" : (by ?? "kiming");
  if (waiting && (unsettled || !systems.some((s) => s.id === wanted)))
    return <Waiting at="ranking" />;
  const games = <GameLinks current={discipline} own={own} />;
  if (!found)
    return (
      <>
        {/* The way to the other games stands over a game without a ranking too. */}
        {rankedGames(own.atlas).length > 1 ? games : <Back />}
        <Problem title="There is no ranking for this game.">
          Kiming has a ranking only where somebody keeps one for the game, or where it has enough
          results to rate the teams itself.
        </Problem>
      </>
    );
  const kiming = systems.find((s) => s.id === "kiming");
  const system = found.id === "official" ? withKimingIds(found, kiming, board, into) : found;
  const kimingShown = system.id === "kiming";
  const count = system.places.length;
  const open = !!all || system.places.findIndex((p) => p.id === at) >= FIRST;
  return (
    <>
      {games}
      <RankingCard
        game={board.atlas.discipline(discipline as Ranking["discipline"])}
        system={system}
        league={kimingShown && league ? groupName(league, names.get(league)) : undefined}
        alone={systems.length < 2}
        history={!!kiming && !league && !!history}
        board={board}
      />
      <Tabs {...{ discipline, all }} league={asked} systems={systems} value={system.id} />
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
        // The viewer's own that the table does not show yet: the ones it shows are starred in it.
        also={system.places
          .slice(open ? count : FIRST)
          .filter((p) => p.id && board.atlas.followsCompetitor(p.id))}
        // The (i) stands beside the figure it explains: Kiming's rating, or its live chess rating.
        about={
          kimingShown ? (
            <AboutRatings game={discipline} />
          ) : system.keeper === "Kiming" ? (
            <AboutRatings topic="chess" />
          ) : undefined
        }
        idleDays={kimingShown ? ACTIVE_DAYS[discipline] : undefined}
        at={at}
        beside={league ? undefined : besideOf(system, systems, board, into)}
      />
      {count > FIRST ? <WholeTable {...{ discipline, by, at, open }} league={asked} /> : null}
    </>
  );
}

/** The games with a ranking, My games first. */
function GameLinks({ current, own }: { current: string; own: Board }) {
  const { atlas } = own;
  const bar = usePickInSight(current, [...gamesOf(atlas)].join());
  const isMine = (game: string) =>
    atlas.world.follows.some((x) => x.kind === "discipline" && x.id === game);
  const games = rankedGames(atlas).sort((a, b) => Number(isMine(b)) - Number(isMine(a)));
  if (games.length < 2) return null;
  return (
    <nav className="bx-picks bx-games bx-rx-games" aria-label="Game" ref={bar}>
      {games.map((g) => (
        <Link
          key={g}
          to="/ranking/$discipline"
          params={{ discipline: g }}
          aria-current={g === current ? "page" : undefined}
        >
          <GameIcon game={g} size={16} />
          {atlas.discipline(g).short}
        </Link>
      ))}
    </nav>
  );
}

/** Puts another view of the table in the address, in place of the one before. */
function useShow(discipline: string) {
  const navigate = useNavigate();
  return (search: Asked) =>
    void navigate({
      to: "/ranking/$discipline",
      params: { discipline },
      search,
      replace: true,
      resetScroll: false,
    });
}

function Tabs({
  discipline,
  league,
  all,
  ...tabs
}: { discipline: string } & Pick<Asked, "league" | "all"> &
  Pick<Parameters<typeof SystemTabs>[0], "systems" | "value">) {
  const show = useShow(discipline);
  const choose = (id: SystemId) => {
    keepRanking({ by: { [discipline]: id } });
    show({ by: id, ...(id === "kiming" && league && { league }), ...(all && { all }) });
  };
  return <SystemTabs {...tabs} onChange={choose} keepers />;
}

function WholeTable({
  discipline,
  by,
  league,
  at,
  open,
}: { discipline: string; open: boolean } & Omit<Asked, "all">) {
  const show = useShow(discipline);
  const kept = league ?? (at ? "all" : undefined);
  return (
    <button
      type="button"
      className="bx-rr-all"
      aria-expanded={open}
      onClick={() =>
        show({ ...(by && { by }), ...(kept && { league: kept }), ...(!open && { all: true }) })
      }
    >
      {open ? "Show fewer" : "Show the whole table"}
      <ChevronDown size={16} aria-hidden />
    </button>
  );
}
