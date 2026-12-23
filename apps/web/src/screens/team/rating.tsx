import { EyeOff } from "lucide-react";
import { useMemo } from "react";
import type { Atlas, Team } from "@bearing/domain";
import { useCarried } from "~/data/carried-ratings";
import { useSampleSeason } from "~/data/rating-history";
import { isRated, isStrength, useRatingsOf, useSeasonRating } from "~/data/ratings";
import { KimingRating } from "~/parts/ratings/team-rating";
import { TableMark } from "~/parts/ratings/marks";
import type { Figure } from "~/parts/people/figures";
import { ShowResults } from "~/parts/score/show-results";
import type { Board } from "~/view/board";
import { rankingLabel, rankOf } from "~/view/ranking/systems";
import { rawOf } from "~/viewer/hidden-scores";

/** Kiming's rating of a team, its place in the table, and the season it counts. */
export function useRated(teamId: string) {
  const { ratings, places, loading } = useRatingsOf(useMemo(() => [teamId], [teamId]));
  const rating = ratings.get(teamId);
  // The season the rating card counts, so that the top card's record is the same one.
  const stored = useSeasonRating(teamId);
  const sample = useSampleSeason(rating?.game, teamId);
  return {
    rating,
    loading,
    place: places.get(teamId),
    season: stored === null ? null : (stored ?? sample),
  };
}

export type Rated = ReturnType<typeof useRated>;

/** Whether the team's rating is still on its way. */
const waitsFor = (team: Team, { loading }: Rated) => loading && isRated(team.discipline);

/** Its place in the ranking somebody else keeps, there perhaps under the id it had before. */
export function useOfficialRank(atlas: Atlas, team: Team): number | undefined {
  const listed = rankOf(atlas, team.discipline, team.id);
  const carried = useCarried(atlas, team.discipline, listed === undefined);
  return (
    listed ??
    atlas.world.rankings
      .find((r) => r.discipline === team.discipline)
      ?.entries.find((e) => carried(e.competitorId) === team.id)?.rank
  );
}

// A figure on its way holds its place, so that the card does not grow when it comes.
const waiting = (label: string): Figure => ({
  value: <i className="bx-fig-wait" aria-label="On its way" />,
  label,
});

/**
 * Kiming's own place, where the rating is sure enough to place the team. Where the table lists
 * it greyed, or no longer places it for its roster or a new id (RATINGS-V2.md §11.3), the rating
 * with that said beneath.
 */
function ownFigure(team: Team, { rating, place }: Rated, board: Board): Figure[] {
  const to = { discipline: team.discipline, kiming: true, at: team.id };
  // Kept back for a hidden result: the place stays, as in the table, without the figure.
  const rank = rating?.rank || place;
  if (rank)
    return [
      {
        // The number behind the place leads the rating's own card, a glance below.
        value: `#${rank}`,
        // League's table opens on its top leagues, where a team can stand higher than here.
        label: team.discipline === "lol" ? "Kiming rating, all leagues" : "Kiming rating",
        to,
      },
    ];
  if (!rating || !isStrength(rating)) return [];
  const moved = rating.left || rating.into;
  return [
    {
      value: String(rating.rating),
      // Why it has no place is said once, on the rating's own card.
      label: moved ? "Kiming rating" : "Kiming rating, not ranked",
      // A greyed team is in the table, without a number; the others are not.
      ...(rating.idle && !moved ? { to } : {}),
      // Where the team went, here too, since that is the way on.
      mark: moved ? <TableMark rating={rating} board={board} /> : undefined,
      dim: true,
    },
  ];
}

/** The figures of the top card: Kiming's own first (R1), then the ranking somebody else keeps,
    then the year's record. */
export function figuresOf(
  board: Board,
  team: Team,
  rated: Rated,
  official: number | undefined,
  /** Won and lost this year, over the matches at hand; none while the viewer hides scores. */
  record: { won: number; lost: number } | undefined,
): Figure[] {
  const year = new Date(board.now).getFullYear();
  const waits = waitsFor(team, rated);
  const { season } = rated;
  return [
    ...(waits ? [waiting("Kiming rating")] : []),
    ...ownFigure(team, rated, board),
    // Named by its keeper: Valve's, never "World ranking" without a name (RATINGS.md §10.4).
    ...(official
      ? [
          {
            value: `#${official}`,
            label: rankingLabel(board.atlas, team.discipline),
            to: { discipline: team.discipline, at: team.id },
          },
        ]
      : []),
    // Hidden scores leave the record out; one still on its way is left out too, rather than
    // shown over the few matches at hand and corrected a moment later.
    ...(!record
      ? []
      : waits || season === null
        ? [waiting(`Series in ${year}`)]
        : season?.played
          ? [
              {
                value: `${Math.round(season.won)}–${Math.round(season.played - season.won)}`,
                label: `Series in ${season.season}`,
              },
            ]
          : record.won + record.lost
            ? [{ value: `${record.won}–${record.lost}`, label: `Matches in ${year}` }]
            : []),
  ];
}

/** The rating's own card. */
export function RatingCard({
  team,
  rated,
  hiding,
  board,
}: {
  team: Team;
  rated: Rated;
  /** The viewer hides this team's scores. */
  hiding: boolean;
  board: Board;
}) {
  const waits = waitsFor(team, rated);
  // With this team's scores hidden the rating would tell them: said, with the way to show it,
  // and not left out as if there were none.
  if (!hiding || rated.rating || waits || !isRated(team.discipline))
    return <KimingRating team={team.id} rating={rated.rating} coming={waits} board={board} />;
  // All that the rating waits for: also the match being played, and those the team only reached by
  // a result kept back, which name nobody yet.
  const keptBack = rawOf(board.atlas)
    .matchesFor(team.id)
    .flatMap((m) => board.atlas.match(m.id) ?? []);
  return (
    <section className="bx-kr">
      <h2 className="bx-h2">Kiming rating</h2>
      <div className="bx-panel bx-kr-hid">
        <p>
          <EyeOff size={16} aria-hidden />
          Hidden with your scores
        </p>
        <ShowResults matches={keptBack} />
      </div>
    </section>
  );
}
