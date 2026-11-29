import "./pages-event.css";
import "./pages-rank.css";
import type { DisciplineId, Ranking } from "@bearing/domain";
import { SEASONS } from "@bearing/domain/seasons";
import { Link } from "@tanstack/react-router";
import { ChevronRight, Trophy } from "lucide-react";
import { useMemo } from "react";
import { isRated, useTopRatings } from "../lib/ratings";
import { useArchived } from "../lib/world";
import { type Board, useBoard } from "./board";
import { Back, Go } from "./links";
import { orgById, orgIdOfName, orgSide } from "./orgs";
import { KIMING_RATING, RankingRows, asRanking, rankingTitle } from "./ranking";
import { CardSky } from "./sky";
import { Disc, TopCard } from "./ui";

const NONE: string[] = [];
const TOP = 5;

const MONEY = new Intl.NumberFormat("en", {
  style: "currency",
  currency: "USD",
  notation: "compact",
  maximumFractionDigits: 2,
});

/**
 * One game's ranking, its first five: the makers' own where they publish one, else Kiming's
 * rating. Where the game has both, Kiming's is a tap away.
 */
function GameTop({ board, game }: { board: Board; game: DisciplineId }) {
  const top = useTopRatings(game);
  const kiming = useMemo(() => (top?.length ? asRanking(game, top) : undefined), [game, top]);
  // Kiming rates teams the screens have not read: their marks and pages are looked up by name.
  const ids = useMemo(
    () => kiming?.entries.slice(0, TOP).map((e) => e.competitorId) ?? NONE,
    [kiming],
  );
  const archived = useArchived(board.atlas, NONE, ids);
  const here = { ...board, atlas: archived.atlas };
  const { atlas } = here;
  const source = atlas.world.rankings.find((r) => r.discipline === game && r.entries.length);
  const ranking: Ranking | undefined = source ?? kiming;
  if (!ranking) return null;
  const d = atlas.discipline(game);
  return (
    <section className="bx-rx-game">
      <h2 className="bx-h2">
        {d.name}
        <small>{ranking === kiming ? KIMING_RATING : rankingTitle(ranking, here)}</small>
        <Link to="/ranking/$discipline" params={{ discipline: game }}>
          All {ranking.entries.length}
          <ChevronRight size={15} aria-hidden />
        </Link>
      </h2>
      <RankingRows ranking={ranking} board={here} limit={TOP} rated={ranking === kiming} />
      {source && kiming ? (
        <Link
          to="/ranking/$discipline"
          params={{ discipline: game }}
          search={{ by: "kiming" }}
          className="bx-rx-more"
        >
          {KIMING_RATING}
          <small>{kiming.entries.length} teams</small>
          <ChevronRight size={15} aria-hidden />
        </Link>
      ) : null}
    </section>
  );
}

/** The official final order of each Club Championship across games: the clubs, first five. */
function Clubs({ board }: { board: Board }) {
  const { atlas } = board;
  const cups = SEASONS.filter((s) => s.clubs?.final?.length);
  return (
    <>
      {cups.map((season) => {
        const final = season.clubs!.final!;
        return (
          <section key={season.id} className="bx-rx-game">
            <h2 className="bx-h2">
              Club Championship
              <small>{season.short}</small>
              <Link to="/season/$seasonId" params={{ seasonId: season.id }}>
                All {final.length}
                <ChevronRight size={15} aria-hidden />
              </Link>
            </h2>
            <div className="bx-panel bx-rkl">
              {final.slice(0, TOP).map((f) => {
                const id = orgIdOfName(atlas, f.club);
                const org = orgById(atlas, id) ?? { id, name: f.club };
                return (
                  <Go key={f.club} to={{ kind: "organization", id }} className="bx-rkl-row">
                    <span className="bx-rkl-n">{f.rank}</span>
                    <Disc side={orgSide(atlas, org)} size={30} />
                    <b>
                      {org.name}
                      {f.rank === 1 ? (
                        <Trophy size={14} className="bx-rx-cup" aria-label="Champion" />
                      ) : null}
                    </b>
                    <span className="bx-mv" />
                    <span className="bx-rkl-pts">{MONEY.format(f.prize)}</span>
                  </Go>
                );
              })}
            </div>
          </section>
        );
      })}
    </>
  );
}

/** Every ranking Kiming has, game by game, and the championship of clubs across games. */
export function RankingsPage() {
  const board = useBoard();
  const { atlas } = board;
  const games = atlas.world.disciplines
    .map((d) => d.id)
    .filter(
      (id) =>
        isRated(id) || atlas.world.rankings.some((r) => r.discipline === id && r.entries.length),
    );
  return (
    <>
      <Back />
      <TopCard className="bx-stage">
        <CardSky />
        <div className="bx-ent-in">
          <div className="bx-eh">
            <div>
              <h1>Rankings</h1>
              <p>{games.map((g) => atlas.discipline(g).name).join(" · ")} · Clubs across games</p>
            </div>
          </div>
        </div>
      </TopCard>
      <div className="bx-rx-grid">
        {games.map((g) => (
          <GameTop key={g} board={board} game={g} />
        ))}
        <Clubs board={board} />
      </div>
    </>
  );
}
