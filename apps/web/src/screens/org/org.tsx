import { CompareLink } from "~/screens/compare/compare";
import { type Follow, type Match, type Player, type Team, ordinal } from "@bearing/domain";
import { type ClubLine, clubTable } from "@bearing/domain/seasons";
import { Link } from "@tanstack/react-router";
import { ChevronRight, Star, Trophy } from "lucide-react";
import { type CSSProperties, useMemo } from "react";
import { useToggleFollow } from "~/viewer/account/follows";
import { useRatingsOf } from "~/data/ratings";
import { useSeasonBook, useSeasons } from "~/data/seasons";
import { mayPlay } from "~/view/live";
import { useAtlas } from "~/data/world/atlas";
import { type Board, useBoard } from "~/view/board";
import { Back } from "~/parts/back";
import { Go } from "~/parts/go";
import { useVisit } from "~/viewer/visit";
import { memberOf, sideOf } from "~/view/side";
import { type Org, answersTo, orgSide, signedTo, useOrgWorld } from "~/view/orgs";
import { MatchRow } from "~/parts/rows/match-row";
import { useFold } from "~/ui/kept";
import { CardSky, light } from "~/ui/sky/sky";
import { useTeamHistory } from "~/data/rosters";
import { More } from "~/ui/more";
import { NowStrip } from "~/parts/people/now-strip";
import { lineupOf, onBench, peopleOf } from "~/view/lineup";
import { rankOf } from "~/view/ranking-systems";
import { Disc } from "~/parts/marks/disc";
import { fact, Meta } from "~/ui/facts";
import { Problem } from "~/ui/problem";
import { TopCard } from "~/ui/sky/top-card";
import { Waiting, WaitingList } from "~/ui/waiting";
import { rankingLabel } from "~/view/ranking-systems";

const MONEY = new Intl.NumberFormat("en", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});

/**
 * Where a team stands in its game: Kiming's rating first (R1), the same measure for every team
 * of the organisation; else the ranking somebody else keeps.
 */
function standingOf(board: Board, team: Team, place: number | undefined) {
  if (place) return { n: place, label: "Kiming rating", kiming: true };
  const rank = rankOf(board.atlas, team.discipline, team.id);
  if (rank) return { n: rank, label: rankingLabel(board.atlas, team.discipline), kiming: false };
  return undefined;
}

/** A team of the organisation as a card: its game, and where it stands there. */
function TeamCard({ team, board, at }: { team: Team; board: Board; at?: number }) {
  const { atlas } = board;
  const side = sideOf(atlas, team.id);
  const d = atlas.discipline(team.discipline);
  const place = standingOf(board, team, at);
  return (
    <Go
      to={{ kind: "team", id: team.id }}
      className="bx-og-card"
      style={{ "--og-c": side.color } as CSSProperties}
    >
      <Disc side={side} size={48} />
      <span className="bx-og-ct">
        <b>{d.name}</b>
        <Meta facts={[fact.lead(team.name), team.region]} />
      </span>
      {place ? (
        <span className="bx-pp-out">
          <b>#{place.n}</b>
          <small>{place.label}</small>
        </span>
      ) : (
        <ChevronRight size={18} aria-hidden className="bx-og-chev" />
      )}
    </Go>
  );
}

/** A player as a chip: face and handle, the way to their page. */
function PlayerChip({ board, player, team }: { board: Board; player: Player; team?: string }) {
  return (
    <Go to={{ kind: "player", id: player.id }} className="bx-og-pl">
      <Disc side={memberOf(board.atlas, player.id, team)} size={30} />
      <span>{player.handle}</span>
    </Go>
  );
}

/** One team's line-up as its own page has it, under its game's name. */
function LineUp({ board, team }: { board: Board; team: Team }) {
  const lol = team.discipline === "lol";
  const { squad, atlas } = useTeamHistory(board.atlas, lol ? team.id : undefined);
  const { playing } = lineupOf(
    peopleOf(atlas, team.id, squad).filter((p) => !onBench(squad, p.player.id)),
    board.atlas.matchesFor(team.id),
  );
  return (
    <Players
      board={{ ...board, atlas }}
      game={atlas.discipline(team.discipline).name}
      team={team.id}
      players={playing.map((p) => p.player)}
    />
  );
}

function Players({
  board,
  game,
  team,
  players,
}: {
  board: Board;
  game: string;
  team?: string;
  players: Player[];
}) {
  if (!players.length) return null;
  return (
    <div className="bx-og-lu">
      <small>{game}</small>
      <div>
        {players.map((p) => (
          <PlayerChip key={p.id} board={board} player={p} team={team} />
        ))}
      </div>
    </div>
  );
}

/** Each team's line-up, game by game, and the chess players the organisation has signed. */
function LineUps({ board, teams, org }: { board: Board; teams: Team[]; org: Org }) {
  const { atlas } = board;
  const known = teams.filter((team) => atlas.roster(team.id).length);
  const chess = signedTo(atlas, org);
  if (!known.length && !chess.length) return null;
  return (
    <>
      <h2 className="bx-h2">Players</h2>
      <div className="bx-panel bx-og-lus">
        {known.map((team) => (
          <LineUp key={team.id} board={board} team={team} />
        ))}
        <Players board={board} game={atlas.discipline("chess").name} players={chess} />
      </div>
    </>
  );
}

/** One Club Championship the organisation has a place in: Kiming's count and the official order. */
interface Cup {
  season: string;
  name: string;
  line?: ClubLine;
  final?: { rank: number; prize: number };
  of: number;
}

/** The Club Championships across games, and where the organisation stands in each. */
function useCups(board: Board, org: Org | undefined): Cup[] {
  const book = useSeasonBook();
  const seasons = useMemo(() => (book ?? []).filter((s) => s.clubs), [book]);
  const { reads, atlas, kept } = useSeasons(board.atlas, seasons, board.now);
  return useMemo(() => {
    // A place in it is a result like any other.
    if (!org || kept) return [];
    return reads.flatMap((read): Cup[] => {
      const rules = read.season.clubs!;
      const line = clubTable(read, atlas).find(
        (l) => l.key === org.id || answersTo(org, l.name) || answersTo(org, l.key),
      );
      const final = rules.final?.find((f) => answersTo(org, f.club));
      if (!line && !final) return [];
      return [
        {
          season: read.season.id,
          name: read.season.name,
          line,
          final: final ?? line?.final,
          of: rules.final?.length ?? 0,
        },
      ];
    });
  }, [reads, atlas, org, kept]);
}

/** Where the organisation stands in a Club Championship: its place, its prize, its games. */
function CupCard({ cup, board }: { cup: Cup; board: Board }) {
  const { atlas } = board;
  return (
    <>
      <h2 className="bx-h2">
        {cup.name}
        <small>Club Championship</small>
      </h2>
      <Link to="/season/$seasonId" params={{ seasonId: cup.season }} className="bx-og-cup">
        <span className="bx-og-cup-n" data-k={cup.final?.rank === 1 ? "won" : undefined}>
          {cup.final?.rank === 1 ? <Trophy size={22} aria-hidden /> : null}
          <b>{cup.final ? ordinal(cup.final.rank) : "–"}</b>
          <small>{cup.final ? `of ${cup.of} clubs` : "No final place"}</small>
        </span>
        {cup.final?.prize ? (
          <span className="bx-og-cup-f">
            <b>{MONEY.format(cup.final.prize)}</b>
            <small>Prize money</small>
          </span>
        ) : null}
        {/* Kiming's partial points only until the official place is out (see the season). */}
        {cup.line && !cup.final ? (
          <span className="bx-og-cup-f">
            <b className="bx-num">{cup.line.points.toLocaleString("en")}</b>
            <small>Points in Kiming's games</small>
          </span>
        ) : null}
        {cup.line?.results.length ? (
          <span className="bx-og-cup-g" title="Its places in the games Kiming follows">
            {cup.line.results.map((r) => (
              <span key={r.step} className="bx-og-chip" data-k={r.place === 1 ? "won" : undefined}>
                {atlas.discipline(r.game).short}{" "}
                {r.to > r.place ? `${ordinal(r.place)}–${ordinal(r.to)}` : ordinal(r.place)}
              </span>
            ))}
          </span>
        ) : null}
        <ChevronRight size={18} aria-hidden className="bx-og-chev" />
      </Link>
    </>
  );
}

/**
 * Follow the organisation: every one of its teams, in every game. A follow of the organisation
 * itself reaches only teams that point to it, and most do not, so the teams are followed one by
 * one; an earlier follow of the organisation counts and is let go with them.
 */
function OrgFollow({ org, teams }: { org: Org; teams: Team[] }) {
  const atlas = useAtlas();
  const toggle = useToggleFollow();
  const follows = atlas.world.follows;
  const has = (f: Follow) => follows.some((x) => x.kind === f.kind && x.id === f.id);
  const whole: Follow = { kind: "organization", id: org.id };
  const each: Follow[] = teams.map((t) => ({ kind: "team", id: t.id }));
  const on = has(whole) || (each.length > 0 && each.every(has));
  if (!each.length && !has(whole)) return null;
  return (
    <button
      type="button"
      className="bx-btn bx-pp-follow"
      data-k="quiet"
      aria-pressed={on}
      aria-label={on ? `Stop following ${org.name}` : `Follow ${org.name} in every game`}
      onClick={() => {
        if (on) for (const f of [whole, ...each].filter(has)) toggle(f);
        else for (const f of each.filter((f) => !has(f))) toggle(f);
      }}
    >
      <Star size={17} aria-hidden />
      <span className="bx-pp-fl">{on ? "Following" : "Follow"}</span>
    </button>
  );
}

export function OrgPage({ orgId }: { orgId: string }) {
  const own = useBoard();
  const { atlas, org, teams, loading } = useOrgWorld(own.atlas, orgId);
  const board: Board = { ...own, atlas };
  const { ratings, places } = useRatingsOf(useMemo(() => teams.map((t) => t.id), [teams]));
  const cups = useCups(board, org);
  const [all, setAll] = useFold("results");
  useVisit("organization", orgId, !!org);
  if (!org) {
    if (loading || own.loading) return <Waiting inner at="org" />;
    return (
      <>
        <Back />
        <Problem title="This organisation could not be found.">
          It may have been removed, or the link is wrong.
        </Problem>
      </>
    );
  }
  const side = orgSide(atlas, org, teams);
  const matches = teams.flatMap((t) => atlas.matchesFor(t.id));
  const byTime = (x: Match, y: Match) => x.scheduledAt.localeCompare(y.scheduledAt);
  const live = matches.filter((m) => m.status === "live").sort(byTime);
  // Two of each team, so that one league's fixtures do not fill the list.
  const count = new Map<string, number>();
  const coming = matches.filter((m) => m.status === "scheduled").sort(byTime);
  // Where the viewer hides who came through, a match one of the teams may be in now.
  const open = teams
    .map((t) => ({ team: t.id, match: mayPlay(atlas, t.id) }))
    .find((x) => x.match?.status === "live");
  const front = live[0] ?? open?.match ?? coming[0];
  const next = coming
    .filter((m) => m.id !== front?.id)
    .filter((m) => {
      const team = m.sides.find((s) => teams.some((t) => t.id === s.competitorId))?.competitorId;
      const n = (count.get(team ?? "") ?? 0) + 1;
      count.set(team ?? "", n);
      return n <= 2;
    });
  const done = matches
    .filter((m) => m.status === "finished")
    .sort(byTime)
    .reverse();
  const subject =
    front?.sides.find((s) => teams.some((t) => t.id === s.competitorId))?.competitorId ??
    (front === open?.match ? open?.team : undefined);
  const shownOnTop = subject ? front?.id : undefined;
  const games = [...new Set(teams.map((t) => atlas.discipline(t.discipline).name))];
  if (signedTo(atlas, org).length && !games.includes(atlas.discipline("chess").name))
    games.push(atlas.discipline("chess").name);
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
              <h1>{org.name}</h1>
              <p>{games.length ? games.join(", ") : "Organisation"}</p>
            </div>
            <div className="bx-eh-acts">
              <OrgFollow org={org} teams={teams} />
              <CompareLink a={org.id} org />
            </div>
          </div>
          {front && subject ? (
            <NowStrip match={front} board={board} subject={subject} game />
          ) : null}
        </div>
      </TopCard>

      {teams.length ? (
        <>
          <h2 className="bx-h2">{teams.length === 1 ? "Team" : "Teams"}</h2>
          <div className="bx-og-teams">
            {teams.map((t) => (
              <TeamCard
                key={t.id}
                team={t}
                board={board}
                // A result kept back hides the rating, not the place, as on the team's page.
                at={ratings.get(t.id)?.rank ?? places.get(t.id)}
              />
            ))}
          </div>
        </>
      ) : loading ? (
        <WaitingList count={2} />
      ) : null}

      <div className="bx-cols2">
        <div>
          {/* The match on the top card is not listed again under it. */}
          {[...live, ...next].some((m) => m.id !== shownOnTop) ? (
            <>
              <h2 className="bx-h2">
                {live.some((m) => m.id !== shownOnTop) ? "On now and next" : "Next"}
              </h2>
              <div className="bx-rows">
                {[...live, ...next]
                  .filter((m) => m.id !== shownOnTop)
                  .slice(0, 6)
                  .map((m) => (
                    <MatchRow
                      key={m.id}
                      match={m}
                      board={board}
                      day
                      mark={false}
                      subject={
                        m.sides.find((x) => teams.some((t) => t.id === x.competitorId))
                          ?.competitorId ?? undefined
                      }
                    />
                  ))}
              </div>
            </>
          ) : null}
          {done.length ? (
            <>
              <h2 className="bx-h2">
                Results
                {done.length > 6 ? (
                  <More open={all} count={done.length} onClick={() => setAll(!all)} />
                ) : null}
              </h2>
              <div className="bx-rows">
                {(all ? done : done.slice(0, 6)).map((m) => (
                  <MatchRow
                    key={m.id}
                    match={m}
                    board={board}
                    day
                    mark={false}
                    subject={
                      m.sides.find((x) => teams.some((t) => t.id === x.competitorId))
                        ?.competitorId ?? undefined
                    }
                  />
                ))}
              </div>
            </>
          ) : null}
        </div>
        <div>
          <LineUps board={board} teams={teams} org={org} />
          {cups.map((c) => (
            <CupCard key={c.season} cup={c} board={board} />
          ))}
        </div>
      </div>
    </>
  );
}
