import "./pages-people.css";
import "./pages-rank.css";
import {
  type Atlas,
  type DisciplineId,
  type Follow,
  type Match,
  type Player,
  type Stint,
  type Team,
  type Tenure,
  type Tournament,
  countryName,
  ordinal,
  playerForm,
  playerTotals,
  tournamentStatus,
} from "@bearing/domain";
import { Link } from "@tanstack/react-router";
import { ChevronRight, Play, Rows3, Star, Trophy } from "lucide-react";
import { type CSSProperties, type ReactNode, useMemo, useState } from "react";
import { useHistory } from "../lib/meetings";
import { withheldOf } from "../lib/later";
import { useRatings } from "../lib/ratings";
import { KimingRating } from "./strength";
import { rankingLabel } from "./systems";
import { useTeamHistory } from "../lib/rosters";
import { achievements, didWin, scoreLine } from "../lib/view";
import { useAtlas, useFollow } from "../lib/world";
import { type Board, useBoard } from "./board";
import { AddToCalendar, calendarPath } from "./calendar";
import { CompareLink } from "./compare";
import { StateTag } from "./front";
import { Back, Go, useVisit } from "./links";
import { type Dot, type SideView, fieldPlace, memberOf, sideOf, standIn } from "./model";
import {
  More,
  SquadSection,
  TeamMoves,
  WhoPlayedWhen,
  joinDated,
  startDay,
  toldBySquad,
  unknownStarts,
} from "./roster";
import { orgIdOfTeam, useOrgWorld } from "./orgs";
import { MatchRow } from "./rows";
import { SeasonStrip } from "./season";
import { CardSky, light } from "./sky";
import {
  Disc,
  Dots,
  EventMark,
  Flag,
  Later,
  Meta,
  Ping,
  Problem,
  Role,
  fact,
  positionOf,
  revealed,
  TopCard,
  Waiting,
} from "./ui";

/** Points from finished games, a win one and a draw a half, as chess counts them: "4½". */
export function points(matches: Match[], id: string): string {
  let sum = 0;
  for (const m of matches) {
    const won = didWin(m, id);
    if (won === true) sum += 1;
    else if (won === "draw") sum += 0.5;
  }
  const whole = Math.floor(sum);
  return sum % 1 ? `${whole || ""}½` : String(whole);
}

/** Follow or stop, in words, on a top card. Followed through the organisation: shown, not changed. */
export function FollowButton({ follow, name }: { follow: Follow; name: string }) {
  const atlas = useAtlas();
  const [direct, toggle] = useFollow(follow);
  const inherited =
    !direct &&
    (follow.kind === "team" || follow.kind === "player") &&
    atlas.followsCompetitor(follow.id);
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
  figs: { value: ReactNode; label: string; to?: { discipline: string; kiming?: boolean } }[];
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
            search={f.to.kiming ? { by: "kiming" } : {}}
            className="bx-fig-go"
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
          </Link>
        ) : (
          <div key={f.label}>
            <b>{f.value}</b>
            <span>{f.label}</span>
          </div>
        ),
      )}
    </div>
  );
}

/**
 * What the team or player is playing now, or next: one strip of glass in the top card, with the
 * opponent, where in the event, the score or the start, and the way to the match.
 */
export function NowStrip({
  match,
  board,
  subject,
  children,
}: {
  match: Match;
  board: Board;
  /** Whose page this is: the other side is the opponent. */
  subject: string;
  /** The follow button, which sits in the strip when there is one. */
  children?: ReactNode;
}) {
  const view = board.view(match);
  const { times, now } = board;
  const live = match.status === "live";
  const me = Math.max(
    0,
    match.sides.findIndex((s) => s.competitorId === subject),
  );
  const two = !view.solo && view.sides.length === 2;
  const opponent = two ? view.sides[1 - me] : undefined;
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
  const stream = match.stream && match.stream.url !== "#" ? match.stream : undefined;
  const where = [
    fact.lead(view.event),
    two ? view.where : "",
    fact.bo(match.bestOf, view.discipline.id),
  ];
  return (
    <div className="bx-enow">
      <StateTag view={view} now={now} />
      {opponent ? (
        <span className="bx-pp-opp" {...light(opponent.color, 300, 0.6)}>
          <Disc side={opponent} size={30} />
        </span>
      ) : null}
      <Link to="/match/$matchId" params={{ matchId: match.id }} className="bx-enow-t bx-pp-nowt">
        <b>{opponent ? `Against ${opponent.name}` : view.where}</b>
        <Meta facts={where} />
      </Link>
      {big ? (
        <div className="bx-enow-sc" {...revealed(match.id)}>
          {big}
          {small ? <small>{small}</small> : null}
        </div>
      ) : null}
      <div className="bx-enow-acts">
        {live && stream ? (
          <a href={stream.url} target="_blank" rel="noreferrer" className="bx-btn" data-k="main">
            <Play size={15} data-fill="" aria-hidden />
            Watch on {stream.label.replace(/^.* on /, "")}
          </a>
        ) : (
          <Link
            to="/match/$matchId"
            params={{ matchId: match.id }}
            className="bx-btn"
            data-k="main"
          >
            <Rows3 size={15} aria-hidden />
            {live ? "Follow it live" : "Line-ups and form"}
          </Link>
        )}
        {children}
      </div>
    </div>
  );
}

/** One event of the team's or player's, as a line of the list. */
export interface EventLine {
  t: Tournament;
  kind: "won" | "done" | "now" | "later";
  /** The outcome, large: "Won", "3rd–4th", "2–2", or the day it starts. */
  big: string;
  /** A word under it: "of 16", "so far", "Next sat 5 dec". */
  small?: string;
  live?: boolean;
}

/**
 * The events a team or player has played or will play, among those Kiming has: the ones under
 * way first, then those to come, then those over, the latest first. Each says how it went: the
 * place where the event is decided, the record so far while it is played, the day it starts.
 */
export function eventsOf(board: Board, id: string, discipline: string, all: Match[]): EventLine[] {
  const { atlas, now, times } = board;
  const placed = achievements(atlas, id);
  const chess = atlas.discipline(discipline as Team["discipline"]).competitor !== "team";
  const lines = atlas.world.tournaments
    .filter(
      (t) =>
        t.discipline === discipline &&
        (t.participantIds.includes(id) || placed.some((x) => x.t.id === t.id)),
    )
    .map((t): EventLine => {
      const field = t.participantIds.length > 2 ? `of ${t.participantIds.length}` : undefined;
      const place = placed.find((x) => x.t.id === t.id)?.p;
      if (place)
        return {
          t,
          kind: place.rank === 1 ? "won" : "done",
          big: place.rank === 1 ? "Won" : place.place,
          // Of how many is worth saying of a place; a win says it all.
          small: place.rank === 1 ? undefined : field,
        };
      const mine = all.filter((m) => m.tournamentId === t.id);
      // A field of many as the event's last match (a Trackmania knockout): the place in it.
      const last = t.stages.at(-1)?.rounds.at(-1)?.matchIds ?? [];
      const final = mine.find(
        (m) => m.sides.length > 2 && m.status === "finished" && last.includes(m.id),
      );
      const at = final ? fieldPlace(board.view(final), id) : undefined;
      if (at) return { t, kind: at === 1 ? "won" : "done", big: at === 1 ? "Won" : ordinal(at) };
      const status = tournamentStatus(atlas, t, now);
      if (status === "upcoming" && !mine.some((m) => m.status !== "scheduled"))
        return { t, kind: "later", big: times.date(`${t.start}T12:00:00Z`), small: "Starts" };
      // Results of two sides; a field of many has no won or lost. A result kept to watch later
      // counts for nothing.
      const finished = mine.filter(
        (m) => m.status === "finished" && m.sides.length === 2 && !m.veiled,
      );
      const won = finished.filter((m) => didWin(m, id) === true).length;
      const lost = finished.filter((m) => didWin(m, id) === false).length;
      const record = finished.length
        ? chess
          ? `${points(finished, id)}/${finished.length}`
          : `${won}–${lost}`
        : undefined;
      if (status === "completed") return { t, kind: "done", big: record ?? "Played" };
      const live = mine.some((m) => m.status === "live");
      const ahead = mine.find((m) => m.status === "scheduled");
      const next = ahead ? `Next ${times.day(ahead.scheduledAt, now).toLowerCase()}` : undefined;
      if (record)
        return {
          t,
          kind: "now",
          big: record,
          small: live ? "Playing now" : (next ?? "so far"),
          live,
        };
      if (live) return { t, kind: "now", big: "Playing", small: "now", live };
      return ahead
        ? { t, kind: "now", big: times.day(ahead.scheduledAt, now), small: "First match" }
        : { t, kind: "now", big: "", small: "Under way" };
    });
  const order = { now: 0, later: 1, won: 2, done: 2 } as const;
  return lines.sort(
    (a, b) =>
      order[a.kind] - order[b.kind] ||
      Number(!!b.live) - Number(!!a.live) ||
      (a.kind === "later" ? a.t.start.localeCompare(b.t.start) : b.t.end.localeCompare(a.t.end)),
  );
}

const SHORT_DAY = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
const MONTH_YEAR = new Intl.DateTimeFormat("en-GB", {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

/** An event's days: "12–18 Oct", "28 Sept – 8 Nov", with the year where it is not this one. */
function daysOf(t: Tournament, now: number): string {
  const a = new Date(`${t.start}T12:00:00Z`);
  const b = new Date(`${t.end}T12:00:00Z`);
  const year = new Date(now).getUTCFullYear();
  const tail = b.getUTCFullYear() === year ? "" : ` ${b.getUTCFullYear()}`;
  if (t.start === t.end) return SHORT_DAY.format(a) + tail;
  if (a.getUTCMonth() === b.getUTCMonth() && a.getUTCFullYear() === b.getUTCFullYear())
    return `${a.getUTCDate()}–${SHORT_DAY.format(b)}${tail}`;
  return `${SHORT_DAY.format(a)} – ${SHORT_DAY.format(b)}${tail}`;
}

/** An event's mark, or where it has none a plain disc with a cup, so that rows still line up. */
export function EventFace({ image, size }: { image: string | undefined; size: number }) {
  return image ? (
    <EventMark image={image} size={size} />
  ) : (
    <span
      className="bx-disc bx-disc-plain"
      style={{ "--s": `${size}px` } as CSSProperties}
      aria-hidden
    >
      <Trophy size={Math.round(size * 0.45)} />
    </span>
  );
}

/** The events as a list: mark, name, days and tier, and on the right how it went. */
export function Events({ lines, now, label }: { lines: EventLine[]; now: number; label?: string }) {
  const [all, setAll] = useState(false);
  if (!lines.length) return null;
  const year = String(new Date(now).getFullYear());
  const one = lines.every((c) => c.t.start.startsWith(year));
  const shown = all ? lines : lines.slice(0, 5);
  return (
    <>
      <h2 className="bx-h2">
        {label ?? "Events"}
        {!label && one ? <small>{year}</small> : null}
        {lines.length > 5 ? (
          <More open={all} count={lines.length} onClick={() => setAll(!all)} />
        ) : null}
      </h2>
      <div className="bx-panel bx-pp-evs" data-two={lines.length > 1 ? "" : undefined}>
        {shown.map((c) => (
          <Go key={c.t.id} to={{ kind: "tournament", id: c.t.id }} className="bx-pp-li bx-pp-ev">
            <EventFace image={c.t.image} size={34} />
            <span>
              <b>{c.t.name}</b>
              <span className="bx-pp-evd">
                <span>{daysOf(c.t, now)}</span>
                <em data-t={c.t.tier}>{c.t.tier}-tier</em>
              </span>
            </span>
            <span className="bx-pp-out bx-pp-evo" data-k={c.kind}>
              {c.big ? (
                <b>
                  {c.kind === "won" ? <Trophy size={16} aria-hidden /> : null}
                  {c.big}
                </b>
              ) : null}
              {c.small ? (
                <small>
                  {c.live ? <Ping /> : null}
                  {c.small}
                </small>
              ) : null}
            </span>
          </Go>
        ))}
      </div>
    </>
  );
}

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
 * such ("since Feb 2019"); a first match is said as a day played ("playing since Mar 2026"),
 * never as a join. The line-up's own day says which it is (`fromBy`): Leaguepedia's join, or the
 * first match of the unbroken run in Valve's files; line-ups from before the field are League's
 * from the wiki and Counter-Strike's from Valve. Otherwise the roster history says it; a start
 * that is only where Kiming's records begin is not said at all.
 */
export function sinceOf(
  stint: Stint,
  game: string,
  tenure: Tenure | undefined,
  unknown: boolean,
): string | undefined {
  if (stint.from) {
    const by = stint.fromBy ?? (game === "lol" ? "leaguepedia" : game === "cs2" ? "valve" : "");
    if (by === "leaguepedia") return sinceWords(stint.from);
    if (by === "valve") return `playing since ${monthOf(stint.from)}`;
  }
  if (!tenure || tenure.to) return undefined;
  if (joinDated(tenure)) return sinceWords(tenure.from!);
  const first = startDay(tenure);
  if (!first || unknown) return undefined;
  return `playing since ${monthOf(first)}`;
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

/** Whom a player's form is measured against, by game (`gameScore` in the domain). */
const FORM_BASIS: Partial<Record<DisciplineId, string>> = {
  lol: "vs lane opponents",
  "rocket-league": "vs the other five",
};

/**
 * A player's form as Kiming rates it (`playerForm` in the domain): 1.00 is level with whom they
 * played against, over their latest games with lines, the latest weighing most. Under ten games
 * it is provisional. League and Rocket League only: Counter-Strike's games have no lines of
 * players, and chess and Trackmania are rated otherwise. For a page's hero and its line-ups,
 * the match page's among them.
 */
export function formFor(
  matches: Match[],
  playerId: string,
  game: DisciplineId,
): (Form & { games: number; basis: string }) | undefined {
  const basis = FORM_BASIS[game];
  if (!basis) return undefined;
  const form = playerForm(matches, playerId, game);
  if (!form) return undefined;
  const over = `${form.games} ${form.games === 1 ? "game" : "games"}`;
  return {
    value: form.rating.toFixed(2),
    label: form.sure ? `Form, ${over}` : `Provisional, ${over}`,
    title: `Form ${form.rating.toFixed(2)} over the latest ${over}, ${basis}: 1.00 is level, the latest games weigh most${form.sure ? "" : ". Fewer than ten games, so provisional"}`,
    games: form.games,
    basis,
    ...(!form.sure && { provisional: true }),
  };
}

export function formOf(matches: Match[], playerId: string, unit: string): Form | undefined {
  const totals = playerTotals(matches, playerId);
  if (!totals) return undefined;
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
  if (!rows.length) return null;
  return (
    <>
      <h2 className="bx-h2">By map</h2>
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

/**
 * What a team did before the weeks Bearing keeps as matches: its series back through the
 * year, with who it played, at which event, and how it ended.
 */
function Earlier({
  older,
  board,
  record,
  hide,
}: {
  older: Past[];
  board: Board;
  record: string;
  /** The team's scores are hidden: who and when are said, how it ended is not. */
  hide: boolean;
}) {
  const { atlas, now, times } = board;
  if (!older.length) return null;
  const year = String(new Date(now).getFullYear());
  const when = (at: string) =>
    at.startsWith(year) ? times.date(at) : `${times.date(at)} ${at.slice(0, 4)}`;
  return (
    <>
      <h2 className="bx-h2">
        Earlier
        {record && !hide ? <small>{record}</small> : null}
      </h2>
      <div className="bx-panel">
        {older.slice(0, 12).map((p) => {
          const known = atlas.team(p.opponentId);
          const body = (
            <>
              <Disc
                size={30}
                side={
                  known
                    ? sideOf(atlas, known.id)
                    : standIn({
                        name: p.opponent,
                        short: p.opponent.slice(0, 2).toUpperCase(),
                        image: p.image,
                        person: false,
                      })
                }
              />
              <span>
                <b>{p.opponent}</b>
                <Meta facts={[when(p.at), p.event]} />
              </span>
              {hide ? (
                <Later size="s" />
              ) : (
                <span
                  className="bx-pp-out"
                  data-w={p.won === true ? "1" : p.won === false ? "0" : ""}
                >
                  <b>
                    {p.score[0]}–{p.score[1]}
                  </b>
                  <small>{p.won === true ? "Won" : p.won === false ? "Lost" : ""}</small>
                </span>
              )}
            </>
          );
          return known ? (
            <Go key={p.id} to={{ kind: "team", id: known.id }} className="bx-pp-li">
              {body}
            </Go>
          ) : (
            <div key={p.id} className="bx-pp-li">
              {body}
            </div>
          );
        })}
      </div>
    </>
  );
}

type Past = ReturnType<typeof useHistory>[number];
type Person = { stint: Stint; player: Player };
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
  if (!players.some((r) => at(r) >= 0)) return { playing: players, bench: [], staff };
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

export function TeamPage({ teamId }: { teamId: string }) {
  const board = useBoard(teamId, { side: teamId });
  const { atlas, now } = board;
  const team = atlas.team(teamId);
  const past = useHistory(team?.id);
  const roster = useTeamHistory(atlas, team?.id);
  const rating = useRatings(useMemo(() => [teamId], [teamId])).get(teamId);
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
  const rank = rankOf(atlas, team.discipline, team.id);
  const people = atlas.roster(team.id);
  const lineup = lineupOf(people, all);
  // The roster history, or until it has arrived (or where there is none), the stints at hand.
  const history: Tenure[] = roster.tenures.length
    ? roster.tenures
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
    return (
      <PersonRow
        key={player.id}
        atlas={atlas}
        player={player}
        stint={stint}
        since={sinceOf(stint, team.discipline, t, !!t && unknown.has(t.id))}
        form={
          formFor(all, player.id, team.discipline) ??
          formOf(all, player.id, d.unit.many.toLowerCase())
        }
      />
    );
  };
  const events = eventsOf(board, team.id, team.discipline, all);
  // Maps or games won and lost, across every finished match.
  const games = done.reduce(
    (sum, m) => {
      const index = m.sides.findIndex((x) => x.competitorId === team.id);
      for (const g of m.games) {
        if (g.status !== "finished" || typeof g.winner !== "number") continue;
        sum[g.winner === index ? 0 : 1]!++;
      }
      return sum;
    },
    [0, 0],
  );
  const titles = achievements(atlas, team.id).filter((x) => x.p.rank === 1).length;
  // The year's record: the matches Bearing keeps, and the series before them it looked up.
  const thisYear = String(new Date(now).getFullYear());
  const kept = done.filter((m) => m.scheduledAt.startsWith(thisYear));
  // The latest first, whatever order the source answered in.
  const older = past.filter((p) => !atlas.match(p.id)).sort((a, b) => b.at.localeCompare(a.at));
  const olderYear = older.filter((p) => p.at.startsWith(thisYear));
  const won =
    kept.filter((m) => didWin(m, team.id) === true).length +
    olderYear.filter((p) => p.won === true).length;
  const lost =
    kept.filter((m) => didWin(m, team.id) === false).length +
    olderYear.filter((p) => p.won === false).length;
  const pastYear = past.filter((p) => p.at.startsWith(thisYear));
  const record = pastYear.length
    ? `${pastYear.filter((p) => p.won === true).length} won, ${pastYear.filter((p) => p.won === false).length} lost in ${thisYear}`
    : "";
  const front = live[0] ?? next[0];
  // While the viewer hides this team's scores, nothing that adds results up is shown: the
  // history read from the store is not veiled, and a tally would tell what the scores hide.
  const hiding = withheldOf(atlas).has(team.id);
  // Results kept to watch later: left out of every count, and said to be there.
  const hidden = done.filter((m) => m.veiled).length;
  const follow = (
    <>
      <FollowButton follow={{ kind: "team", id: team.id }} name={team.name} />
      <AddToCalendar
        path={calendarPath("team", team.id)}
        what={team.name}
        line="Every match in your calendar. Times only, no results."
      />
      <CompareLink a={team.id} />
    </>
  );
  const figs = [
    // The ranking somebody else keeps, named by its keeper: Valve's, never "World ranking"
    // without a name (RATINGS.md §10.4).
    ...(rank
      ? [
          {
            value: `#${rank}`,
            label: rankingLabel(atlas, team.discipline),
            to: { discipline: team.discipline },
          },
        ]
      : []),
    // Kiming's own place and rating, where the rating is sure enough to place the team.
    ...(rating?.rank
      ? [
          {
            value: (
              <>
                #{rating.rank}
                <small className="bx-fig-of">{rating.rating}</small>
              </>
            ),
            label: "Kiming rating",
            to: { discipline: team.discipline, kiming: true },
          },
        ]
      : []),
    ...(hiding
      ? kept.length + olderYear.length
        ? [{ value: String(kept.length + olderYear.length), label: `Matches in ${thisYear}` }]
        : []
      : won + lost
        ? [{ value: `${won}–${lost}`, label: `Matches in ${thisYear}` }]
        : []),
    ...(titles && !hiding
      ? [{ value: String(titles), label: titles === 1 ? "Event won" : "Events won" }]
      : []),
  ];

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
                    {org.name}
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
          {front ? <NowStrip match={front} board={board} subject={team.id} /> : null}
        </div>
      </TopCard>

      <Events lines={events} now={now} />
      <SeasonStrip teamId={team.id} board={board} />

      <div className="bx-cols2">
        <div>
          {live.length || next.length ? (
            <>
              <h2 className="bx-h2">{live.length ? "On now and next" : "Next"}</h2>
              <div className="bx-rows">
                {[...live, ...next].map((m) => (
                  <MatchRow key={m.id} match={m} board={board} day star={false} />
                ))}
              </div>
            </>
          ) : null}
          {done.length ? (
            <>
              <h2 className="bx-h2">
                Results
                {hiding ? null : (
                  <small>
                    {games[0]}–{games[1]} in {d.unit.many.toLowerCase()}
                    {hidden ? `, ${hidden} hidden` : ""}
                  </small>
                )}
              </h2>
              <div className="bx-rows">
                {done.slice(0, 6).map((m) => (
                  <MatchRow key={m.id} match={m} board={board} day star={false} />
                ))}
              </div>
            </>
          ) : null}
          <Earlier older={older} board={board} record={record} hide={hiding} />
          {team.discipline === "cs2" ? <Maps all={all} team={team} side={side} /> : null}
        </div>
        <div>
          <KimingRating team={team.id} rating={rating} board={board} />
          {roster.squad ? (
            // League: the roster as Leaguepedia has it now, contracts and announcements with it.
            <SquadSection
              squad={roster.squad}
              atlas={roster.atlas}
              team={team.id}
              now={now}
              form={(id) =>
                formFor(all, id, team.discipline) ?? formOf(all, id, d.unit.many.toLowerCase())
              }
            />
          ) : lineup.playing.length || lineup.bench.length || lineup.staff.length ? (
            // Elsewhere, the roster as the events' source lists it now; no free source says
            // more (no contracts, no announcements).
            <>
              <h2 className="bx-h2">Roster</h2>
              <div className="bx-sq">
                {(
                  [
                    ["Line-up", lineup.playing],
                    ["Substitutes", lineup.bench],
                    ["Staff", lineup.staff],
                  ] as const
                ).map(([label, list]) =>
                  list.length ? (
                    <div key={label} className="bx-panel">
                      <h3 className="bx-mv-h">{label}</h3>
                      {list.map(person)}
                    </div>
                  ) : null,
                )}
              </div>
            </>
          ) : null}
          {history.length || roster.moves.length ? (
            <>
              <h2 className="bx-h2">History</h2>
              <WhoPlayedWhen
                tenures={tenures}
                atlas={roster.atlas}
                color={side.color}
                ink={side.ink}
                now={now}
                unknown={unknown}
              />
              <TeamMoves
                moves={roster.moves}
                atlas={roster.atlas}
                team={team.id}
                now={now}
                unknown={unknownMoves}
                told={toldBySquad(roster.squad, roster.moves, now)}
              />
            </>
          ) : null}
        </div>
      </div>
    </>
  );
}
