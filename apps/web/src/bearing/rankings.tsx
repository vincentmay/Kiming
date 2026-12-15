import "./pages-event.css";
import "./pages-rank.css";
import type { DisciplineId } from "@bearing/domain";
import { SEASONS } from "@bearing/domain/seasons";
import { Link, useNavigate } from "@tanstack/react-router";
import { ChevronRight, Trophy } from "lucide-react";
import { useMemo, useState } from "react";
import { type Board, useBoard } from "./board";
import { FormLeaders, Movers, RatingRange, SideBySide } from "./charts";
import { TopTwo } from "./eras";
import { Leagues } from "./leagues";
import { Go } from "./links";
import { orgById, orgIdOfName, orgSide } from "./orgs";
import { FIRST } from "../lib/ratings";
import { LOOKED_UP, PlaceRows, SystemTabs, dayOf } from "./ranking";
import { CardSky } from "./sky";
import { type SystemId, formLeaders, placedOnly, rankedGames, useSystems } from "./systems";
import { Disc, GameIcon, TopCard } from "./ui";

/** How far back "lately" reaches for form. */
const FORM_DAYS = 30;
const DAY = 24 * 60 * 60 * 1000;

const MONEY = new Intl.NumberFormat("en", {
  style: "currency",
  currency: "USD",
  notation: "compact",
  maximumFractionDigits: 2,
});

/**
 * One game's rankings: its systems as tabs, Kiming's first, and the first places of the one
 * chosen. On its own (`one`) it shows ten and what can be drawn from them; among all games, five.
 */
function GameRankings({ own, game, one }: { own: Board; game: DisciplineId; one: boolean }) {
  const { systems, board, waiting } = useSystems(own, game, { shown: LOOKED_UP, limit: FIRST });
  const [chosen, setChosen] = useState<SystemId | undefined>(undefined);
  const forms = useMemo(
    () => (one ? formLeaders(own.atlas, game, own.now - FORM_DAYS * DAY) : []),
    [one, own.atlas, own.now, game],
  );
  const d = own.atlas.discipline(game);
  const system = systems.find((s) => s.id === chosen) ?? systems[0];
  const head = (
    <h2 className="bx-h2">
      {one ? "Top 10" : d.name}
      {/* Which system it is, where no tabs say so, and its day; else the day of the one chosen. */}
      {systems.length === 1 && system ? (
        <small>
          {system.day && one ? `${system.tab} · ${dayOf(system.day, board)}` : system.tab}
        </small>
      ) : system?.day ? (
        <small>
          {system.keeper ? `${system.keeper} · ` : null}
          {dayOf(system.day, board)}
        </small>
      ) : null}
      {system && !one ? (
        <Link to="/ranking/$discipline" params={{ discipline: game }} search={{ by: system.id }}>
          {/* Kiming's table is read only as far as `FIRST`: its length is the ranking page's. */}
          {system.id === "kiming" && system.places.length >= FIRST
            ? "All"
            : `All ${system.places.length}`}
          <ChevronRight size={15} aria-hidden />
        </Link>
      ) : null}
    </h2>
  );
  if (!system) {
    // Kiming's ratings are on their way: the room they will take, so that nothing jumps.
    return waiting ? (
      <section className="bx-rx-game">
        {head}
        <div className="bx-panel bx-rr-wait" data-n={one ? 10 : 5} aria-hidden />
      </section>
    ) : null;
  }
  const kiming = systems.find((s) => s.id === "kiming");
  const official = systems.find((s) => s.id === "official");
  const who = d.competitor === "team" ? "teams" : "players";
  return (
    <>
      <section className="bx-rx-game" aria-label={`${d.name} rankings`}>
        {head}
        <SystemTabs systems={systems} value={system.id} onChange={setChosen} />
        <PlaceRows system={system} board={board} limit={one ? 10 : 5} />
        {one ? (
          <Link
            to="/ranking/$discipline"
            params={{ discipline: game }}
            search={{ by: system.id }}
            className="bx-rx-more"
          >
            Full table
            <small>
              {system.places.length} {who}
            </small>
            <ChevronRight size={15} aria-hidden />
          </Link>
        ) : null}
        {one && kiming ? (
          <Link to="/eras/$discipline" params={{ discipline: game }} className="bx-rx-more">
            Eras
            <small>Best years and reigns</small>
            <ChevronRight size={15} aria-hidden />
          </Link>
        ) : null}
      </section>
      {one ? (
        <div className="bx-rx-stats">
          {kiming ? <RatingRange system={placedOnly(kiming)} board={board} /> : null}
          {kiming ? <Leagues game={game} board={board} /> : null}
          {kiming && official && official.unit === "points" ? (
            <SideBySide left={official} right={placedOnly(kiming)} board={board} />
          ) : null}
          {official?.moves ? <Movers system={official} board={board} /> : null}
          <FormLeaders forms={forms} board={own} days={FORM_DAYS} />
        </div>
      ) : null}
    </>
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
            <div className="bx-panel bx-rr">
              {final.slice(0, 5).map((f) => {
                const id = orgIdOfName(atlas, f.club);
                const org = orgById(atlas, id) ?? { id, name: f.club };
                return (
                  <Go key={f.club} to={{ kind: "organization", id }} className="bx-rr-row">
                    <span className="bx-rr-n">{f.rank}</span>
                    <Disc side={orgSide(atlas, org)} size={30} />
                    <span className="bx-rr-who">
                      <b>
                        {org.name}
                        {f.rank === 1 ? (
                          <Trophy size={14} className="bx-rx-cup" aria-label="Champion" />
                        ) : null}
                      </b>
                    </span>
                    <span className="bx-rr-v">{MONEY.format(f.prize)}</span>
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

/**
 * The Rankings tab: every game's rankings at a glance, Kiming's own rating beside the ones others
 * keep, and the championship of clubs across games. A game picked shows its first ten and what
 * can be drawn from them.
 */
export function RankingsPage({ game }: { game?: string }) {
  const board = useBoard();
  const { atlas } = board;
  const navigate = useNavigate();
  const games = rankedGames(atlas);
  const one = games.find((g) => g === game);
  const pick = (g: DisciplineId | undefined) =>
    void navigate({ to: "/rankings", search: g ? { game: g } : {}, replace: true });
  return (
    <>
      <TopCard className="bx-stage bx-rx-card">
        <CardSky />
        <div className="bx-ent-in">
          <div className="bx-eh">
            <div>
              <h1>Rankings</h1>
              <p>
                {/* The games are the chips under the card; here only how many there are. */}
                {one ? atlas.discipline(one).name : `${games.length} games and the clubs`}
              </p>
            </div>
          </div>
        </div>
      </TopCard>
      {games.length > 1 ? (
        <div className="bx-picks bx-games bx-rx-games" role="group" aria-label="Game">
          <button type="button" aria-pressed={!one} onClick={() => pick(undefined)}>
            All games
          </button>
          {games.map((g) => (
            <button
              type="button"
              key={g}
              aria-pressed={one === g}
              onClick={() => pick(one === g ? undefined : g)}
            >
              <GameIcon game={g} size={16} />
              {atlas.discipline(g).short}
            </button>
          ))}
        </div>
      ) : null}
      {one ? (
        <div className="bx-rx-one">
          <GameRankings key={one} own={board} game={one} one />
        </div>
      ) : (
        <div className="bx-rx-grid">
          {games.map((g) => (
            <GameRankings key={g} own={board} game={g} one={false} />
          ))}
          <TopTwo board={board} />
          <Clubs board={board} />
        </div>
      )}
    </>
  );
}
