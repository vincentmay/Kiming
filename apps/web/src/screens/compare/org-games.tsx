import type { Atlas, DisciplineId, Team } from "@bearing/domain";
import type { useRatingsOf } from "~/data/ratings";
import { Go } from "~/parts/go";
import { Disc } from "~/parts/marks/disc";
import { rankingLabel, rankOf } from "~/view/ranking/systems";
import { sideOf } from "~/view/side";
import { Duel, Heads } from "./duel";
import type { Met } from "./meetings";
import type { Subject } from "./subject";

export const GAMES: DisciplineId[] = [
  "cs2",
  "lol",
  "valorant",
  "dota2",
  "r6siege",
  "rocket-league",
  "trackmania",
  "chess",
];

/** Where a team stands: Valve's world ranking, or Kiming's place. */
function placeOf(atlas: Atlas, team: Team, kiming: number | undefined) {
  const world = rankOf(atlas, team.discipline, team.id);
  return { world, kiming };
}

/** Each game either has a team in: the two teams, where they stand and how they met. */
export function OrgGames({
  atlas,
  A,
  B,
  teams: [teamsA, teamsB],
  byGame,
  rated: { ratings, places },
  hide,
}: {
  atlas: Atlas;
  A: Subject;
  B: Subject;
  teams: [Team[], Team[]];
  byGame: { game: DisciplineId; met: Met[] }[];
  rated: Pick<ReturnType<typeof useRatingsOf>, "ratings" | "places">;
  hide: boolean;
}) {
  const standing = (id: string) => ratings.get(id)?.rank ?? places.get(id);
  const games = GAMES.filter(
    (g) => teamsA.some((t) => t.discipline === g) || teamsB.some((t) => t.discipline === g),
  );
  return (
    <div>
      <h2 className="bx-h2">
        Game by game
        <small>{games.length} games</small>
      </h2>
      <div className="bx-panel bx-cmp-pad">
        <Heads A={A} B={B} />
        {games.map((g) => {
          const x = teamsA.find((t) => t.discipline === g);
          const y = teamsB.find((t) => t.discipline === g);
          const px = x ? placeOf(atlas, x, standing(x.id)) : undefined;
          const py = y ? placeOf(atlas, y, standing(y.id)) : undefined;
          // One system for both, so that the places can be set against each other:
          // Kiming's rating where it places either, else the game's own ranking.
          const kiming = px?.kiming !== undefined || py?.kiming !== undefined;
          const world = !kiming && (px?.world !== undefined || py?.world !== undefined);
          const nx = world ? px?.world : px?.kiming;
          const ny = world ? py?.world : py?.kiming;
          const points = (t: Team | undefined) => {
            const r = t && kiming ? ratings.get(t.id) : undefined;
            return r ? Math.round(r.rating) : undefined;
          };
          const pm = byGame.find((b) => b.game === g) ?? { met: [] };
          return (
            <div key={g} className="bx-cmp-og">
              <OrgTeam team={x} atlas={atlas} />
              <Duel
                label={
                  <>
                    {atlas.discipline(g).name}
                    <span className="bx-cmp-sys">
                      {world ? rankingLabel(atlas, g) : nx || ny ? "Kiming rating" : "Not ranked"}
                    </span>
                  </>
                }
                a={nx}
                b={ny}
                lower
                bare
                none
                show={(n) => `#${n}`}
                sub={[points(x), points(y)]}
              />
              <OrgTeam team={y} atlas={atlas} end />
              {pm.met.length && !hide ? (
                <span className="bx-cmp-ogm">
                  <b data-s="a">{pm.met.filter((m) => m.winner === 0).length}</b>
                  <small>
                    {pm.met.length} {pm.met.length === 1 ? "meeting" : "meetings"}
                  </small>
                  <b data-s="b">{pm.met.filter((m) => m.winner === 1).length}</b>
                </span>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function OrgTeam({ team, atlas, end }: { team?: Team; atlas: Atlas; end?: boolean }) {
  if (!team) return <span className="bx-cmp-ot" data-end={end ? "" : undefined} />;
  return (
    <Go to={{ kind: "team", id: team.id }} className="bx-cmp-ot" data-k={end ? "end" : undefined}>
      <Disc side={sideOf(atlas, team.id)} size={28} />
      <span>{team.name}</span>
    </Go>
  );
}
