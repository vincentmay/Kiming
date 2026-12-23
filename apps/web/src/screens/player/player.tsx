import "./player.css";

import { ArrowUpRight, ChevronRight } from "lucide-react";
import { type CareerEvent, type Match, ordinal, playerTotals, type Stint } from "@bearing/domain";
import { CLUB_ORGS, orgOfPlayer } from "@bearing/domain/seasons";
import { useLeagueCareer } from "~/data/careers";
import { useFidePlayer, useFideTop } from "~/data/fide";
import { usePerformance } from "~/data/performance";
import { useCareer, useTeamHistory } from "~/data/rosters";
import { Back } from "~/parts/back";
import { CompareLink } from "~/parts/compare-link";
import { FollowButton } from "~/parts/follow/button";
import { Go } from "~/parts/go";
import { Role } from "~/parts/marks/champion";
import { Disc } from "~/parts/marks/disc";
import { countryFact, Facts } from "~/parts/people/facts";
import { Figures } from "~/parts/people/figures";
import { NowStrip } from "~/parts/people/now-strip";
import { PersonRow } from "~/parts/people/person-row";
import { ChessIdle } from "~/parts/ratings/marks";
import { EventResults } from "~/parts/record/event-results";
import { contractChip, SquadMoveRow, wikiPage } from "~/parts/roster/squad";
import { useFold } from "~/ui/kept";
import { More } from "~/ui/more";
import { Problem } from "~/ui/problem";
import { CardSky } from "~/ui/sky/sky";
import { TopCard } from "~/ui/sky/top-card";
import { Waiting } from "~/ui/waiting";
import { useWide } from "~/ui/wide";
import { useBoard } from "~/view/board";
import { FORM_FROM, formOf } from "~/view/form";
import { lineupOf, peopleOf, withStintDates } from "~/view/lineup";
import { nearest, scoreLine } from "~/view/live";
import { eventsOf, points } from "~/view/past-events";
import { rankingLabel, rankOf } from "~/view/ranking/systems";
import { fieldPlace } from "~/view/match";
import { memberOf, plainName, sideOf, type SideView } from "~/view/side";
import { sinceOf, sinceWords } from "~/view/since";
import { startDay, startUnknown } from "~/view/tenure";
import { withheldOf } from "~/viewer/hidden-scores";
import { useVisit } from "~/viewer/visit";
import { CareerSeasons, TeamBefore } from "./career";
import { careerSeasons, leftOn, withLeaves } from "./career-seasons";
import { Pool } from "./champion-pool";
import { ChessHistory } from "./chess-history";
import { ChessRatings, useRatingStrip } from "./chess-ratings";
import { ArchiveOnly, Listed, useShown } from "./elsewhere";
import { ageFact, Face } from "./facts";
import { FiguresHead, ownFigures, OwnRow } from "./figures";
import { OneMatch } from "./match-run";
import { PerformanceBlock } from "./performance";
import { Stretches } from "./stretches";
import { DAY, isoDay } from "@bearing/domain/days";

const TIERS = ["S", "A", "B", "C", "D"];

export function PlayerPage({ playerId }: { playerId: string }) {
  const board = useBoard(playerId, { side: playerId });
  const { atlas, now } = board;
  const wide = useWide();
  const player = atlas.player(playerId);
  const career = useCareer(atlas, player?.id);
  // A League player's whole career, where the store has it from Leaguepedia.
  const league = withLeaves(
    useLeagueCareer(atlas, player?.id, player?.discipline).career,
    career.places,
  );
  // The team they are in: the events' own source lists a guest for a day as well, so where the
  // squads are kept (League) those decide.
  const listed = player && atlas.world.stints.find((s) => s.playerId === player.id && !s.to);
  const squadPlace = career.places.find((p) => p.member);
  const home = squadPlace?.team ?? listed?.teamId;
  const { squad: homeSquad, atlas: homeAtlas } = useTeamHistory(
    atlas,
    player?.discipline === "lol" ? home : undefined,
  );
  // League and Dota 2: how they played over the last 12 months, by role (PLAYER-RATINGS.md §7.2).
  const perf = usePerformance(atlas, player);
  const [everyMatch, setEveryMatch] = useFold("matches");
  // FIDE's own classical rating and place: an event says only the rating it is played on.
  const fide = useFidePlayer(player?.discipline === "chess" ? playerId : "");
  const strip = useRatingStrip(player?.discipline === "chess" ? playerId : "", now);
  const top = useFideTop(player?.discipline === "chess");
  const pictured = useShown(player?.imageCredit ? player.image : undefined);
  useVisit("player", playerId, !!player);
  // One from before the weeks the screens read at once arrives a moment after the page.
  if (!player && board.loading) return <Waiting inner at="player" />;
  if (!player && playerId.startsWith("fide-")) return <Listed id={playerId} />;
  // Someone the archive of chess games knows by name alone, or a great player of the past.
  if (!player && (playerId.startsWith("name-") || playerId.startsWith("wd-")))
    return <ArchiveOnly id={playerId} />;
  if (!player) {
    return (
      <>
        <Back />
        <Problem title="This player could not be found.">
          They may have been removed, or the link is wrong.
        </Problem>
      </>
    );
  }
  const stint: Stint | undefined =
    squadPlace?.member && listed?.teamId !== squadPlace.team
      ? {
          id: `squad-${squadPlace.member.page}`,
          playerId: player.id,
          teamId: squadPlace.team,
          role: squadPlace.member.role ?? "",
          ...(squadPlace.member.since && {
            from: squadPlace.member.since,
            fromBy: "leaguepedia" as const,
          }),
        }
      : listed;
  const team = stint ? (atlas.team(stint.teamId) ?? homeAtlas.team(stint.teamId)) : undefined;
  // A player in a team, or signed to an organisation, wears its colour with their own beside
  // it; someone who plays for nobody wears their own pair.
  const side: SideView = {
    ...memberOf(atlas, player.id, team?.id),
    name: player.handle,
    short: player.handle.slice(0, 2).toUpperCase(),
  };
  // The second light of the top card: the player's own colour beside their house's, or the
  // second of their own pair.
  const second = side.own !== side.color ? side.own : atlas.signature(player).secondary;
  const teamSide = team ? sideOf(atlas, team.id) : undefined;
  const discipline = atlas.discipline(player.discipline);
  const unit = discipline.unit.many.toLowerCase();
  const own = atlas.matchesFor(player.id);
  const matches = team ? atlas.matchesFor(team.id) : own;
  const subject = team?.id ?? player.id;
  const totals = playerTotals(matches, player.id);
  const form = formOf(matches, player.id, unit);
  // While the viewer keeps results of the player's teams back, a career event that reaches into
  // the time of the first match kept back tells nothing of how it went. Where no such match is
  // at hand, this year's events are kept back.
  const withheld = withheldOf(atlas);
  const keptSince = (id: string) =>
    atlas
      .matchesFor(id)
      .filter((m) => m.veiled)
      .reduce<string | undefined>(
        (x, m) => (!x || m.scheduledAt < x ? m.scheduledAt.slice(0, 10) : x),
        undefined,
      );
  const kept = (e: CareerEvent) => {
    const ids = [e.team, player.id].filter((id): id is string => !!id && withheld.has(id));
    if (!ids.length) return false;
    const since = ids
      .map(keptSince)
      .filter((d): d is string => !!d)
      .sort()[0];
    const end = e.last ?? e.first ?? `${e.year}-12-31`;
    return since ? end >= since : e.year >= String(new Date(now).getUTCFullYear());
  };
  // In a field of many, a race the player is already out of is over for them, whoever still
  // drives: it is a result with their place, not something they are playing now. And of two
  // things under way at once the bigger event is the one in front.
  const out = (m: Match) => {
    const view = m.sides.length > 2 ? board.view(m) : undefined;
    return view?.race === "knockout" && !!fieldPlace(view, player.id);
  };
  const tier = (m: Match) => {
    const at = TIERS.indexOf(atlas.tournamentOf(m).tier);
    return at < 0 ? TIERS.length : at;
  };
  const live = matches
    .filter((m) => m.status === "live" && !out(m))
    .sort((a, b) => tier(a) - tier(b));
  const next = matches.filter((m) => m.status === "scheduled").slice(0, 3);
  // Leaguepedia's career dates the join of the stretch going on, renames and all (T1 since SK
  // Telecom T1). The team's matches from before it are not the player's.
  const joined = team
    ? league?.spans.find((s) => !s.to && s.from && (s.team === team.id || s.current))?.from
    : undefined;
  const came = joined ?? (stint?.fromBy === "leaguepedia" ? stint.from : undefined);
  const done = matches
    .filter((m) => !came || m.scheduledAt.slice(0, 10) >= came)
    .filter((m) => m.status === "finished" || (m.status === "live" && out(m)))
    .reverse();
  // The team's people in the order of its own page: the line-up by position, then the
  // substitutes, then the staff.
  const squad = team ? lineupOf(peopleOf(homeAtlas, team.id, homeSquad), matches) : undefined;
  const mates = squad
    ? [...squad.playing, ...squad.bench, ...squad.staff].filter((r) => r.player.id !== player.id)
    : [];
  // The events of someone who plays alone are their own; a team's are on the team's page.
  const events = team ? [] : eventsOf(board, subject, player.discipline, matches);
  // A League stretch the records show only from their first day begins where Leaguepedia dates
  // the join, as on the team's page.
  const tenures = withStintDates(career.tenures, stint ? [stint] : [], player.discipline).map(
    (t) => {
      const to = t.to || t.team === team?.id ? undefined : leftOn(career.places, t.team);
      return to && to > (startDay(t) ?? "") ? { ...t, to } : t;
    },
  );
  // A race still run, with the player placed in it so far, is in front too: it is what is on.
  const front =
    live[0] ?? done.find((m) => m.status === "live") ?? nearest(homeAtlas, subject, next[0]);
  const classical = fide.player?.ratings.find((r) => r.label === "Classical")?.value;
  const rank =
    rankOf(atlas, player.discipline, player.id) ??
    top?.standard.find((p) => p.id === player.id)?.rank;
  const role = stint?.role || player.role;
  // Since when the player is in the team, as far as it is known.
  const tenure = team ? tenures.find((t) => t.team === team.id && !t.to) : undefined;
  // Where the career dates no join, the line-up and the roster history say what they know.
  const since = joined
    ? sinceWords(joined)
    : stint
      ? sinceOf(
          stint,
          player.discipline,
          tenure,
          !!tenure &&
            startUnknown(
              tenure,
              tenures.some(
                (o) => o.team !== tenure.team && !!o.to && o.to <= (startDay(tenure) ?? ""),
              ),
            ),
        )
      : undefined;
  // How their contract with the team stands, and what has been announced of them lately, as
  // Leaguepedia has it (League only).
  const place = team ? career.places.find((p) => p.team === team.id) : undefined;
  const contract = place?.member ? contractChip(place.member, now) : undefined;
  const lately = isoDay(now - 120 * DAY);
  const news = career.places
    .flatMap((p) => p.moves.map((m) => ({ ...m, team: p.team })))
    .filter((m) => m.date >= lately)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 4);
  // For someone who plays alone: how they stand in what they are playing now. A long match of
  // many games is told by its score; an event of rounds by the points so far.
  const current = team ? undefined : (front ?? own.at(-1));
  const long = current && current.bestOf > 2 && current.sides.length === 2;
  const me = current ? current.sides.findIndex((s) => s.competitorId === player.id) : -1;
  const event = current ? atlas.tournamentOf(current) : undefined;
  const played = current
    ? own.filter((m) => m.tournamentId === current.tournamentId && m.status === "finished")
    : [];
  // Points of only some of the games would read as the whole: with one hidden, none are told.
  const run = played.some((m) => m.veiled) ? [] : played;
  // In a field of many (a Trackmania cup) it is the place, or that they still race.
  const fieldView = current && current.sides.length > 2 ? board.view(current) : undefined;
  const placed = fieldView ? fieldPlace(fieldView, player.id) : undefined;
  // While it is raced: the place as it stands, of how many.
  const at = fieldView?.live
    ? fieldView.standings.findIndex((s) => s.side.id === player.id) + 1
    : 0;
  const standing = fieldView
    ? placed || fieldView.live
      ? {
          value: placed
            ? ordinal(placed)
            : at && !fieldView.veiled
              ? // In a knockout nobody still in has a place yet.
                fieldView.race === "knockout"
                ? "Still in"
                : ordinal(at)
              : "Racing",
          label: fieldView.live
            ? fieldView.race === "knockout" && at && !placed && !fieldView.veiled
              ? `Of ${current!.sides.length - (current!.ranking?.length ?? 0)} left, ${fieldView.where}`
              : `Of ${fieldView.standings.length} now, ${fieldView.where}`
            : // Which cup and when: a place alone names neither.
              `${event?.short || event?.name || fieldView.where}, ${board.times.date(current!.scheduledAt).replace(/^\S+ /, "")}`,
        }
      : undefined
    : current && long && !current.veiled
      ? {
          value: (me
            ? scoreLine(current).split("–").reverse()
            : scoreLine(current).split("–")
          ).join("–"),
          label: `Against ${plainName(atlas, current.sides[1 - Math.max(0, me)]?.competitorId)}`,
        }
      : run.length && event
        ? { value: `${points(run, player.id)}/${run.length}`, label: `In ${event.short}` }
        : undefined;
  const rocket = totals?.goals !== undefined;
  // Over how many maps or games the figures are counted, said with the first of them.
  const over = totals ? `${totals.games} ${totals.games === 1 ? discipline.unit.one : unit}` : "";
  // They are counted from the first match at hand that says what the player did, not all time.
  const counted = matches.find((m) =>
    m.games.some((g) => g.lines?.some((l) => l.playerId === player.id)),
  );
  const from = counted ? `since ${board.times.date(counted.scheduledAt).replace(/^\S+ /, "")}` : "";
  const each = (n: number) => (n / Math.max(1, totals?.games ?? 1)).toFixed(1);
  // League and Dota 2 never lead with one number (P2): what was counted, each named.
  const plain = player.discipline === "lol" || player.discipline === "dota2";
  // Leaguepedia counts the whole year; the matches at hand are often one series.
  const season = league
    ? careerSeasons(league.events, kept).find(
        (s) => s.year === String(new Date(now).getUTCFullYear()) && s.games >= 5,
      )
    : undefined;
  const figs = [
    // FIDE's ratings have their own strip right under the card, where there is more than one.
    ...(strip
      ? []
      : classical !== undefined
        ? [{ value: classical, label: "FIDE classical rating" }]
        : player.rating && !fide.waiting
          ? [{ value: player.rating.value, label: `${player.rating.system} rating` }]
          : []),
    ...(rank
      ? [
          {
            value: `#${rank}`,
            // A chess place is a place by the rating beside it, and says whose.
            label:
              player.discipline === "chess"
                ? "FIDE classical ranking"
                : rankingLabel(atlas, player.discipline),
            to: { discipline: player.discipline, at: player.id },
          },
        ]
      : []),
    ...(standing ? [standing] : []),
    ...(!season && totals && totals.games < FORM_FROM
      ? // A few games add up to nothing. The year's count is on record for some.
        perf
        ? [{ value: perf.maps, label: "Games in 12 months" }]
        : []
      : season
        ? [
            { value: season.games, label: `Games in ${season.year}` },
            { value: `${Math.round((100 * season.wins) / season.games)}%`, label: "Won" },
            ...(season.kda !== undefined ? [{ value: season.kda.toFixed(1), label: "KDA" }] : []),
          ]
        : totals && rocket
          ? [
              { value: totals.goals!, label: `Goals in ${over} ${from}` },
              { value: totals.saves!, label: "Saves" },
              { value: totals.score!, label: `Score a ${discipline.unit.one}` },
            ]
          : totals?.rating !== undefined
            ? [
                { value: totals.rating.toFixed(2), label: "Map rating, 1.00 is average" },
                { value: each(totals.kills), label: `Kills a ${discipline.unit.one}, ${from}` },
                { value: each(totals.deaths), label: `Deaths a ${discipline.unit.one}` },
                ...(totals.adr !== undefined
                  ? [{ value: Math.round(totals.adr), label: "Damage a round" }]
                  : []),
              ]
            : totals
              ? [
                  ...(plain || !form
                    ? []
                    : [{ value: form.value, label: `KDA over ${over} ${from}` }]),
                  { value: totals.kills, label: plain ? `Kills in ${over} ${from}` : "Kills" },
                  { value: totals.deaths, label: "Deaths" },
                  ...(plain
                    ? [
                        { value: totals.assists, label: "Assists" },
                        {
                          value: (
                            (totals.kills + totals.assists) /
                            Math.max(1, totals.deaths)
                          ).toFixed(1),
                          label: "KDA",
                        },
                      ]
                    : []),
                ]
              : []),
  ];
  const follow = (
    <>
      <FollowButton follow={{ kind: "player", id: player.id }} name={player.handle} />
      <CompareLink a={player.id} />
    </>
  );
  // What comes after the match on the card, for someone who plays alone: the card already has
  // the first, and a team's matches are on the team's page.
  const later = team ? [] : [...live, ...next].filter((m) => m.id !== front?.id);
  const coming = later.length ? (
    <>
      <h2 className="bx-h2">
        {later.some((m) => m.status === "live") ? "Also on now" : "After that"}
      </h2>
      <div className="bx-panel bx-pl-rows">
        {later.map((m) => (
          <OwnRow key={m.id} board={board} match={m} player={player} subject={subject} />
        ))}
      </div>
    </>
  ) : null;
  // How the player's contract with the team stands is a fact of theirs, on the card.
  const chess = player.discipline === "chess";
  // What stands in a second column for someone who plays alone.
  const beside = !!coming;
  const org = chess ? orgOfPlayer(player) : undefined;
  const club = org
    ? (atlas.world.organizations.find((o) => o.id === org) ?? CLUB_ORGS.find((o) => o.id === org))
    : undefined;

  return (
    <>
      <Back />
      <TopCard className="bx-stage" data-live={live.length ? "" : undefined}>
        <CardSky />
        <div className="bx-ent-in">
          <div className="bx-eh">
            <Face side={side} second={second} />
            <div>
              <h1>{player.handle}</h1>
              {player.name || player.title ? (
                <p className="bx-pp-real">
                  {player.title ? <span className="bx-pp-badge">{player.title}</span> : null}
                  {player.name}
                </p>
              ) : null}
              <Facts
                facts={[
                  { label: "Game", value: discipline.name },
                  countryFact(player.country),
                  ageFact(player.born, now),
                  !!role && { label: "Role", value: <Role role={role} /> },
                  !!contract && { label: "Contract", value: contract.text },
                ]}
              />
              {club ? (
                // The organisation a chess player has signed with: said as that, and the way to it.
                <Go to={{ kind: "organization", id: club.id }} className="bx-pp-team bx-pl-club">
                  <i aria-hidden style={{ background: club.colors.primary }} />
                  <span>Plays for</span>
                  <b>{club.name}</b>
                  <ChevronRight size={15} aria-hidden />
                </Go>
              ) : null}
              {player.discipline === "chess" ? <ChessIdle pid={player.id} /> : null}
              {team && teamSide ? (
                <Go to={{ kind: "team", id: team.id }} className="bx-pp-team">
                  <Disc side={teamSide} size={24} />
                  <b>{teamSide.name}</b>
                  {since ? <span>{since}</span> : null}
                  <ChevronRight size={15} aria-hidden />
                </Go>
              ) : null}
            </div>
            <Figures figs={figs.slice(0, 3)} />
            <div className="bx-eh-acts">{follow}</div>
          </div>
          {front ? (
            <NowStrip match={front} board={board} subject={subject} />
          ) : (
            <p className="bx-enow-none">No match scheduled</p>
          )}
        </div>
      </TopCard>

      {chess ? <ChessRatings id={player.id} now={now} /> : null}

      <div className={team || (wide && beside) ? "bx-cols2" : undefined}>
        <div>
          {/* On a phone, what is coming stands before the run and the results. */}
          {!team && !wide ? coming : null}
          {team ? null : <OneMatch board={board} player={player} own={own} />}
          {!team ? (
            <EventResults
              board={board}
              lines={events}
              done={done}
              subject={player.id}
              two={wide && !beside}
            />
          ) : null}
          {!team && !events.length && !done.length && !coming ? (
            <p className="bx-quiet">
              No event with {player.handle} on Kiming in the last weeks. Follow them, and their next
              one shows up here.
            </p>
          ) : null}
          {team && done.length ? (
            <>
              <h2 className="bx-h2">
                {done
                  .slice(0, 6)
                  .some((m) =>
                    m.games.some((g) => g.lines?.some((l) => l.playerId === player.id)),
                  ) ? (
                  <>
                    {player.handle}'s figures
                    {done.length > 1 ? <small>Match by match</small> : null}
                  </>
                ) : (
                  // No source says what each player did: they are the team's results.
                  `${team.name}'s results`
                )}
                {done.length > 6 ? (
                  <More
                    open={everyMatch}
                    count={done.length}
                    onClick={() => setEveryMatch(!everyMatch)}
                  />
                ) : null}
              </h2>
              <div
                className="bx-panel bx-pl-rows"
                // Columns are for figures: without any, the results stand at the right edge.
                data-table={
                  done.some((m) => ownFigures(m, player.id, undefined).length) ? "" : undefined
                }
                data-champs={player.discipline === "lol" ? "" : undefined}
              >
                <FiguresHead matches={done.slice(0, 6)} playerId={player.id} />
                {(everyMatch ? done : done.slice(0, 6)).map((m) => (
                  <OwnRow key={m.id} board={board} match={m} player={player} subject={subject} />
                ))}
              </div>
            </>
          ) : null}
          {perf ? <PerformanceBlock perf={perf} /> : null}
          {league ? (
            <CareerSeasons career={league} kept={kept} />
          ) : (
            <Stretches atlas={career.atlas} tenures={tenures} />
          )}
          {/* One or two matches of the last weeks say little: the team's own, since they joined. */}
          {team && done.length < 4 ? (
            <TeamBefore
              board={board}
              team={team}
              since={stint?.from}
              hide={withheld.has(team.id)}
            />
          ) : null}
        </div>
        <div>
          {news.length ? (
            // What Leaguepedia has announced of the player lately: a move to another team, a
            // leave, an extension. It may run ahead of the team the events still list them in.
            <>
              <h2 className="bx-h2">
                Announced
                <a
                  href={wikiPage(news[0]!.page)}
                  target="_blank"
                  rel="noreferrer"
                  className="bx-sq-src"
                >
                  Leaguepedia
                  <ArrowUpRight size={14} aria-hidden />
                </a>
              </h2>
              <div className="bx-panel bx-sq">
                {news.map((m) => (
                  <SquadMoveRow
                    key={m.id}
                    move={m}
                    atlas={career.atlas}
                    team={m.team}
                    now={now}
                    showTeam
                  />
                ))}
              </div>
            </>
          ) : null}
          {team && player.discipline === "lol" ? (
            <Pool handle={player.handle} team={team.name} teamId={team.id} board={board} />
          ) : null}
          {mates.length ? (
            <>
              <h2 className="bx-h2">Team-mates</h2>
              <div className="bx-panel">
                {mates.map(({ player: mate, stint: theirs }) => (
                  <PersonRow
                    key={mate.id}
                    atlas={homeAtlas}
                    player={mate}
                    stint={theirs}
                    form={formOf(matches, mate.id, unit)}
                  />
                ))}
              </div>
            </>
          ) : null}
          {!team && wide ? coming : null}
        </div>
      </div>
      {player.discipline === "chess" ? <ChessHistory pid={player.id} name={player.name} /> : null}
      {player.imageCredit && pictured ? (
        <p className="bx-pp-src">Picture: {player.imageCredit.replace(/\s*<[^>]*>/g, "")}</p>
      ) : null}
    </>
  );
}
