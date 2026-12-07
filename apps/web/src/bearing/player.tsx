import "./pages-people.css";
import {
  type Atlas,
  type CareerEvent,
  type CareerSpan,
  type Match,
  type Player,
  type SeasonLine,
  type Tenure,
  inkFor,
  isDated,
  ordinal,
  playerTotals,
  seasonsOf,
  signatureOf,
} from "@bearing/domain";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight, ChevronDown, ChevronRight, Trophy } from "lucide-react";
import { type CSSProperties, useState } from "react";
import { countryOfFederation } from "@bearing/domain/lichess";
import type { PersonCard } from "@bearing/domain/chess-history";
import { useFidePlayer } from "../lib/fide";
import { shownName, usePerson, usePlayerHistory } from "../lib/history";
import { withheldOf } from "../lib/later";
import { usePerformance } from "../lib/performance";
import { useChampionPool } from "../lib/pool";
import { type LeagueCareer, useLeagueCareer } from "../lib/careers";
import { useCareer } from "../lib/rosters";
import { didWin, scoreLine } from "../lib/view";
import { type Board, useBoard, useWide } from "./board";
import { CompareLink } from "./compare";
import { ChessRatings } from "./chess-ratings";
import { ChessHistory } from "./history";
import { Back, Go, useVisit } from "./links";
import { type SideView, fieldPlace, memberOf, plainName, sideOf, standIn } from "./model";
import {
  More,
  SquadMoveRow,
  contractChip,
  joinDated,
  startDay,
  startUnknown,
  teamSide as namedSide,
  wikiPage,
} from "./roster";
import { PerformanceBlock } from "./performance";
import { MatchRow } from "./rows";
import { ClubChip } from "./season";
import { CardSky, light } from "./sky";
import { ChessIdle } from "./strength";
import {
  type EventLine,
  sinceWords,
  type Fact,
  Events,
  Facts,
  Figures,
  FollowButton,
  NowStrip,
  PersonRow,
  countryFact,
  eventsOf,
  formOf,
  points,
  rankOf,
  sinceOf,
  withStintDates,
} from "./team";
import {
  Champ,
  Disc,
  EventFace,
  Later,
  Meta,
  Ping,
  Problem,
  Role,
  positionOf,
  TopCard,
  Waiting,
  fact,
} from "./ui";
import { rankingLabel } from "./systems";

/**
 * One long match between two players, game by game: the result of each from the player's side,
 * the one being played, and those still to come up to the length of the match.
 */
function MatchRun({
  board,
  player,
  match,
  name,
}: {
  board: Board;
  player: Player;
  match: Match;
  name?: string;
}) {
  const me = match.sides.findIndex((s) => s.competitorId === player.id);
  const other = plainName(board.atlas, match.sides[1 - Math.max(0, me)]?.competitorId);
  const played = match.games.filter((g) => g.status === "finished");
  // The score as the top card tells it, from the player's side.
  const score = scoreLine(match).split("–");
  const planned = match.status === "finished" ? 0 : Math.max(0, match.bestOf - match.games.length);
  return (
    <>
      <h2 className="bx-h2">
        {name ?? "The match"}
        <small>
          <Meta
            facts={[
              `Game by game against ${other}`,
              played.length ? (me === 1 ? score.reverse() : score).join("–") : null,
            ]}
          />
        </small>
      </h2>
      <div className="bx-panel bx-pp-gs">
        {match.games.map((g, i) => {
          const live = g.status === "live";
          const done = g.status === "finished" && g.winner !== undefined;
          const k = live
            ? "n"
            : !done
              ? ""
              : g.winner === "draw"
                ? "d"
                : g.winner === me
                  ? "w"
                  : "l";
          const mark = live ? (
            <Ping />
          ) : k === "w" ? (
            "1"
          ) : k === "d" ? (
            "½"
          ) : k === "l" ? (
            "0"
          ) : (
            <i />
          );
          return (
            <Link
              key={g.ref ?? i}
              to="/match/$matchId"
              params={{ matchId: match.id }}
              className="bx-pp-g"
              data-k={k}
              aria-label={`Game ${i + 1}${live ? ", being played" : ""}`}
            >
              <small>G{i + 1}</small>
              <b>{mark}</b>
            </Link>
          );
        })}
        {Array.from({ length: planned }, (_, j) => (
          <span
            key={`p${j}`}
            className="bx-pp-g"
            data-k=""
            aria-label={`Game ${match.games.length + j + 1}, to come`}
          >
            <small>G{match.games.length + j + 1}</small>
            <b>
              <i />
            </b>
          </span>
        ))}
      </div>
    </>
  );
}

/**
 * For someone who plays alone: their run through the event in progress, round by round, as a
 * strip of squares: the result of each game, the one being played, the ones to come.
 */
function Run({ board, player, own }: { board: Board; player: Player; own: Match[] }) {
  const { atlas } = board;
  const current = own.find((m) => m.status === "live") ?? own.find((m) => m.status === "scheduled");
  const event = (current ?? own.at(-1))?.tournamentId;
  const games = own.filter((m) => m.tournamentId === event && m.sides.length === 2);
  if (!games.length || !event) return null;
  const tournament = atlas.tournament(event);
  // An event that is one long match (a world championship) is told game by game instead.
  const only = games.length === 1 ? games[0]! : undefined;
  if (only && only.bestOf > 2 && !only.veiled)
    return <MatchRun board={board} player={player} match={only} name={tournament?.name} />;
  // A game kept to watch later counts for nothing here, and is drawn hatched.
  const finished = games.filter((m) => m.status === "finished" && !m.veiled);
  return (
    <>
      <h2 className="bx-h2">
        {tournament?.name ?? "The event"}
        <small>
          <Meta
            facts={[
              "Round by round",
              finished.length ? `${points(finished, player.id)} of ${finished.length}` : null,
            ]}
          />
        </small>
      </h2>
      <div className="bx-panel bx-pp-gs">
        {games.map((m) => {
          const other = m.sides.find((s) => s.competitorId !== player.id)?.competitorId;
          const round = atlas.roundOf(m)?.short ?? "";
          const won = didWin(m, player.id);
          const kept = m.veiled && m.status === "finished";
          const mark =
            m.status === "live" ? (
              <Ping />
            ) : kept ? (
              <Later size="s" />
            ) : won === true ? (
              "1"
            ) : won === "draw" ? (
              "½"
            ) : won === false ? (
              "0"
            ) : (
              <i />
            );
          const k =
            m.status === "live" ? "n" : won === true ? "w" : won === false ? "l" : won ? "d" : "";
          const name = plainName(atlas, other);
          return (
            <Link
              key={m.id}
              to="/match/$matchId"
              params={{ matchId: m.id }}
              className="bx-pp-g"
              data-k={k}
              aria-label={`${round}, against ${name}`}
              title={name}
            >
              <small>{round}</small>
              <b>{mark}</b>
              <em>{name}</em>
            </Link>
          );
        })}
      </div>
    </>
  );
}

/**
 * The champions a League player has played this year, most played first, each with how many
 * games and how many of them were won.
 */
function Pool({
  handle,
  team,
  teamId,
  board,
}: {
  handle: string;
  team: string;
  teamId: string;
  board: Board;
}) {
  const year = new Date(board.now).getFullYear();
  const pool = useChampionPool(handle, team, year);
  // The wiki counts every game of the year: with a result of the team's kept to watch later,
  // its wins would tell it.
  if (!pool.length || withheldOf(board.atlas).has(teamId)) return null;
  // Where a champion's picture is filed is known from the drafts Bearing already has.
  const filed = new Map<string, { key?: string; patch?: string }>();
  for (const m of board.atlas.world.matches)
    for (const g of m.games)
      for (const c of g.draft?.picks.flat() ?? [])
        if (c.key && !filed.has(c.name)) filed.set(c.name, { key: c.key, patch: g.draft?.patch });
  const anyPatch = [...filed.values()].find((f) => f.patch)?.patch;
  const most = pool[0]!.games;
  return (
    <>
      <h2 className="bx-h2">
        Champions
        <small>in {year}</small>
      </h2>
      <div className="bx-panel">
        {pool.map((p) => {
          const art = filed.get(p.champion);
          const rate = p.games ? Math.round((p.wins / p.games) * 100) : 0;
          return (
            <div key={p.champion} className="bx-pp-li bx-pp-pool">
              <Champ
                // A champion in none of Bearing's drafts is looked for under its plain name,
                // which is where most are filed.
                champion={{
                  name: p.champion,
                  key: art?.key ?? p.champion.replace(/[^A-Za-z]/g, ""),
                }}
                patch={art?.patch ?? anyPatch}
                size={34}
              />
              <span>
                <b>{p.champion}</b>
                <span className="bx-pp-bar" aria-hidden>
                  <i style={{ width: `${(p.games / most) * 100}%` }}>
                    <i style={{ width: `${rate}%` }} />
                  </i>
                </span>
              </span>
              <span className="bx-pp-out" data-w={rate >= 50 ? "1" : "0"}>
                <b>{rate}%</b>
                <small>
                  {p.wins} of {p.games} won
                </small>
              </span>
            </div>
          );
        })}
      </div>
    </>
  );
}

/** The player's picture, large, lighting the card's sky in their colour. */
/**
 * The face on a player's top card. It lights the sky in its colour, and a second light a little
 * beyond it, in `second`, blends the card from one tone into the other.
 */
function Face({ side, second }: { side: SideView; second?: string }) {
  return (
    <span className="bx-pp-mark" {...light(side.color, 620, 1)}>
      {second && second !== side.color ? (
        <span className="bx-pp-glow" {...light(second, 460, 0.8)} />
      ) : null}
      <Disc side={side} size={84} />
    </span>
  );
}

/**
 * Where a chess person is written about, and where their picture comes from: Wikipedia, Wikidata,
 * Commons with the picture's author and licence.
 */
function PersonLinks({ card, credit }: { card: PersonCard; credit?: string }) {
  return (
    <div className="bx-panel bx-pp-links">
      {card.wiki ? (
        <a className="bx-pp-bm" href={card.wiki} target="_blank" rel="noreferrer">
          <b>Wikipedia</b>
          <span />
          <ArrowUpRight size={16} aria-hidden />
        </a>
      ) : null}
      <a
        className="bx-pp-bm"
        href={`https://www.wikidata.org/wiki/${card.q}`}
        target="_blank"
        rel="noreferrer"
      >
        <b>Wikidata</b>
        <span />
        <ArrowUpRight size={16} aria-hidden />
      </a>
      {credit ? (
        <p className="bx-pp-src bx-pp-credit">
          <span>Picture: {credit}</span>
        </p>
      ) : null}
    </div>
  );
}

/** A person's years: "1943–2008", or "Born 1987". */
function lifeFacts(card: PersonCard | undefined, born?: number): Fact[] {
  const from = card?.born ?? born;
  if (card?.died)
    return [{ label: "Lived", value: from ? `${from}–${card.died}` : `Died ${card.died}` }];
  return from ? [{ label: "Born", value: String(from) }] : [];
}

/**
 * A chess player who is in no event Bearing has: who they are, from FIDE's list of rated
 * players, with their picture from Wikidata where FIDE's list has none. Their games appear here
 * once they sit down at an event Bearing follows.
 */
function Listed({ id }: { id: string }) {
  const { player, waiting } = useFidePlayer(id);
  const history = usePlayerHistory(id);
  const person = usePerson(id);
  if (!player) {
    // FIDE's list does not have them (or could not be asked); the archive or Wikidata may.
    if (!waiting && (history.state !== "none" || person.state !== "none"))
      return <ArchiveOnly id={id} />;
    return (
      <>
        <Back />
        {waiting ? null : (
          <Problem title="This player could not be found.">
            It may have been removed, or the link is wrong.
          </Problem>
        )}
      </>
    );
  }
  const card = person.card;
  // The same id, and so the same colour, as once they play at an event Kiming follows.
  const pair = signatureOf({ id, country: player.country });
  const lichess = player.imageLarge ?? player.image;
  const credit = lichess ? player.credit : card?.credit;
  return (
    <>
      <Back />
      <TopCard className="bx-stage">
        <CardSky />
        <div className="bx-ent-in">
          <div className="bx-eh">
            <Face
              side={{
                ...standIn({
                  name: player.name,
                  image: lichess ?? person.picture,
                  person: true,
                }),
                color: pair.primary,
                ink: inkFor(pair.primary),
                own: pair.primary,
                mono: pair.primary,
              }}
              second={pair.secondary}
            />
            <div>
              <h1>{player.family}</h1>
              <p className="bx-pp-real">
                {player.title ? <span className="bx-pp-badge">{player.title}</span> : null}
                {player.name}
              </p>
              <Facts
                facts={[
                  { label: "Game", value: "Chess" },
                  countryFact(player.country),
                  ...lifeFacts(card, player.born),
                ]}
              />
              <ChessIdle pid={id} />
            </div>
            <Figures
              figs={player.ratings.slice(0, 3).map((r) => ({ value: r.value, label: r.label }))}
            />
            <div className="bx-eh-acts">
              <FollowButton follow={{ kind: "player", id }} name={player.name} />
              <CompareLink a={id} />
            </div>
          </div>
        </div>
      </TopCard>
      {player.ratings.length > 3 ? (
        <>
          <h2 className="bx-h2">Ratings</h2>
          <div className="bx-panel">
            {player.ratings.map((r) => (
              <div key={r.label} className="bx-pp-bm">
                <b>{r.label}</b>
                <span />
                <span>{r.value}</span>
              </div>
            ))}
          </div>
        </>
      ) : null}
      <ChessRatings id={id} now={Date.now()} />
      {history.state === "none" ? (
        <p className="bx-quiet">
          {card?.died
            ? `No games of ${player.family} are on record, in Lumbra's Gigabase of over-the-board games or in the Lichess broadcasts.`
            : `${player.family} is not playing in an event Kiming has at the moment. Their games appear here as soon as they are.`}
        </p>
      ) : (
        <ChessHistory pid={id} name={player.name} />
      )}
      {card ? <PersonLinks card={card} credit={lichess ? undefined : credit} /> : null}
      <p className="bx-pp-src">
        <a href={`https://lichess.org/fide/${id.slice(5)}`} target="_blank" rel="noreferrer">
          FIDE, by way of Lichess
        </a>
        {lichess && player.credit ? <span>Picture: {player.credit}</span> : null}
      </p>
    </>
  );
}

/**
 * A chess player Kiming knows only from the archive of games (Lumbra's Gigabase and the
 * broadcasts), or from Wikidata: who
 * they are, their picture and years where Wikidata has them, their numbers, and the games. A
 * player without a FIDE id is known by name alone, and says so. A great player of the past whose
 * games are not in the archive yet has a page of their own all the same, and it says that.
 */
function ArchiveOnly({ id }: { id: string }) {
  const history = usePlayerHistory(id);
  const person = usePerson(id);
  const card = person.card;
  const games = history.state !== "none" && history.state !== "failed";
  useVisit("player", id, history.state === "ready" || !!card);
  if (!games && person.state === "waiting") return <Waiting inner at="player" />;
  if (!games && !card)
    return (
      <>
        <Back />
        <Problem
          title={
            history.state === "none"
              ? "This player could not be found."
              : "This could not be loaded."
          }
        >
          {history.state === "none"
            ? "They may have been removed, or the link is wrong."
            : "The archive did not answer. It may be a moment away."}
        </Problem>
      </>
    );
  const who = history.player;
  if (games && !who) return <Waiting inner at="player" />;
  const shown = who ? shownName(who.name) : undefined;
  const name = card?.name ?? shown!.name;
  const family = card?.family ?? shown?.family ?? name.split(" ").at(-1)!;
  const country = who?.fed ? countryOfFederation(who.fed) : (card?.country ?? "");
  const title = who?.title ?? card?.title;
  const pair = signatureOf({ id, country });
  const stats = history.stats;
  return (
    <>
      <Back />
      <TopCard className="bx-stage">
        <CardSky />
        <div className="bx-ent-in">
          <div className="bx-eh">
            <Face
              side={{
                ...standIn({ name, image: person.picture, person: true }),
                color: pair.primary,
                ink: inkFor(pair.primary),
                own: pair.primary,
                mono: pair.primary,
              }}
              second={pair.secondary}
            />
            <div>
              <h1>{family}</h1>
              <p className="bx-pp-real">
                {title ? <span className="bx-pp-badge">{title}</span> : null}
                {name}
              </p>
              <Facts
                facts={[
                  { label: "Game", value: "Chess" },
                  countryFact(country),
                  ...lifeFacts(card),
                  // No FIDE id in any game: games under this name are put together only where
                  // the name is rare enough to be one person.
                  !!who?.unresolved && { label: "Known by", value: "Name only" },
                ]}
              />
              {who?.maybe ? (
                // A FIDE player carries exactly this name: likely the same person, never merged.
                <Go to={{ kind: "player", id: who.maybe }} className="bx-pp-team">
                  <b>{family}</b>
                  <span>with a FIDE id</span>
                  <ChevronRight size={15} aria-hidden />
                </Go>
              ) : null}
            </div>
            <Figures
              figs={[
                ...(history.count ? [{ value: history.count, label: "Games on record" }] : []),
                ...(stats?.peak ? [{ value: stats.peak[0], label: "Peak classical Elo" }] : []),
              ]}
            />
            {who?.fide ? (
              <div className="bx-eh-acts">
                <FollowButton follow={{ kind: "player", id }} name={name} />
              </div>
            ) : null}
          </div>
        </div>
      </TopCard>
      {games && who ? (
        <ChessHistory pid={id} name={who.name} />
      ) : (
        <section className="bx-hx" aria-label="Games on record">
          <h2 className="bx-h2">Games on record</h2>
          <div className="bx-panel bx-hx-none">
            <b>No games on record</b>
            <span>
              Kiming's archive holds the over-the-board games of Lumbra's Gigabase, from the
              nineteenth century on, and the Lichess broadcasts since 2020. Neither has a game that
              is surely {family}'s.
            </span>
          </div>
        </section>
      )}
      {card ? <PersonLinks card={card} credit={person.picture ? card.credit : undefined} /> : null}
    </>
  );
}

const BORN = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const MON = new Intl.DateTimeFormat("en-GB", { month: "short", timeZone: "UTC" });
const noon = (day: string) => new Date(`${day.slice(0, 10)}T12:00:00Z`);

/** A player's age as a fact that turns to the day they were born. */
function ageFact(born: string | undefined, now: number): Fact | undefined {
  if (!born) return undefined;
  const years = Math.floor((now - Date.parse(born)) / (365.25 * 24 * 60 * 60 * 1000));
  if (!Number.isFinite(years)) return undefined;
  return {
    label: "Age",
    value: String(years),
    alt: { label: "Born", value: BORN.format(new Date(`${born.slice(0, 10)}T12:00:00Z`)) },
  };
}

/** One team of a player's season, with how the stretch began or ended in it, where known. */
interface SeasonTeam {
  tenure: Tenure;
  /** "Joined Mar", "Last match Dec": only what a source dates or the records show. */
  marks: string[];
  events: EventLine[];
}

type Season =
  | { kind: "year"; year: number; teams: SeasonTeam[]; solo: EventLine[]; matches: Match[] }
  | { kind: "gap"; from: number; to: number };

/**
 * A player's career season by season (a season is a year): for each, the teams they played
 * for with how they came and went, the events they played there and how those went, and their
 * numbers from the games Kiming has. Years Kiming has nothing for are said as such, not left out.
 */
function stretchSeasons(
  board: Board,
  player: Player,
  tenures: Tenure[],
  own: Match[],
  solo: EventLine[],
): Season[] {
  const { atlas, now } = board;
  const thisYear = new Date(now).getUTCFullYear();
  const y = (day: string) => Number(day.slice(0, 4));
  const came = (t: Tenure) => {
    const start = startDay(t);
    return (
      !!start &&
      tenures.some(
        (o) =>
          o.team !== t.team &&
          !!o.to &&
          o.to <= start &&
          Date.parse(start) - Date.parse(o.to) <= 365 * 86_400_000,
      )
    );
  };
  const spans = tenures
    .filter((t) => !/coach|manager|analyst/i.test(t.role ?? ""))
    .map((t) => ({
      t,
      open: startUnknown(t, came(t)),
      first: startDay(t) ? y(startDay(t)!) : t.to ? y(t.to) : thisYear,
      last: t.to ? y(t.to) : thisYear,
    }));
  const lines = new Map<string, EventLine[]>();
  const linesOf = (team: string) => {
    if (!lines.has(team))
      lines.set(team, eventsOf(board, team, player.discipline, atlas.matchesFor(team)));
    return lines.get(team)!;
  };
  const start = Math.min(thisYear, ...spans.map((s) => s.first), ...solo.map((e) => y(e.t.start)));
  const out: Season[] = [];
  for (let year = thisYear; year >= start; year--) {
    const at = (day: string) => y(day) === year;
    const teams = spans
      .filter((s) => s.first <= year && s.last >= year)
      .map(({ t, open }): SeasonTeam => {
        const marks: string[] = [];
        const start = startDay(t);
        if (start && at(start) && !open)
          marks.push(`${joinDated(t) ? "Joined" : "First match"} ${MON.format(noon(start))}`);
        if (t.to && at(t.to))
          marks.push(`${isDated(t.toBy) ? "Left" : "Last match"} ${MON.format(new Date(t.to))}`);
        const lo = open ? "0000" : (start ?? "0000");
        const hi = t.to ?? "9999";
        const events = linesOf(t.team).filter(
          (e) => y(e.t.start) === year && e.t.start <= hi && e.t.end >= lo,
        );
        return { tenure: t, marks, events };
      });
    const mine = solo.filter((e) => y(e.t.start) === year);
    const ids = new Set([player.id, ...teams.map((s) => s.tenure.team)]);
    const matches = [
      ...new Map(
        [...own, ...teams.flatMap((s) => atlas.matchesFor(s.tenure.team))]
          .filter((m) => at(m.scheduledAt) && m.sides.some((s) => ids.has(s.competitorId ?? "")))
          .map((m) => [m.id, m]),
      ).values(),
    ];
    if (!teams.length && !mine.length) {
      const prev = out.at(-1);
      if (prev?.kind === "gap") prev.from = year;
      else out.push({ kind: "gap", from: year, to: year });
      continue;
    }
    out.push({ kind: "year", year, teams, solo: mine, matches });
  }
  // A career that starts with years of nothing starts where something is known.
  while (out.at(-1)?.kind === "gap") out.pop();
  return out;
}

/**
 * An event as a small pressable chip: its mark, its short name, how it went. A part of a series
 * ("Finals" of a tour) is said after the series' name, which gives way first: five chips that
 * all read "Total Chess World Championship Tour Pilot 2026" would say nothing.
 */
function EventChip({ e }: { e: EventLine }) {
  const short = e.t.short || e.t.name;
  const part =
    short !== e.t.name && e.t.name.startsWith(short)
      ? e.t.name
          .slice(short.length)
          .replace(/^[\s:–—\-|,]+/, "")
          .trim()
      : "";
  return (
    <Go to={{ kind: "tournament", id: e.t.id }} className="bx-ss-ev" data-k={e.kind}>
      <EventFace image={e.t.image} game={e.t.discipline} size={20} />
      <span>{short}</span>
      {part ? <em>{part}</em> : null}
      <b>
        {e.kind === "won" ? <Trophy size={13} aria-hidden /> : null}
        {e.big}
      </b>
    </Go>
  );
}

/** A player's career, season by season. */
function Seasons({
  seasons,
  atlas,
  player,
  unit,
}: {
  seasons: Season[];
  atlas: Atlas;
  player: Player;
  unit: string;
}) {
  const [all, setAll] = useState(false);
  if (!seasons.length) return null;
  const shown = all ? seasons : seasons.slice(0, 4);
  return (
    <>
      <h2 className="bx-h2">
        Career
        <small>season by season</small>
        {seasons.length > 4 ? (
          <More open={all} count={seasons.length} onClick={() => setAll(!all)} />
        ) : null}
      </h2>
      <div className="bx-ss-list">
        {shown.map((s) => {
          if (s.kind === "gap")
            return (
              <div key={`gap-${s.from}`} className="bx-ss bx-ss-gap">
                <b>{s.from === s.to ? s.from : `${s.from}–${s.to}`}</b>
                <span>Not on record</span>
              </div>
            );
          const form = formOf(s.matches, player.id, unit);
          const totals = playerTotals(s.matches, player.id);
          return (
            <section key={s.year} className="bx-ss">
              <header>
                <b>{s.year}</b>
                {form && totals ? (
                  <span className="bx-ss-stats" title={form.title}>
                    <span>
                      <b>{form.value}</b>
                      {form.label.split(",")[0]}
                    </span>
                    <span>
                      <b>{totals.games}</b>
                      {totals.games === 1 ? unit.replace(/s$/, "") : unit}
                    </span>
                  </span>
                ) : null}
              </header>
              {s.teams.map(({ tenure, marks, events }) => {
                const side = sideOf(atlas, tenure.team);
                return (
                  <div key={tenure.id} className="bx-ss-team">
                    <Go to={{ kind: "team", id: tenure.team }} className="bx-ss-who">
                      <Disc side={side} size={30} />
                      <span>
                        <b>{side.name}</b>
                        {tenure.role || marks.length ? (
                          <span className="bx-pp-meta">
                            {tenure.role ? <Role role={tenure.role} /> : null}
                            {marks.map((m) => (
                              <small key={m}>{m}</small>
                            ))}
                          </span>
                        ) : null}
                      </span>
                      <ChevronRight size={16} aria-hidden />
                    </Go>
                    {events.length ? (
                      <div className="bx-ss-evs">
                        {events.map((e) => (
                          <EventChip key={e.t.id} e={e} />
                        ))}
                      </div>
                    ) : null}
                  </div>
                );
              })}
              {s.solo.length ? (
                <div className="bx-ss-evs">
                  {s.solo.map((e) => (
                    <EventChip key={e.t.id} e={e} />
                  ))}
                </div>
              ) : null}
            </section>
          );
        })}
      </div>
    </>
  );
}

/** A count to show in a small cell: "13.4k" from 13,412. */
function short(n: number): string {
  return n >= 10_000 ? `${(n / 1000).toFixed(1)}k` : String(Math.round(n));
}

/** A season with the events whose results are kept back put in, by key, without their numbers. */
type CareerSeason = SeasonLine & { kept: Set<string> };

/**
 * A League career by season, from Leaguepedia's events. While the viewer keeps results back,
 * the events that reach into the time of a match kept back (or into this year, where none is at
 * hand) count for nothing: their place, wins and numbers are left out, and the season's totals
 * and best place are those of the rest.
 */
function careerSeasons(events: CareerEvent[], kept: (e: CareerEvent) => boolean): CareerSeason[] {
  const seasons: CareerSeason[] = seasonsOf(events.filter((e) => !kept(e))).map((s) => ({
    ...s,
    kept: new Set<string>(),
  }));
  for (const e of events.filter(kept)) {
    let s = seasons.find((x) => x.year === e.year);
    if (!s) {
      s = {
        year: e.year,
        teams: [],
        roles: [],
        events: [],
        games: 0,
        wins: 0,
        kills: 0,
        deaths: 0,
        assists: 0,
        kept: new Set(),
      };
      seasons.push(s);
    }
    s.kept.add(e.key);
    s.events = [...s.events, e].sort((a, b) =>
      (a.first ?? a.last ?? "").localeCompare(b.first ?? b.last ?? ""),
    );
    if (!s.teams.some((t) => t.teamName === e.teamName))
      s.teams = [...s.teams, { ...(e.team && { team: e.team }), teamName: e.teamName }];
  }
  return seasons.sort((a, b) => b.year.localeCompare(a.year));
}

/** The stretch of a career a season's team belongs to, by Kiming's id or any of its names. */
function spanOf(
  spans: CareerSpan[],
  team: { team?: string; teamName: string },
  year: string,
): CareerSpan | undefined {
  return spans.find(
    (s) =>
      ((team.team && s.team === team.team) ||
        s.teamName === team.teamName ||
        s.names?.includes(team.teamName)) &&
      (s.from ?? "0000") <= `${year}-12-31` &&
      (s.to ?? "9999") >= `${year}-01-01`,
  );
}

const STANDING: Record<string, string> = { sub: "Sub", loan: "On loan", inactive: "Inactive" };

/** One team of a career's season: its mark and name, the role, and how the stretch began or ended that year. */
function CareerTeam({
  atlas,
  team,
  span,
  year,
  role,
}: {
  atlas: Atlas;
  team: { team?: string; teamName: string };
  span?: CareerSpan;
  year: string;
  role?: string;
}) {
  const known = team.team && atlas.team(team.team) ? team.team : undefined;
  const side = known ? sideOf(atlas, known) : namedSide(atlas, undefined, team.teamName)!;
  const marks: string[] = [];
  if (span?.from?.startsWith(year)) marks.push(`Joined ${MON.format(noon(span.from))}`);
  if (span?.to?.startsWith(year)) marks.push(`Left ${MON.format(noon(span.to))}`);
  if (span?.status && STANDING[span.status]) marks.push(STANDING[span.status]!);
  // A team renamed while the player was in it: the name it had then, and the one it took.
  if (span && span.teamName !== team.teamName) marks.push(`later ${span.teamName}`);
  else if (span?.names?.length) marks.push(`was ${span.names.at(-1)}`);
  const body = (
    <>
      <Disc side={side} size={30} />
      <span>
        <b>{known ? side.name : team.teamName}</b>
        {role || marks.length ? (
          <span className="bx-pp-meta">
            {role ? <Role role={role} /> : null}
            {marks.map((m) => (
              <small key={m}>{m}</small>
            ))}
          </span>
        ) : null}
      </span>
    </>
  );
  return known ? (
    <Go to={{ kind: "team", id: known }} className="bx-ss-who">
      {body}
      <ChevronRight size={16} aria-hidden />
    </Go>
  ) : (
    <div className="bx-ss-who" data-flat="">
      {body}
      <span />
    </div>
  );
}

/** One event of a career: the team's place, the event, and what the player did there. */
function CareerEventRow({
  e,
  atlas,
  kept,
  named,
}: {
  e: CareerEvent;
  atlas: Atlas;
  kept: boolean;
  /** The season had more than one team: each event says which. */
  named: boolean;
}) {
  const kda =
    e.games && e.kills !== undefined
      ? ((e.kills + (e.assists ?? 0)) / Math.max(1, e.deaths ?? 0)).toFixed(1)
      : undefined;
  const body = (
    <>
      <span
        className="bx-cr-pl"
        data-k={kept ? "later" : e.rank === 1 ? "won" : e.rank && e.rank <= 4 ? "top" : undefined}
      >
        {kept ? (
          <Later size="s" />
        ) : e.place ? (
          <>
            {e.rank === 1 ? <Trophy size={13} aria-hidden /> : null}
            {/* A shared place is its numbers alone: "5–8". */}
            {e.place.includes("–") ? e.place.replace(/(\d+)(st|nd|rd|th)/g, "$1") : e.place}
          </>
        ) : (
          "–"
        )}
      </span>
      <span>
        <b>{e.name}</b>
        {named ? <small>{e.teamName}</small> : null}
      </span>
      <span className="bx-cr-n">
        {kept ? null : kda ? (
          <>
            <b>{kda}</b>
            <small>
              <Meta facts={[fact.tag("KDA"), `${e.games} ${e.games === 1 ? "game" : "games"}`]} />
            </small>
          </>
        ) : (
          <small>No games</small>
        )}
      </span>
    </>
  );
  const event = e.event && atlas.tournament(e.event) ? e.event : undefined;
  const label = kept ? `${e.name}, kept back` : e.place ? `${e.name}, ${e.place}` : e.name;
  return event ? (
    <Go to={{ kind: "tournament", id: event }} className="bx-cr-ev" aria-label={label}>
      {body}
    </Go>
  ) : (
    <div className="bx-cr-ev" aria-label={label}>
      {body}
    </div>
  );
}

/** Events of a season shown before the rest are asked for. */
const SEASON_EVENTS = 5;

/**
 * The events of a season that matter most, in the order they were played: the best places
 * first, then the events between regions, then the most games.
 */
function leading(events: CareerEvent[], kept: Set<string>): CareerEvent[] {
  if (events.length <= SEASON_EVENTS) return events;
  const top = new Set(
    [...events]
      .sort(
        (a, b) =>
          Number(kept.has(a.key)) - Number(kept.has(b.key)) ||
          (a.rank ?? 99) - (b.rank ?? 99) ||
          Number(!!b.international) - Number(!!a.international) ||
          (b.games ?? 0) - (a.games ?? 0),
      )
      .slice(0, SEASON_EVENTS)
      .map((e) => e.key),
  );
  return events.filter((e) => top.has(e.key));
}

/** One season of a career: its best place, its numbers, its teams and its events. */
function CareerSeason({ s, career }: { s: CareerSeason; career: LeagueCareer }) {
  const [all, setAll] = useState(false);
  const { atlas } = career;
  const cells = [
    { value: String(s.games), label: s.games === 1 ? "Game" : "Games" },
    s.kda !== undefined && { value: s.kda.toFixed(1), label: "KDA" },
    s.killShare !== undefined && {
      value: `${Math.round(s.killShare * 100)}%`,
      label: "Kill share",
    },
    s.csPerGame !== undefined && { value: short(s.csPerGame), label: "CS a game" },
    s.goldPerGame !== undefined && { value: short(s.goldPerGame), label: "Gold a game" },
    s.damagePerGame !== undefined && {
      value: short(s.damagePerGame),
      label: "Damage a game",
    },
  ].filter((c): c is { value: string; label: string } => !!c);
  const events = all ? s.events : leading(s.events, s.kept);
  return (
    <section className="bx-ss">
      <header>
        <b>{s.year}</b>
        {s.best ? (
          <span className="bx-cr-best" data-k={s.best.rank === 1 ? "won" : undefined}>
            {s.best.rank === 1 ? <Trophy size={14} aria-hidden /> : null}
            <b>{s.best.place}</b>
            <span>{s.best.name}</span>
          </span>
        ) : null}
      </header>
      {s.games ? (
        <div className="bx-cr-nums">
          {cells.map((c) => (
            <span key={c.label}>
              <b>{c.value}</b>
              {c.label}
            </span>
          ))}
        </div>
      ) : null}
      {s.teams.map((t) => {
        const roles = [
          ...new Set(
            s.events.filter((e) => e.teamName === t.teamName).flatMap((e) => e.role ?? []),
          ),
        ];
        return (
          <div key={t.teamName} className="bx-ss-team">
            <CareerTeam
              atlas={atlas}
              team={t}
              span={spanOf(career.spans, t, s.year)}
              year={s.year}
              role={roles.join(", ") || undefined}
            />
          </div>
        );
      })}
      <div className="bx-cr-evs">
        {events.map((e) => (
          <CareerEventRow
            key={e.key}
            e={e}
            atlas={atlas}
            kept={s.kept.has(e.key)}
            named={s.teams.length > 1}
          />
        ))}
      </div>
      {s.events.length > SEASON_EVENTS ? (
        <button
          type="button"
          className="bx-cr-more"
          aria-expanded={all}
          onClick={() => setAll(!all)}
        >
          {all ? "Fewer events" : `All ${s.events.length} events`}
          <ChevronDown
            size={15}
            aria-hidden
            className="bx-mv-more"
            data-open={all ? "" : undefined}
          />
        </button>
      ) : null}
    </section>
  );
}

/**
 * A League player's whole career from Leaguepedia, season by season: the teams with their days
 * and renames, the role, every event with the team's place and the player's numbers, and the
 * season's totals and best place.
 */
function CareerSeasons({
  career,
  kept,
}: {
  career: LeagueCareer;
  kept: (e: CareerEvent) => boolean;
}) {
  const [all, setAll] = useState(false);
  const seasons = careerSeasons(career.events, kept);
  if (!seasons.length) return null;
  const shown = all ? seasons : seasons.slice(0, 3);
  return (
    <>
      <h2 className="bx-h2">
        Career
        <small>since {seasons.at(-1)!.year}</small>
        {seasons.length > 3 ? (
          <More open={all} count={seasons.length} onClick={() => setAll(!all)} />
        ) : null}
      </h2>
      <div className="bx-ss-list">
        {shown.map((s) => (
          <CareerSeason key={s.year} s={s} career={career} />
        ))}
      </div>
      <p className="bx-pp-src">
        <a
          href={`https://lol.fandom.com/wiki/${encodeURIComponent(career.page.replace(/ /g, "_"))}`}
          target="_blank"
          rel="noreferrer"
        >
          Career from Leaguepedia
        </a>
      </p>
    </>
  );
}

export function PlayerPage({ playerId }: { playerId: string }) {
  const board = useBoard(playerId, { side: playerId });
  const { atlas, now } = board;
  const wide = useWide();
  const player = atlas.player(playerId);
  const career = useCareer(atlas, player?.id);
  // A League player's whole career, where the store has it from Leaguepedia.
  const league = useLeagueCareer(atlas, player?.id, player?.discipline).career;
  // League and Dota 2: how they played over the last 12 months, by role (PLAYER-RATINGS.md §7.2).
  const perf = usePerformance(atlas, player);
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
  const stint = atlas.world.stints.find((s) => s.playerId === player.id && !s.to);
  const team = stint ? atlas.team(stint.teamId) : undefined;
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
  const live = matches.filter((m) => m.status === "live");
  const next = matches.filter((m) => m.status === "scheduled").slice(0, 3);
  const done = matches.filter((m) => m.status === "finished").reverse();
  const lane = (role: string) => {
    const at = ["top", "jungle", "mid", "bot", "support"].indexOf(positionOf(role) ?? "");
    return at < 0 ? 9 : at;
  };
  const mates = team
    ? atlas
        .roster(team.id)
        .filter((r) => r.player.id !== player.id)
        .sort((x, y) => lane(x.stint.role) - lane(y.stint.role))
    : [];
  const events = eventsOf(board, subject, player.discipline, matches);
  // A League stretch the records show only from their first day begins where Leaguepedia dates
  // the join, as on the team's page.
  const tenures = withStintDates(career.tenures, stint ? [stint] : [], player.discipline);
  const seasons = stretchSeasons(board, player, tenures, own, team ? [] : events);
  const front = live[0] ?? next[0];
  const rank = rankOf(atlas, player.discipline, player.id);
  const teamRank = team ? rankOf(atlas, team.discipline, team.id) : undefined;
  const role = stint?.role || player.role;
  // Since when the player is in the team, as far as it is known.
  const tenure = team ? tenures.find((t) => t.team === team.id && !t.to) : undefined;
  // Leaguepedia's career dates the join of the stretch going on, renames and all (T1 since SK
  // Telecom T1); otherwise the line-up and the roster history say what they know.
  const joined = team
    ? league?.spans.find((s) => !s.to && s.from && (s.team === team.id || s.current))?.from
    : undefined;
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
  const lately = new Date(now - 120 * 86_400_000).toISOString().slice(0, 10);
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
  const run = current
    ? own.filter(
        (m) => m.tournamentId === current.tournamentId && m.status === "finished" && !m.veiled,
      )
    : [];
  // In a field of many (a Trackmania cup) it is the place, or that they still race.
  const fieldView = current && current.sides.length > 2 ? board.view(current) : undefined;
  const placed = fieldView ? fieldPlace(fieldView, player.id) : undefined;
  const standing = fieldView
    ? placed || fieldView.live
      ? {
          value: placed ? ordinal(placed) : "Racing",
          label: `In ${fieldView.where}`,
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
  const figs = [
    ...(player.rating
      ? [{ value: player.rating.value, label: `${player.rating.system} rating` }]
      : []),
    ...(rank
      ? [
          {
            value: `#${rank}`,
            label: rankingLabel(atlas, player.discipline),
            to: { discipline: player.discipline },
          },
        ]
      : []),
    ...(standing ? [standing] : []),
    // What the source's lines add up to: its own rating of the player, or kills and assists a death.
    ...(form ? [{ value: form.value, label: `${form.label.replace(/,/, " over")}` }] : []),
    ...(totals && rocket
      ? [
          { value: totals.goals!, label: "Goals" },
          { value: totals.saves!, label: "Saves" },
          { value: totals.score!, label: "Score a game" },
          { value: totals.games, label: `${discipline.unit.many} on record` },
        ]
      : totals
        ? [
            {
              value: `${totals.kills}/${totals.deaths}/${totals.assists}`,
              label: "Kills, deaths, assists",
            },
          ]
        : []),
    ...(totals?.adr !== undefined
      ? [{ value: Math.round(totals.adr), label: "Damage a round" }]
      : []),
  ];
  const follow = (
    <>
      <FollowButton follow={{ kind: "player", id: player.id }} name={player.handle} />
      <CompareLink a={player.id} />
    </>
  );
  // Someone who plays alone has no team beside the results: what is coming stands there instead.
  const coming =
    live.length || next.length ? (
      <>
        <h2 className="bx-h2">{live.length ? "On now and next" : "Next"}</h2>
        <div className="bx-rows">
          {[...live, ...next].map((m) => (
            <MatchRow key={m.id} match={m} board={board} day star={false} />
          ))}
        </div>
      </>
    ) : null;

  return (
    <>
      <Back parent={team ? { kind: "team", id: team.id } : undefined} />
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
                  !team && { label: "Game", value: discipline.name },
                  countryFact(player.country),
                  ageFact(player.born, now),
                  !!role && { label: "Role", value: <Role role={role} /> },
                ]}
              />
              {player.discipline === "chess" ? <ClubChip player={player} atlas={atlas} /> : null}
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
          {front ? <NowStrip match={front} board={board} subject={subject} /> : null}
        </div>
      </TopCard>

      <Events
        lines={events}
        now={now}
        label={team && teamSide ? `With ${teamSide.name}` : undefined}
      />

      <div className={team || (coming && wide) ? "bx-cols2" : undefined}>
        <div>
          {/* On a phone, what is coming stands before the run and the results. */}
          {!team && !wide ? coming : null}
          {team ? null : <Run board={board} player={player} own={own} />}
          {player.discipline === "chess" ? <ChessRatings id={player.id} now={now} /> : null}
          {team ? coming : null}
          {done.length ? (
            <>
              <h2 className="bx-h2">
                Results
                {team ? <small>with {plainName(atlas, team.id)}</small> : null}
              </h2>
              <div className="bx-rows">
                {done.slice(0, team ? 6 : 8).map((m) => (
                  <MatchRow key={m.id} match={m} board={board} day star={false} />
                ))}
              </div>
            </>
          ) : null}
          {figs.length > 3 ? (
            <>
              <h2 className="bx-h2">
                Numbers
                <small>{team ? `with ${plainName(atlas, team.id)}` : "on record"}</small>
              </h2>
              <div className="bx-panel">
                {figs.map((f) => (
                  <div key={f.label} className="bx-pp-bm">
                    <b>{f.label}</b>
                    <span />
                    <span>{f.value}</span>
                  </div>
                ))}
              </div>
            </>
          ) : null}
          {perf ? <PerformanceBlock perf={perf} /> : null}
          {league ? (
            <CareerSeasons career={league} kept={kept} />
          ) : (
            <Seasons seasons={seasons} atlas={career.atlas} player={player} unit={unit} />
          )}
        </div>
        <div>
          {team && teamSide ? (
            <>
              <h2 className="bx-h2">Team</h2>
              <Go
                to={{ kind: "team", id: team.id }}
                className="bx-pp-tcard"
                style={{ "--pp-c": teamSide.color } as CSSProperties}
              >
                <Disc side={teamSide} size={52} />
                <span>
                  <b>{team.name}</b>
                  <span className="bx-pp-meta">
                    {role ? <Role role={role} /> : <small>{discipline.name}</small>}
                    {since ? <small>{since}</small> : null}
                  </span>
                  {contract ? (
                    <span className="bx-sq-chips">
                      <i data-k={contract.k} title={contract.title}>
                        {contract.text}
                      </i>
                    </span>
                  ) : null}
                </span>
                {teamRank ? (
                  <span className="bx-pp-out">
                    <b>#{teamRank}</b>
                    <small>{rankingLabel(atlas, team.discipline)}</small>
                  </span>
                ) : (
                  <ChevronRight size={18} aria-hidden />
                )}
              </Go>
            </>
          ) : null}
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
              <h2 className="bx-h2">
                Team-mates
                <small>
                  with {player.handle} at {plainName(atlas, team?.id)}
                </small>
              </h2>
              <div className="bx-panel">
                {mates.map(({ player: mate, stint: theirs }) => (
                  <PersonRow
                    key={mate.id}
                    atlas={atlas}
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
      {player.imageCredit ? (
        <p className="bx-pp-src">Picture: {player.imageCredit.replace(/\s*<[^>]*>/g, "")}</p>
      ) : null}
    </>
  );
}
