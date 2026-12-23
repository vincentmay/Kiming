import { Link } from "@tanstack/react-router";
import { History as HistoryIcon } from "lucide-react";
import type { Discipline } from "@bearing/domain";
import { DAY, noonOf } from "@bearing/domain/days";
import { MyGamesButton } from "~/parts/game-picks";
import { fact, Meta } from "~/ui/facts";
import { CardSky } from "~/ui/sky/sky";
import { TopCard } from "~/ui/sky/top-card";
import type { Board } from "~/view/board";
import type { System } from "~/view/ranking/system";
import { monthOf } from "./columns";
import { regionOf } from "./leagues";

/** A day the way every day in Kiming is written, with its year. */
const dayOf = (day: string, board: Board) => `${board.times.date(noonOf(day))} ${day.slice(0, 4)}`;

/** How fresh Kiming's own table is: the last match any team in it has played. After days without
    a match it says so: the table is not old, nothing was played. */
function lastCounted(system: System, game: string, { atlas, now, times }: Board) {
  const last =
    system.id === "kiming" ? Math.max(0, ...system.places.map((p) => p.lastPlayed ?? 0)) : 0;
  if (!last) return null;
  const day = times.date(new Date(last).toISOString());
  const playedSince = atlas.world.matches.some(
    (m) =>
      m.status === "finished" &&
      atlas.tournamentOf(m).discipline === game &&
      Date.parse(m.scheduledAt) > last + DAY,
  );
  return now - last > 2 * DAY && !playedSince
    ? `No match since ${day}`
    : `With every match until ${day}`;
}

/** The card over the table: the game, or the league whose teams alone are in it, and what the
    table counts. */
export function RankingCard({
  game,
  system,
  league,
  alone,
  history,
  board,
}: {
  game: Discipline;
  system: System;
  /** The league whose teams alone are in it, by name. */
  league: string | undefined;
  /** It is the only one the game has: no tab says which it is. */
  alone: boolean;
  /** There is a history of it to look at. */
  history: boolean;
  board: Board;
}) {
  const kiming = system.id === "kiming";
  const ranked = system.places.filter((p) => !p.idle && !p.unsure).length;
  const who = game.competitor === "team" ? "teams" : "players";
  const { day, since } = system;
  return (
    <TopCard className="bx-stage">
      <CardSky />
      <div className="bx-ent-in">
        <div className="bx-eh">
          <div>
            <h1>
              {league === undefined ? (
                game.name
              ) : (
                <>
                  {league} <span className="bx-hush">{regionOf(league) ?? game.short}</span>
                </>
              )}
            </h1>
            <p>
              <Meta
                wrap
                facts={[
                  alone ? fact.lead(system.title) : null,
                  // Somebody else's list is the top of a longer one; Kiming's has all it ranks.
                  kiming ? `${ranked} ${who} ranked` : `Top ${ranked} ${who}`,
                  lastCounted(system, game.id, board),
                  // FIDE publishes a list a month; the day kept here is when Kiming read it.
                  day
                    ? system.keeper === "FIDE"
                      ? `${monthOf(day)} list`
                      : `Updated ${dayOf(day, board)}`
                    : null,
                  since ? `FIDE's ${monthOf(since)} list and every rated game since` : null,
                ]}
              />
            </p>
            {/* A live table's line of facts says it already: the list it starts from, and since. */}
            {system.about && !(since && system.speed !== "overall") ? (
              <p className="bx-rr-about">{system.about}</p>
            ) : null}
          </div>
          <div className="bx-eh-acts">
            {history ? (
              <Link
                to="/eras/$discipline"
                params={{ discipline: game.id }}
                className="bx-btn"
                data-k="quiet"
              >
                <HistoryIcon size={17} aria-hidden />
                History
              </Link>
            ) : null}
            <MyGamesButton game={game} />
          </div>
        </div>
      </div>
    </TopCard>
  );
}
