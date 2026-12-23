import {
  type Atlas,
  type Follow,
  type Match,
  type Player,
  type Squad,
  type Stint,
  type Team,
  type Tenure,
  countryName,
  playerTotals,
} from "@bearing/domain";
import { Link } from "@tanstack/react-router";
import { ChevronRight, EyeOff, Play, Star } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { useHistory } from "~/data/meetings";
import { rawOf, withheldOf } from "~/viewer/hidden-scores";
import { teamSizeOf } from "@bearing/domain/predict";
import { isRated, isStrength, useRatingsOf, useSeasonRating } from "~/data/ratings";
import { useSampleSeason } from "~/data/rating-history";
import { KimingRating, TableMark } from "~/parts/ratings/strength";
import { ShowResults } from "~/screens/event/event";
import { rankingLabel } from "~/view/ranking-systems";
import { useTeamHistory } from "~/data/rosters";
import { didWin, nearest, scoreLine } from "~/view/live";
import { useAtlas, useFollow } from "~/data/world/atlas";
import { type Board, useBoard, useWide } from "~/view/board";
import { CompareLink } from "~/screens/compare/compare";
import { ShowTeams, StateTag } from "~/parts/front/front";
import { Back, Go, useVisit } from "~/parts/links";
import type { Dot } from "~/view/dots";
import { memberOf, sideOf, type SideView } from "~/view/side";
import {
  SquadSection,
  TeamMoves,
  WhoPlayedWhen,
  joinDated,
  spellStart,
  startDay,
  unknownStarts,
} from "~/parts/roster/roster";
import { orgIdOfTeam, useOrgWorld } from "~/view/orgs";
import { MatchRow } from "~/parts/rows/match-row";
import { useCarried } from "~/screens/ranking/ranking";
import { SeasonStrip } from "~/screens/season/season";
import { YearByYear } from "./years";
import { EventResults, eventsOf } from "~/parts/record/record";
import { CardSky, light } from "~/ui/sky/sky";
import { broadcastOf, platformOf } from "~/parts/streams/streams";
import { Disc } from "~/parts/marks/disc";
import { Dots } from "~/parts/score/dots";
import { Flag } from "~/parts/marks/flag";
import { Later, revealed } from "~/parts/score/score";
import { fact, Meta } from "~/ui/facts";
import { Problem } from "~/ui/problem";
import { positionOf, Role } from "~/parts/marks/champion";
import { TopCard } from "~/ui/sky/top-card";
import { Waiting } from "~/ui/waiting";

/** Follow or stop, in words, on a top card. Followed through the organisation: shown, not changed. */
export function FollowButton({ follow, name }: { follow: Follow; name: string }) {
  const atlas = useAtlas();
  const [direct, toggle] = useFollow(follow);
  const inherited = !direct && follow.kind === "team" && atlas.followsOrgOf(follow.id);
  const on = direct || inherited;
  const says = inherited
    ? `${name} is followed through its organisation`
    : on
      ? `Stop following ${name}`
      : `Follow ${name}`;
  return (
    <button
      type="button"
      className="bx-btn bx-pp-follow"
      data-k="quiet"
      aria-pressed={on}
      aria-label={says}
      title={inherited ? says : undefined}
      disabled={inherited}
      onClick={toggle}
    >
      <Star size={17} aria-hidden />
      <span className="bx-pp-fl">{on ? "Following" : "Follow"}</span>
    </button>
  );
}

/**
 * The large figures on a top card. A place in a ranking leads to the ranking: Kiming's rating
 * opens on Kiming's table where the game has another.
 */
export function Figures({
  figs,
}: {
  figs: {
    value: ReactNode;
    label: string;
    /** The ranking the place is in, opened at the row of `at`. */
    to?: { discipline: string; kiming?: boolean; at?: string };
    /** A state under the label, as a chip (`TableMark`); `dim` greys the figure with it. */
    mark?: ReactNode;
    dim?: boolean;
  }[];
}) {
  if (!figs.length) return null;
  return (
    <div className="bx-figs">
      {figs.map((f) =>
        f.to ? (
          <Link
            key={f.label}
            to="/ranking/$discipline"
            params={{ discipline: f.to.discipline }}
            search={{ by: f.to.kiming ? "kiming" : "official", ...(f.to.at && { at: f.to.at }) }}
            className="bx-fig-go"
            data-dim={f.dim ? "" : undefined}
          >
            <b>{f.value}</b>
            <span>
              {/* The chevron keeps to the label's last word, however the label wraps. */}
              {f.label.slice(0, f.label.lastIndexOf(" ") + 1)}
              <em className="bx-fig-end">
                {f.label.slice(f.label.lastIndexOf(" ") + 1)}
                <ChevronRight size={13} aria-hidden />
              </em>
            </span>
            {f.mark ? <i className="bx-fig-mark">{f.mark}</i> : null}
          </Link>
        ) : (
          <div key={f.label} data-dim={f.dim ? "" : undefined}>
            <b>{f.value}</b>
            <span>{f.label}</span>
            {f.mark ? <i className="bx-fig-mark">{f.mark}</i> : null}
          </div>
        ),
      )}
    </div>
  );
}

/**
 * What the team or player is playing now, or next: one strip of glass in the top card, with the
 * opponent, where in the event, the score or the start. The strip itself is the way to the match;
 * the one button on it plays the broadcast.
 */
export function NowStrip({
  match,
  board,
  subject,
  game: says = false,
}: {
  match: Match;
  board: Board;
  /** Whose page this is: the other side is the opponent. */
  subject: string;
  /** Says which game it is, on the page of an organisation with teams in several. */
  game?: boolean;
}) {
  const view = board.view(match);
  const { times, now } = board;
  const live = match.status === "live";
  const found = match.sides.findIndex((s) => s.competitorId === subject);
  // Whether they came through to it is a result the viewer hides: they may be in it.
  const maybe = found < 0 && match.sides.some((s) => s.maybe?.includes(subject));
  const me = Math.max(0, found);
  const two = !view.solo && view.sides.length === 2;
  const opponent = two && !maybe ? view.sides[1 - me] : undefined;
  const turn = (pair: string[]) => (me ? [pair[1], pair[0]] : pair).join("–");
  const started = match.status !== "scheduled" || view.resumes;
  const series =
    two && started
      ? match.bestOf > 1
        ? turn(scoreLine(match).split("–"))
        : view.headline.length === 2
          ? turn(view.headline)
          : undefined
      : undefined;
  const game = live && match.bestOf > 1 ? view.game : undefined;
  const gameScore =
    game?.scores && game.scores.length === 2 ? turn(game.scores.map(String)) : undefined;
  const big: ReactNode = started ? (
    view.veiled ? (
      <Later id={match.id} />
    ) : (
      (series ?? view.headline.join(" "))
    )
  ) : (
    times.clock(match.scheduledAt)
  );
  const small = started
    ? game
      ? [game.label, gameScore].filter(Boolean).join(" ")
      : ""
    : times.day(match.scheduledAt, now);
  const stream = broadcastOf(match);
  const where = [
    says ? fact.tag(view.discipline.short) : "",
    fact.lead(view.event),
    two ? view.where : "",
    fact.bo(match.bestOf, view.discipline.id),
  ];
  return (
    <div className="bx-enow">
      {maybe ? (
        <span className="bx-tag" data-k="later">
          {live ? "May be playing" : "May play"}
        </span>
      ) : (
        <StateTag view={view} now={now} />
      )}
      {opponent ? (
        <span className="bx-pp-opp" {...light(opponent.color, 300, 0.6)}>
          <Disc side={opponent} size={30} />
        </span>
      ) : null}
      <Link to="/match/$matchId" params={{ matchId: match.id }} className="bx-enow-t bx-pp-nowt">
        <b>
          {opponent
            ? `Against ${opponent.name}`
            : maybe && two
              ? view.sides.map((s) => s.name).join(" vs ")
              : view.where}
        </b>
        <Meta facts={where} />
      </Link>
      {big ? (
        <div className="bx-enow-sc" {...revealed(match.id)}>
          {big}
          {small ? <small>{small}</small> : null}
        </div>
      ) : null}
      {maybe ? (
        <div className="bx-enow-acts">
          <ShowTeams id={match.id} />
        </div>
      ) : live && stream ? (
        <div className="bx-enow-acts">
          <a href={stream.url} target="_blank" rel="noreferrer" className="bx-btn" data-k="main">
            <Play size={15} data-fill="" aria-hidden />
            Watch on {platformOf(stream)}
          </a>
        </div>
      ) : null}
      <ChevronRight size={20} className="bx-enow-go" aria-hidden />
    </div>
  );
}

const MONTH_YEAR = new Intl.DateTimeFormat("en-GB", {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

/** A month, or a year alone where it is not this one: "Mar 2026", "2019". */
function monthOf(day: string): string {
  const year = day.slice(0, 4);
  return year === String(new Date().getUTCFullYear())
    ? MONTH_YEAR.format(new Date(`${day.slice(0, 10)}T12:00:00Z`))
    : year;
}

/** A join a source dates, in words: "since 2019", "since Mar 2026". */
export const sinceWords = (day: string) => `since ${monthOf(day)}`;

/**
 * Since when a player is in the team, as far as it is known. A join a source dates is said as
 * such ("since Feb 2019"); a first match is said as that ("first match Mar 2026"), never as a
 * join, and for a coach, who plays none, as the day they were there by at the latest. The line-up's own day says which it is (`fromBy`): Leaguepedia's join, or the
 * first match of the unbroken run in Valve's files; line-ups from before the field are League's
 * from the wiki and Counter-Strike's from Valve. Otherwise the roster history says it; a start
 * that is only where Kiming's records begin is not said at all.
 */
export function sinceOf(
  stint: Stint,
  game: string,
  tenure: Tenure | undefined,
  unknown: boolean,
  /** The first of the stretches that make one spell in the team (`spellStart`). */
  spell?: { first: Tenure; unknown: boolean },
): string | undefined {
  const seen = (day: string) =>
    `${/coach|manager|analyst/i.test(stint.role) ? "since at least" : "first match"} ${monthOf(day)}`;
  if (spell && spell.first !== tenure) {
    if (joinDated(spell.first)) return sinceWords(spell.first.from!);
    return spell.unknown ? undefined : seen(startDay(spell.first)!);
  }
  if (stint.from) {
    const by = stint.fromBy ?? (game === "lol" ? "leaguepedia" : game === "cs2" ? "valve" : "");
    // A squad whose team changed its name late in 2019 is dated from the new name on: earlier
    // than that the record does not reach.
    if (by === "leaguepedia")
      return sinceWords(stint.from) + (stint.from < "2020" ? " or earlier" : "");
    if (by === "valve") return seen(stint.from);
  }
  if (!tenure || tenure.to) return undefined;
  if (joinDated(tenure)) return sinceWords(tenure.from!);
  const first = startDay(tenure);
  if (!first || unknown) return undefined;
  return seen(first);
}

/** A player's form from the matches Kiming has: a rating where the game has one, else KDA. */
export interface Form {
  value: string;
  label: string;
  /** What it is worked out from, in words. */
  title: string;
  /** Too few games to go by yet: shown, but quieter. */
  provisional?: boolean;
}

/** Games or maps from which a player's own figures are worth a line. */
export const FORM_FROM = 10;

export function formOf(matches: Match[], playerId: string, unit: string): Form | undefined {
  const totals = playerTotals(matches, playerId);
  // Over a handful of games a figure says who they last met, not how they play.
  if (!totals || totals.games < FORM_FROM) return undefined;
  const over = `${totals.games} ${totals.games === 1 ? unit.replace(/s$/, "") : unit}`;
  if (totals.rating !== undefined)
    return {
      value: totals.rating.toFixed(2),
      label: `Rating, ${over}`,
      title: `Average rating over the ${over} Kiming has`,
    };
  // Rocket League's lines count demolitions as kills: no KDA to speak of.
  if (totals.goals !== undefined) return undefined;
  const kda = (totals.kills + totals.assists) / Math.max(1, totals.deaths);
  return {
    value: kda.toFixed(1),
    label: `KDA, ${over}`,
    title: `Kills and assists for each death over the ${over} Kiming has: ${totals.kills} kills, ${totals.deaths} deaths, ${totals.assists} assists`,
  };
}

/**
 * A person of the team as a row: face, name and real name, what they do and since when, and
 * their form where Kiming has their games.
 */
export function PersonRow({
  atlas,
  player,
  stint,
  since,
  form,
}: {
  atlas: Atlas;
  player: Player;
  stint: Stint;
  since?: string;
  form?: Form;
}) {
  const role = stint.role || player.role;
  const meta = role || since;
  return (
    <Go to={{ kind: "player", id: player.id }} className="bx-pp-li bx-pp-person">
      <Disc side={memberOf(atlas, player.id, stint.teamId)} size={34} />
      <span>
        <b>
          {player.handle}
          {meta && player.name ? <em>{player.name}</em> : null}
        </b>
        {meta ? (
          <span className="bx-pp-meta">
            {role ? <Role role={role} /> : null}
            {since ? <small>{since}</small> : null}
          </span>
        ) : (
          <span>{player.name || countryName(player.country)}</span>
        )}
      </span>
      {form ? (
        <span
          className="bx-pp-out bx-pp-form"
          title={form.title}
          data-p={form.provisional ? "" : undefined}
        >
          <b>{form.value}</b>
          <small>{form.label}</small>
        </span>
      ) : (
        <span />
      )}
    </Go>
  );
}

/** Maps on record from which the split by map is worth reading. */
const MAPS_ENOUGH = 15;

/** How the team has done on each map, game by game. */
function Maps({ all, team, side }: { all: Match[]; team: Team; side: SideView }) {
  const maps = new Map<string, Dot[]>();
  for (const m of all) {
    const index = m.sides.findIndex((s) => s.competitorId === team.id);
    for (const g of m.games) {
      if (g.status !== "finished" || typeof g.winner !== "number") continue;
      // "Map 2" is a position in a series, not a map: where the name is not known, say nothing.
      if (/^Map \d+$/.test(g.label)) continue;
      const list = maps.get(g.label) ?? [];
      list.push(g.winner === index ? { k: "won", side: 0, label: "Won" } : { k: "open" });
      maps.set(g.label, list);
    }
  }
  const rows = [...maps.entries()].sort((a, b) => b[1].length - a[1].length);
  const played = rows.reduce((n, [, dots]) => n + dots.length, 0);
  // A handful of maps says nothing about any one of them.
  if (played < MAPS_ENOUGH) return null;
  return (
    <>
      <h2 className="bx-h2">
        By map <small>Last {played} maps, the latest on the right</small>
      </h2>
      <div className="bx-panel">
        {rows.map(([map, dots]) => {
          const won = dots.filter((d) => d.k === "won").length;
          return (
            <div key={map} className="bx-pp-bm">
              <b>{map}</b>
              <Dots dots={dots} sides={[side]} size={11} fix />
              <span>
                {won}–{dots.length - won}
              </span>
            </div>
          );
        })}
      </div>
    </>
  );
}

export type Person = { stint: Stint; player: Player };
const POSITION_ORDER = ["top", "jungle", "mid", "bot", "support"];

/**
 * A team's people as they take the field: those who play, in the order of their positions;
 * those who wait behind them; and those who do not play at all. Where two hold one position,
 * the one with more games on record plays and the other waits.
 */
export function lineupOf(roster: Person[], matches: Match[]) {
  const staff = roster.filter((r) => /coach|manager|analyst/i.test(r.stint.role));
  const players = roster.filter((r) => !staff.includes(r));
  const games = new Map<string, number>();
  for (const m of matches)
    for (const g of m.games)
      for (const line of g.lines ?? [])
        if (line.playerId) games.set(line.playerId, (games.get(line.playerId) ?? 0) + 1);
  const at = (r: Person) => POSITION_ORDER.indexOf(positionOf(r.stint.role) ?? "");
  if (!players.some((r) => at(r) >= 0)) {
    // No positions to go by: more names than take the field, and whoever played the latest match
    // on record plays. Where no match says who did, nobody is called a substitute.
    const size = roster.length ? teamSizeOf(roster[0]!.player.discipline) : 0;
    const last = matches
      .filter((m) => m.status !== "scheduled")
      .map((m) => new Set(m.games.flatMap((g) => g.lines?.flatMap((l) => l.playerId ?? []) ?? [])))
      .map((ids) => players.filter((r) => ids.has(r.player.id)))
      .filter((on) => on.length === size)
      .at(-1);
    return players.length > size && last
      ? { playing: last, bench: players.filter((r) => !last.includes(r)), staff }
      : { playing: players, bench: [], staff };
  }
  const playing: Person[] = [];
  const bench: Person[] = [];
  for (const [index] of POSITION_ORDER.entries()) {
    const here = players
      .filter((r) => at(r) === index)
      .sort((x, y) => (games.get(y.player.id) ?? 0) - (games.get(x.player.id) ?? 0));
    playing.push(...here.slice(0, 1));
    bench.push(...here.slice(1));
  }
  // Someone whose position is not said is taken to play.
  playing.push(...players.filter((r) => at(r) < 0));
  return { playing, bench, staff };
}

/**
 * Who is in a team now. Where Leaguepedia keeps its squad (League), the squad decides: the
 * events' own source also lists whoever stood in for a day at an exhibition.
 */
export function peopleOf(atlas: Atlas, teamId: string, squad?: Squad | null): Person[] {
  const listed = atlas.roster(teamId);
  if (!squad) return listed;
  return squad.members.flatMap((m) => {
    const player = m.player ? atlas.player(m.player) : undefined;
    if (!player) return [];
    const had = listed.find((r) => r.player.id === player.id);
    const stint: Stint = {
      id: `squad-${m.page}`,
      playerId: player.id,
      teamId,
      role: m.role ?? "",
      ...(m.since && { from: m.since, fromBy: "leaguepedia" as const }),
    };
    return [{ player, stint: had ? { ...had.stint, role: m.role ?? had.stint.role } : stint }];
  });
}

/** Somebody the squad has, but not in its line-up: a substitute, someone inactive or on loan. */
export const onBench = (squad: Squad | null | undefined, id: string) =>
  !!squad?.members.some((m) => m.player === id && m.standing);

/** Where a team or player stands in its game's ranking, if it is in one. */
export function rankOf(atlas: Atlas, discipline: string, id: string): number | undefined {
  const entries = atlas.world.rankings.find((r) => r.discipline === discipline)?.entries ?? [];
  const at = entries.findIndex((e) => e.competitorId === id);
  return at < 0 ? undefined : (entries[at]!.rank ?? at + 1);
}

/** One fact of a top card: a value with its word under it, like the figures beside it. */
export interface Fact {
  label: string;
  value: ReactNode;
  /** A second side the fact turns to when pressed: an age, and the day of birth. */
  alt?: { label: string; value: ReactNode };
}

/** A fact with a second side, turned by a press. */
function TurningFact({ fact }: { fact: Fact & { alt: NonNullable<Fact["alt"]> } }) {
  const [turned, setTurned] = useState(false);
  const shown = turned ? fact.alt : fact;
  return (
    <button
      type="button"
      className="bx-pp-fact"
      aria-pressed={turned}
      title={`${fact.alt.label} ${typeof fact.alt.value === "string" ? fact.alt.value : ""}`}
      onClick={() => setTurned(!turned)}
    >
      <b>{shown.value}</b>
      <span>{shown.label}</span>
    </button>
  );
}

/** The facts of a top card as labelled pieces: two columns on a phone, a row where there is room. */
export function Facts({ facts }: { facts: (Fact | undefined | false)[] }) {
  const shown = facts.filter((f): f is Fact => !!f);
  if (!shown.length) return null;
  return (
    <div className="bx-pp-facts">
      {shown.map((f) =>
        f.alt ? (
          <TurningFact key={f.label} fact={f as Fact & { alt: NonNullable<Fact["alt"]> }} />
        ) : (
          <div key={f.label} className="bx-pp-fact">
            <b>{f.value}</b>
            <span>{f.label}</span>
          </div>
        ),
      )}
    </div>
  );
}

/** Where a team or player is from: the flag and the country's name. */
export function countryFact(country: string | undefined): Fact | undefined {
  const name = countryName(country);
  if (!name) return undefined;
  return {
    label: "Country",
    value: (
      <>
        <Flag country={country} />
        {name}
      </>
    ),
  };
}

/**
 * The stretches of a team's history as the page draws them. A League player's stretch that the
 * records only show from their first day may be older: where Leaguepedia dates the player's
 * join earlier (the line-up's `from`), the stretch begins there.
 */
export function withStintDates(tenures: Tenure[], stints: Stint[], game: string): Tenure[] {
  if (game !== "lol") return tenures;
  return tenures.map((t) => {
    const stint = stints.find(
      (s) => s.playerId === t.player && s.teamId === t.team && !s.to && s.from,
    );
    const start = startDay(t);
    if (t.to || !stint?.from || joinDated(t) || (start && stint.from >= start)) return t;
    if (stint.fromBy && stint.fromBy !== "leaguepedia") return t;
    return { ...t, from: stint.from, fromBy: "leaguepedia" };
  });
}

/**
 * The stretches without those the squad does not know. One still open of somebody who is not in
 * the squad ended the day the squad says they left; a guest for a day at an exhibition, whom it
 * never had, was not in the team.
 */
function membersOnly(tenures: Tenure[], squad: Squad | null): Tenure[] {
  if (!squad) return tenures;
  const here = new Set(squad.members.map((m) => m.player));
  return tenures.flatMap((t) => {
    if (t.to || here.has(t.player)) return [t];
    const left = squad.moves.find(
      (m) => m.player === t.player && (m.kind === "leave" || m.kind === "retire"),
    );
    return left ? [{ ...t, to: left.date }] : [];
  });
}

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
