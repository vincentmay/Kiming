import "./team.css";

import { ChevronRight, EyeOff } from "lucide-react";
import { useMemo } from "react";
import type { Player, Stint, Tenure } from "@bearing/domain";
import { useHistory } from "~/data/meetings";
import { useSampleSeason } from "~/data/rating-history";
import { isRated, isStrength, useRatingsOf, useSeasonRating } from "~/data/ratings";
import { useTeamHistory } from "~/data/rosters";
import { Back } from "~/parts/back";
import { FollowButton } from "~/parts/follow/button";
import { Go } from "~/parts/go";
import { Disc } from "~/parts/marks/disc";
import { countryFact, Facts } from "~/parts/people/facts";
import { Figures } from "~/parts/people/figures";
import { NowStrip } from "~/parts/people/now-strip";
import { PersonRow } from "~/parts/people/person-row";
import { TableMark } from "~/parts/ratings/marks";
import { KimingRating } from "~/parts/ratings/team-rating";
import { EventResults } from "~/parts/record/event-results";
import { SquadSection } from "~/parts/roster/squad";
import { TeamMoves } from "~/parts/roster/team-moves";
import { WhoPlayedWhen } from "~/parts/roster/who-played-when";
import { MatchRow } from "~/parts/rows/match-row";
import { CompareLink } from "~/parts/compare-link";
import { ShowResults } from "~/parts/score/show-results";
import { useCarried } from "~/data/carried-ratings";
import { SeasonStrip } from "~/parts/seasons/strip";
import { Problem } from "~/ui/problem";
import { CardSky, light } from "~/ui/sky/sky";
import { TopCard } from "~/ui/sky/top-card";
import { Waiting } from "~/ui/waiting";
import { useWide } from "~/ui/wide";
import { useBoard } from "~/view/board";
import { formOf } from "~/view/form";
import { lineupOf, membersOnly, peopleOf, withStintDates } from "~/view/lineup";
import { didWin, nearest } from "~/view/live";
import { orgIdOfTeam, useOrgWorld } from "~/view/orgs";
import { eventsOf } from "~/view/past-events";
import { rankingLabel, rankOf } from "~/view/ranking/systems";
import { sideOf } from "~/view/side";
import { sinceOf } from "~/view/since";
import { spellStart, unknownStarts } from "~/view/tenure";
import { rawOf, withheldOf } from "~/viewer/hidden-scores";
import { useVisit } from "~/viewer/visit";
import { Maps } from "./maps";
import { YearByYear } from "./years";

export function TeamPage({ teamId }: { teamId: string }) {
  const board = useBoard(teamId, { side: teamId });
  const { atlas, now } = board;
  const wide = useWide();
  const team = atlas.team(teamId);
  const past = useHistory(team?.id);
  const roster = useTeamHistory(atlas, team?.id);
  const { ratings, places, loading: rates } = useRatingsOf(useMemo(() => [teamId], [teamId]));
  const rating = ratings.get(teamId);
  // The season the rating card counts, so that the top card's record is the same one.
  const storedSeason = useSeasonRating(teamId);
  const sampleSeason = useSampleSeason(rating?.game, teamId);
  const season = storedSeason === null ? null : (storedSeason ?? sampleSeason);
  // Its place in the ranking somebody else keeps, there perhaps under the id it had before.
  const listed = team ? rankOf(atlas, team.discipline, team.id) : undefined;
  const carried = useCarried(atlas, team?.discipline ?? "", listed === undefined);
  const carriedRank =
    team && listed === undefined
      ? atlas.world.rankings
          .find((r) => r.discipline === team.discipline)
          ?.entries.find((e) => carried(e.competitorId) === team.id)?.rank
      : undefined;
  // The organisation the team plays for, with its teams in the other games.
  const house = useOrgWorld(atlas, team ? orgIdOfTeam(atlas, team) : undefined);
  useVisit("team", teamId, !!team);
  if (!team) {
    // One from before the weeks the screens read at once arrives a moment after the page.
    if (board.loading) return <Waiting inner at="team" />;
    return (
      <>
        <Back />
        <Problem title="This team could not be found.">
          It may have been removed, or the link is wrong.
        </Problem>
      </>
    );
  }
  const side = sideOf(atlas, team.id);
  const d = atlas.discipline(team.discipline);
  const all = atlas.matchesFor(team.id);
  const live = all.filter((m) => m.status === "live");
  const next = all.filter((m) => m.status === "scheduled").slice(0, 3);
  const done = all.filter((m) => m.status === "finished").reverse();
  const siblings = house.teams.filter((t) => t.id !== team.id);
  // An organisation of one team is the team: it is named only where it has more to show.
  const org = house.org && (siblings.length || house.org.colors) ? house.org : undefined;
  const rank = listed ?? carriedRank;
  const people = peopleOf(roster.atlas, team.id, roster.squad);
  const lineup = lineupOf(people, all);
  // The roster history, or until it has arrived (or where there is none), the stints at hand.
  const history: Tenure[] = roster.tenures.length
    ? membersOnly(roster.tenures, roster.squad)
    : atlas.stints(team.id).flatMap((s) =>
        s.from
          ? [
              {
                id: s.id,
                team: s.teamId,
                player: s.playerId,
                game: team.discipline,
                role: s.role,
                // The line-up's day is a join only where Leaguepedia dates it; Valve's is the
                // first match of the run.
                ...((s.fromBy ?? (team.discipline === "cs2" ? "valve" : "leaguepedia")) ===
                "leaguepedia"
                  ? { from: s.from, fromBy: "leaguepedia" as const }
                  : { first: s.from, firstBy: "valve" as const }),
                to: s.to,
                sources: [],
              },
            ]
          : [],
      );
  // A first match on the day the records begin is no join: the moves leave it out, and the
  // chart fades the stretch in from before.
  const unknownMoves = unknownStarts(history, roster.moves);
  const tenures = withStintDates(history, atlas.stints(team.id), team.discipline);
  const unknown = unknownStarts(tenures, roster.moves);
  const openTenure = (player: string) => tenures.find((t) => t.player === player && !t.to);
  const person = ({ player, stint }: { player: Player; stint: Stint }) => {
    const t = openTenure(player.id);
    const first = spellStart(tenures, t);
    return (
      <PersonRow
        key={player.id}
        atlas={atlas}
        player={player}
        stint={stint}
        since={sinceOf(
          stint,
          team.discipline,
          t,
          !!t && unknown.has(t.id),
          first && { first, unknown: unknown.has(first.id) },
        )}
        form={formOf(all, player.id, d.unit.many.toLowerCase())}
      />
    );
  };
  // The year's record: the matches Bearing keeps, and the series before them it looked up.
  const thisYear = String(new Date(now).getFullYear());
  const kept = done.filter((m) => m.scheduledAt.startsWith(thisYear));
  // While the viewer hides this team's scores, nothing that adds results up is shown: the
  // history read from the store is not veiled, and a tally would tell what the scores hide.
  const hiding = withheldOf(atlas).has(team.id);
  // The latest first, whatever order the source answered in.
  const older = past.filter((p) => !atlas.match(p.id)).sort((a, b) => b.at.localeCompare(a.at));
  // With the scores hidden, a record that counts the series before would tell what they hide.
  const events = eventsOf(board, team.id, team.discipline, all, hiding ? [] : older);
  const olderYear = older.filter((p) => p.at.startsWith(thisYear));
  const won =
    kept.filter((m) => didWin(m, team.id) === true).length +
    olderYear.filter((p) => p.won === true).length;
  const lost =
    kept.filter((m) => didWin(m, team.id) === false).length +
    olderYear.filter((p) => p.won === false).length;
  const front = live[0] ?? nearest(atlas, team.id, next[0]);
  const follow = (
    <>
      <FollowButton follow={{ kind: "team", id: team.id }} name={team.name} />
      <CompareLink a={team.id} />
    </>
  );
  // A figure on its way holds its place, so that the card does not grow when it comes.
  const coming = { value: <i className="bx-fig-wait" aria-label="On its way" />, mark: undefined };
  const waits = rates && isRated(team.discipline);
  // League's table opens on its top leagues, where a team can stand higher than here.
  const allLeagues = team.discipline === "lol" ? "Kiming rating, all leagues" : "Kiming rating";
  // All that the rating waits for: also the match being played, and those the team only reached by
  // a result kept back, which name nobody yet.
  const keptBack = rawOf(atlas)
    .matchesFor(team.id)
    .flatMap((m) => atlas.match(m.id) ?? []);
  // With this team's scores hidden the rating would tell them: said, with the way to show it,
  // and not left out as if there were none.
  const ratingCard =
    hiding && !rating && !waits && isRated(team.discipline) ? (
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
    ) : (
      <KimingRating team={team.id} rating={rating} coming={waits} board={board} />
    );
  const figs = [
    ...(waits ? [{ ...coming, label: "Kiming rating" }] : []),
    // Kiming's own first (R1), then the ranking somebody else keeps.
    // Kiming's own place and rating, where the rating is sure enough to place the team; and
    // where the table lists it greyed, or no longer places it for its roster or a new id
    // (RATINGS-V2.md §11.3), the rating with that said beneath.
    ...(rating?.rank
      ? [
          {
            value: `#${rating.rank}`,
            // The number behind the place leads the rating's own card, a glance below.
            label: allLeagues,
            to: { discipline: team.discipline, kiming: true, at: team.id },
          },
        ]
      : // Kept back for a hidden result: the place stays, as in the table, without the figure.
        places.has(team.id)
        ? [
            {
              value: `#${places.get(team.id)}`,
              label: allLeagues,
              to: { discipline: team.discipline, kiming: true, at: team.id },
            },
          ]
        : rating && isStrength(rating)
          ? [
              {
                value: String(rating.rating),
                // Why it has no place is said once, on the rating's own card.
                label: rating.left || rating.into ? "Kiming rating" : "Kiming rating, not ranked",
                // A greyed team is in the table, without a number; the others are not.
                ...(rating.idle && !rating.left && !rating.into
                  ? { to: { discipline: team.discipline, kiming: true, at: team.id } }
                  : {}),
                // Where the team went, here too, since that is the way on.
                mark:
                  rating.left || rating.into ? (
                    <TableMark rating={rating} board={board} />
                  ) : undefined,
                dim: true,
              },
            ]
          : []),
    // The ranking somebody else keeps, named by its keeper: Valve's, never "World ranking"
    // without a name (RATINGS.md §10.4).
    ...(rank
      ? [
          {
            value: `#${rank}`,
            label: rankingLabel(atlas, team.discipline),
            to: { discipline: team.discipline, at: team.id },
          },
        ]
      : []),
    // Hidden scores leave the record out; one still on its way is left out too, rather than
    // shown over the few matches at hand and corrected a moment later.
    ...(hiding
      ? []
      : waits || season === null
        ? [{ ...coming, label: `Series in ${thisYear}` }]
        : season && season.played
          ? [
              {
                value: `${Math.round(season.won)}–${Math.round(season.played - season.won)}`,
                label: `Series in ${season.season}`,
              },
            ]
          : won + lost
            ? [{ value: `${won}–${lost}`, label: `Matches in ${thisYear}` }]
            : []),
  ];

  const maps = team.discipline === "cs2" ? <Maps all={all} team={team} side={side} /> : null;
  const timeline = history.length ? (
    <WhoPlayedWhen
      tenures={tenures}
      atlas={roster.atlas}
      color={side.color}
      ink={side.ink}
      now={now}
      unknown={unknown}
    />
  ) : null;
  const years = <YearByYear team={team} side={side} board={board} hide={hiding} />;
  // On a wide screen the years and the timeline stand under the results where the other column is
  // long (a League squad with its staff and moves), and else the timeline under both, over their
  // whole width.
  const beside = wide && !!roster.squad;

  return (
    <>
      <Back />
      <TopCard className="bx-stage" data-live={live.length ? "" : undefined}>
        <CardSky />
        <div className="bx-ent-in">
          <div className="bx-eh">
            <span className="bx-pp-mark" {...light(side.color, 620, 1)}>
              <Disc side={side} size={84} />
            </span>
            <div>
              <h1>{team.name}</h1>
              <Facts
                facts={[
                  { label: "Game", value: d.name },
                  countryFact(team.country),
                  !!team.region && { label: "Region", value: team.region },
                  !!team.founded && { label: "Founded", value: team.founded },
                ]}
              />
              {org ? (
                <p className="bx-pp-also">
                  <Go to={{ kind: "organization", id: org.id }}>
                    {/* The organisation often has the team's own name, or nearly ("Team Vitality"):
                        say what the way leads to. */}
                    {org.name.includes(team.name) ? `All ${team.name} teams` : org.name}
                    <ChevronRight size={14} aria-hidden />
                  </Go>
                  {siblings.length ? "Also plays" : null}
                  {siblings.map((s) => (
                    <Go key={s.id} to={{ kind: "team", id: s.id }}>
                      {atlas.discipline(s.discipline).short}
                      <ChevronRight size={14} aria-hidden />
                    </Go>
                  ))}
                </p>
              ) : null}
            </div>
            <Figures figs={figs} />
            <div className="bx-eh-acts">{follow}</div>
          </div>
          {front ? (
            <NowStrip match={front} board={board} subject={team.id} />
          ) : (
            <p className="bx-enow-none">No match scheduled</p>
          )}
        </div>
      </TopCard>

      <SeasonStrip teamId={team.id} board={board} />

      <div className="bx-cols2">
        <div>
          {/* The match on the top card is not listed again under it. */}
          {[...live, ...next].some((m) => m.id !== front?.id) ? (
            <>
              <h2 className="bx-h2">
                {live.some((m) => m.id !== front?.id) ? "On now and next" : "Next"}
              </h2>
              <div className="bx-rows">
                {[...live, ...next]
                  .filter((m) => m.id !== front?.id)
                  .map((m) => (
                    <MatchRow
                      key={m.id}
                      match={m}
                      board={board}
                      day
                      star={false}
                      subject={team.id}
                    />
                  ))}
              </div>
            </>
          ) : null}
          <EventResults
            board={board}
            lines={events}
            done={done}
            older={older}
            subject={team.id}
            hide={hiding}
          />
          {wide ? maps : null}
          {beside ? years : null}
          {beside ? timeline : null}
        </div>
        <div>
          {wide ? ratingCard : null}
          {roster.squad ? (
            // League: the roster as Leaguepedia has it now, contracts and announcements with it.
            <SquadSection
              squad={roster.squad}
              atlas={roster.atlas}
              team={team.id}
              now={now}
              form={(id) => formOf(all, id, d.unit.many.toLowerCase())}
            />
          ) : lineup.playing.length || lineup.bench.length || lineup.staff.length ? (
            // Elsewhere, the roster as the events' source lists it now; no free source says
            // more (no contracts, no announcements).
            <>
              <h2 className="bx-h2">Roster</h2>
              <div className="bx-sq">
                {(
                  [
                    // The line-up needs no name of its own under "Roster".
                    ["", lineup.playing],
                    ["Substitutes", lineup.bench],
                    ["Staff", lineup.staff],
                  ] as const
                ).map(([label, list]) =>
                  list.length ? (
                    <div key={label} className="bx-panel">
                      {label ? <h3 className="bx-mv-h">{label}</h3> : null}
                      {list.map(person)}
                    </div>
                  ) : null,
                )}
              </div>
            </>
          ) : null}
          {/* On a phone the roster comes first, then the rating and the history. */}
          {wide ? null : ratingCard}
          {beside ? null : years}
          {wide ? null : maps}
          {wide ? null : timeline}
          {/* A squad (League) tells its moves with the roster. */}
          {roster.moves.length && !roster.squad ? (
            <TeamMoves
              moves={roster.moves}
              atlas={roster.atlas}
              team={team.id}
              now={now}
              unknown={unknownMoves}
            />
          ) : null}
        </div>
      </div>
      {wide && !beside ? timeline : null}
    </>
  );
}
