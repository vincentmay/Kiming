import "./eras.css";

import { Link } from "@tanstack/react-router";
import { useEras } from "~/data/rating-history";
import { Back } from "~/parts/back";
import { GameIcon } from "~/parts/marks/game";
import { AboutRatings } from "~/parts/ratings/about";
import { Problem } from "~/ui/problem";
import { CardSky } from "~/ui/sky/sky";
import { TopCard } from "~/ui/sky/top-card";
import { usePickInSight } from "~/ui/tabs";
import { useBoard } from "~/view/board";
import { eraGames, Eras, ErasWaiting } from "./table";
import { DAY } from "@bearing/domain/days";

export function ErasPage({ discipline }: { discipline: string }) {
  const board = useBoard();
  const { atlas } = board;
  const games = eraGames(board);
  const game = games.find((g) => g === discipline);
  const { eras, loading } = useEras(game);
  const bar = usePickInSight(discipline);
  if (!game) {
    return (
      <>
        <Back parent={{ kind: "ranking", id: discipline }} />
        <Problem title="There is no history for this game.">
          Kiming keeps one only for the games it rates itself.
        </Problem>
      </>
    );
  }
  const d = atlas.discipline(game);
  const years =
    eras && eras.to > eras.from
      ? `${new Date(eras.from * DAY).getUTCFullYear()} to ${new Date(eras.to * DAY).getUTCFullYear()}`
      : null;
  return (
    <>
      <Back parent={{ kind: "ranking", id: discipline }} />
      {/* Where one game has no history yet, the others have none either. */}
      {games.length > 1 && (eras || loading) ? (
        <nav className="bx-picks bx-games bx-rx-games" aria-label="Game" ref={bar}>
          {games.map((g) => (
            <Link
              key={g}
              to="/eras/$discipline"
              params={{ discipline: g }}
              aria-current={g === game ? "page" : undefined}
            >
              <GameIcon game={g} size={16} />
              {atlas.discipline(g).short}
            </Link>
          ))}
        </nav>
      ) : null}
      <TopCard className="bx-stage">
        <CardSky />
        <div className="bx-ent-in">
          <div className="bx-eh">
            <div>
              <h1>{game === "cs2" ? "Counter-Strike" : d.name} history</h1>
              {/* No paragraph: the sheet the (i) opens is a dialog, which none may hold. */}
              <div className="bx-er-by">
                By Kiming's rating
                <AboutRatings game={game} on="history" />
                {years ? <span className="bx-er-years">{years}</span> : null}
              </div>
            </div>
          </div>
        </div>
      </TopCard>
      {eras ? (
        <Eras eras={eras} board={board} />
      ) : loading ? (
        <ErasWaiting />
      ) : (
        <Problem title="The history is not ready yet.">
          It is worked out once a month from every result Kiming holds.
        </Problem>
      )}
    </>
  );
}
