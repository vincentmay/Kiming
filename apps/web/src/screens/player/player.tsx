import {
  type Atlas,
  type CareerEvent,
  type CareerSpan,
  type Match,
  type Player,
  type SeasonLine,
  type Stint,
  type Tenure,
  inkFor,
  lastDayOf,
  ordinal,
  playerTotals,
  seasonsOf,
  signatureOf,
} from "@bearing/domain";
import { Link } from "@tanstack/react-router";
import { ArrowUpRight, ChevronDown, ChevronRight, Trophy } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { CLUB_ORGS, orgOfPlayer } from "@bearing/domain/seasons";
import { countryOfFederation } from "@bearing/domain/lichess";
import type { PersonCard } from "@bearing/domain/chess-history";
import { useFidePlayer, useFideTop } from "~/data/fide";
import { shownName, usePerson, usePlayerHistory } from "~/data/history";
import { withheldOf } from "~/viewer/hidden-scores";
import { usePerformance } from "~/data/performance";
import { useChampionPool } from "~/data/pool";
import { type LeagueCareer, useLeagueCareer } from "~/data/careers";
import { useCareer, useTeamHistory } from "~/data/rosters";
import { didWin, nearest, scoreLine } from "~/view/live";
import { useFold } from "~/ui/kept";
import { type Board, useBoard } from "~/view/board";
import { useWide } from "~/ui/wide";
import { CompareLink } from "~/screens/compare/compare";
import { ChessRatings, useRatingStrip } from "./chess-ratings";
import { ChessHistory } from "./chess-history";
import { Back } from "~/parts/back";
import { Go } from "~/parts/go";
import { useVisit } from "~/viewer/visit";
import { type SideView, fieldPlace, memberOf, plainName, sideOf, standIn } from "~/view/side";
import { More } from "~/ui/more";
import { contractChip, SquadMoveRow, wikiPage } from "~/parts/roster/squad";
import { startDay, startUnknown } from "~/view/tenure";
import { teamSide as namedSide } from "~/view/team-side";
import { PerformanceBlock } from "./performance";
import { useHistory } from "~/data/meetings";
import { EventResults } from "~/parts/record/event-results";
import { eventsOf, points } from "~/view/past-events";
import { CardSky, light } from "~/ui/sky/sky";
import { ChessIdle } from "~/parts/ratings/marks";
import { sinceOf, sinceWords } from "~/view/since";
import { countryFact, type Fact, Facts } from "~/parts/people/facts";
import { FORM_FROM, formOf } from "~/view/form";
import { Figures } from "~/parts/people/figures";
import { FollowButton } from "~/parts/follow/button";
import { NowStrip } from "~/parts/people/now-strip";
import { PersonRow } from "~/parts/people/person-row";
import { lineupOf, peopleOf, withStintDates } from "~/view/lineup";
import { rankOf } from "~/view/ranking-systems";
import { Champ, Role } from "~/parts/marks/champion";
import { Disc } from "~/parts/marks/disc";
import { Later } from "~/parts/score/score";
import { fact, Meta } from "~/ui/facts";
import { Ping } from "~/ui/ping";
import { Problem } from "~/ui/problem";
import { TopCard } from "~/ui/sky/top-card";
import { Waiting } from "~/ui/waiting";
import { rankingLabel } from "~/view/ranking-systems";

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

/** An event that is one long match (a world championship) is told game by game. */
function OneMatch({ board, player, own }: { board: Board; player: Player; own: Match[] }) {
  const current = own.find((m) => m.status === "live") ?? own.find((m) => m.status === "scheduled");
  const event = (current ?? own.at(-1))?.tournamentId;
  const games = own.filter((m) => m.tournamentId === event && m.sides.length === 2);
  const only = games.length === 1 ? games[0]! : undefined;
  return only && only.bestOf > 2 && !only.veiled ? (
    <MatchRun
      board={board}
      player={player}
      match={only}
      name={board.atlas.tournament(only.tournamentId)?.name}
    />
  ) : null;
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
  return (
    <>
      <h2 className="bx-h2">
        Champions
        <small>Most played in {year}</small>
      </h2>
      <div className="bx-panel bx-pl-pool" role="table" aria-label={`Champions played in ${year}`}>
        <div className="bx-pl-pool-h" role="row">
          <span role="columnheader">Champion</span>
          <span role="columnheader">Games</span>
          <span role="columnheader">Won</span>
        </div>
        {pool.map((p) => {
          const art = filed.get(p.champion);
          const rate = p.games ? Math.round((p.wins / p.games) * 100) : 0;
          return (
            <div key={p.champion} className="bx-pl-pool-r" role="row">
              <span role="rowheader">
                <Champ
                  // A champion in none of Bearing's drafts is looked for under its plain name,
                  // which is where most are filed.
                  champion={{
                    name: p.champion,
                    key: art?.key ?? p.champion.replace(/[^A-Za-z]/g, ""),
                  }}
                  patch={art?.patch ?? anyPatch}
                  size={30}
                />
                <b>{p.champion}</b>
              </span>
              <span role="cell">{p.games}</span>
              {/* The bar is the share won, nothing else: how often it was played is the number. */}
              <span role="cell" className="bx-pl-rate" title={`${p.wins} of ${p.games} won`}>
                <i aria-hidden>
                  <i style={{ width: `${rate}%` }} />
                </i>
                <b>{rate}%</b>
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
/** Whether a picture came: one that did not is not credited to anybody. */
function useShown(url: string | undefined): boolean {
  const [shown, setShown] = useState<string>();
  useEffect(() => {
    if (!url) return;
    const image = new Image();
    image.onload = () => setShown(url);
    image.src = url;
    return () => {
      image.onload = null;
    };
  }, [url]);
  return !!url && shown === url;
}

function Listed({ id }: { id: string }) {
  const { player, waiting } = useFidePlayer(id);
  const place = useFideTop(true)?.standard.find((p) => p.id === id)?.rank;
  const shown = useShown(player?.imageLarge ?? player?.image);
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
              figs={[
                // The three lists side by side are the card below.
                ...player.ratings
                  .slice(0, 1)
                  .map((r) => ({ value: r.value, label: `FIDE ${r.label.toLowerCase()} rating` })),
                ...(place
                  ? [
                      {
                        value: `#${place}`,
                        label: "FIDE classical ranking",
                        to: { discipline: "chess", at: id },
                      },
                    ]
                  : []),
              ]}
            />
            <div className="bx-eh-acts">
              <FollowButton follow={{ kind: "player", id }} name={player.name} />
              <CompareLink a={id} />
            </div>
          </div>
        </div>
      </TopCard>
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
        {lichess && shown && player.credit ? <span>Picture: {player.credit}</span> : null}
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

/**
 * A player's career as its stretches, the latest first: the team, the role there, and the years
 * from the first to the last ("2018–now"). Only the years are said: whether a day is a join or a
 * first match on record is the team page's to tell. A start that is only where Kiming's records
 * begin is left open ("until 2022").
 */
function Stretches({ atlas, tenures }: { atlas: Atlas; tenures: Tenure[] }) {
  const [all, setAll] = useFold("stretches");
  const year = (day: string) => day.slice(0, 4);
  const came = (t: Tenure) => {
    const start = startDay(t);
    return !!start && tenures.some((o) => o.team !== t.team && !!o.to && o.to <= start);
  };
  // A few days beside the team they play for (an all-star side, a guest at a show match) is no
  // step of a career.
  const guest = (t: Tenure) => {
    const start = startDay(t);
    return (
      !!t.to &&
      (startUnknown(t, came(t)) ||
        !start ||
        Date.parse(t.to) - Date.parse(start) < 60 * 86_400_000) &&
      tenures.some(
        (o) =>
          o.team !== t.team &&
          (startDay(o) ?? "9999") <= (start ?? t.to!) &&
          (o.to ?? "9999") >= t.to!,
      )
    );
  };
  const rows = tenures
    .filter((t) => !guest(t))
    .map((t) => {
      const start = startUnknown(t, came(t)) ? undefined : startDay(t);
      const from = start ? year(start) : undefined;
      const to = t.to ? year(t.to) : "now";
      return {
        t,
        at: t.to ?? "9999",
        years: from ? (from === to ? from : `${from}–${to}`) : t.to ? `until ${to}` : "now",
      };
    })
    .sort(
      (x, y) =>
        y.at.localeCompare(x.at) || (startDay(y.t) ?? "").localeCompare(startDay(x.t) ?? ""),
    );
  // One stretch, still going on, is what the top card says already.
  if (!rows.length || (rows.length === 1 && !rows[0]!.t.to)) return null;
  const shown = all ? rows : rows.slice(0, 5);
  return (
    <>
      <h2 className="bx-h2">
        Career
        {rows.length > 5 ? (
          <More open={all} count={rows.length} onClick={() => setAll(!all)} />
        ) : null}
      </h2>
      <div className="bx-panel bx-pl-car">
        {shown.map(({ t, years }) => {
          const side = sideOf(atlas, t.team);
          return (
            <Go key={t.id} to={{ kind: "team", id: t.team }} className="bx-pl-st">
              <Disc side={side} size={30} />
              <b>{side.name}</b>
              {t.role ? <Role role={t.role} /> : <span />}
              <span className="bx-pl-yrs">{years}</span>
            </Go>
          );
        })}
      </div>
    </>
  );
}

/** A figure of a row with its word under it: "38" over "Kills". */
function Cell({ value, label, dim }: { value: ReactNode; label: string; dim?: boolean }) {
  return (
    <span className="bx-pl-c" data-dim={dim ? "" : undefined}>
      <b>{value}</b>
      <small>{label}</small>
    </span>
  );
}

/** What a player did in one match: their lines of its maps or games, added up. */
function ownFigures(match: Match, playerId: string, patch: string | undefined): ReactNode[] {
  const lines = match.games.flatMap((g) => g.lines?.filter((l) => l.playerId === playerId) ?? []);
  if (!lines.length) return [];
  const sum = (f: (l: (typeof lines)[number]) => number | undefined) =>
    lines.reduce((n, l) => n + (f(l) ?? 0), 0);
  if (lines.some((l) => l.goals !== undefined))
    return [
      <Cell key="g" value={sum((l) => l.goals)} label="Goals" />,
      <Cell key="a" value={sum((l) => l.assists)} label="Assists" />,
      <Cell key="s" value={sum((l) => l.saves)} label="Saves" />,
      <Cell key="h" value={sum((l) => l.shots)} label="Shots" />,
    ];
  const rated = lines.filter((l) => l.rating !== undefined);
  const champions = [...new Set(lines.flatMap((l) => l.champion ?? []))];
  return [
    ...(champions.length
      ? [
          <span key="c" className="bx-pl-champs" aria-label={`Played ${champions.join(", ")}`}>
            {champions.slice(0, 5).map((name) => (
              <Champ
                key={name}
                champion={{ name, key: name.replace(/[^A-Za-z]/g, "") }}
                patch={patch}
                size={24}
              />
            ))}
          </span>,
        ]
      : []),
    <Cell key="k" value={sum((l) => l.kills)} label="Kills" />,
    <Cell key="d" value={sum((l) => l.deaths)} label="Deaths" />,
    <Cell key="a" value={sum((l) => l.assists)} label="Assists" />,
    ...(rated.length
      ? [
          <Cell
            key="r"
            value={(rated.reduce((n, l) => n + l.rating!, 0) / rated.length).toFixed(2)}
            label="Map rating"
          />,
        ]
      : []),
  ];
}

/** The names of the figures over their columns, said once; a phone says them in each row. */
function FiguresHead({ matches, playerId }: { matches: Match[]; playerId: string }) {
  const lines = matches.flatMap((m) =>
    m.games.flatMap((g) => g.lines?.filter((l) => l.playerId === playerId) ?? []),
  );
  if (!lines.length) return null;
  const names = lines.some((l) => l.goals !== undefined)
    ? ["Goals", "Assists", "Saves", "Shots"]
    : [
        ...(lines.some((l) => l.champion) ? ["Champions"] : []),
        "Kills",
        "Deaths",
        "Assists",
        ...(lines.some((l) => l.rating !== undefined) ? ["Map rating"] : []),
      ];
  return (
    <div className="bx-pl-row bx-pl-head" aria-hidden>
      <span />
      <span />
      <span className="bx-pl-cells">
        <span>Result</span>
        {names.map((n) => (
          <span key={n}>{n}</span>
        ))}
      </span>
    </div>
  );
}

const TIERS = ["S", "A", "B", "C", "D"];

/**
 * One match as the player's own row: the day, whom it was against (or which race), and what the
 * player did in it. In a team: won or lost with the series' score from their side, then their
 * own figures. Alone in a game of two: the colour played (chess) and the result. In a field of
 * many: their own place of how many, never the names of others.
 */
function OwnRow({
  board,
  match,
  player,
  subject,
}: {
  board: Board;
  match: Match;
  player: Player;
  /** Whose side the player is on: their team, or themselves. */
  subject: string;
}) {
  const { atlas, times } = board;
  const view = board.view(match);
  const live = match.status === "live";
  const done = match.status === "finished";
  const me = match.sides.findIndex((s) => s.competitorId === subject);
  const two = !view.solo && view.sides.length === 2;
  const other = two ? view.sides[1 - Math.max(0, me)] : undefined;
  const hidden = view.veiled && match.status !== "scheduled";
  const cells: ReactNode[] = [];
  if (two) {
    // Chess: who has white is the first game's to say, else the side named first.
    if (player.discipline === "chess" && match.bestOf <= 1) {
      const white = (match.games[0]?.firstSide ?? 0) === me;
      cells.push(
        <span key="col" className="bx-pl-col" data-w={white ? "" : undefined}>
          <i aria-hidden />
          {white ? "White" : "Black"}
        </span>,
      );
    }
    const score = scoreLine(match).split("–");
    // A game of chess is written White's result first ("0–1": Black won), whoever's page it is.
    const chessGame = player.discipline === "chess" && match.bestOf <= 1;
    const whiteAt = match.games[0]?.firstSide ?? 0;
    const mine = chessGame
      ? (whiteAt === 1 ? [...score].reverse() : score).join("–")
      : (me === 1 ? [...score].reverse() : score).join("–");
    const won = done ? didWin(match, subject) : undefined;
    if (hidden) cells.push(<Later key="res" id={match.id} />);
    else if (done)
      cells.push(
        <Cell
          key="res"
          value={won === "draw" ? "Draw" : won ? "Won" : "Lost"}
          label={mine}
          dim={won === false}
        />,
      );
    else if (live) cells.push(<Cell key="res" value={mine} label="so far" />);
    else cells.push(<Cell key="res" value={times.clock(match.scheduledAt)} label="Starts" />);
    if (done && !hidden && subject !== player.id) {
      const patch = match.games.find((g) => g.draft?.patch)?.draft?.patch;
      cells.push(...ownFigures(match, player.id, patch));
    }
  } else {
    const field = match.sides.length;
    const place = fieldPlace(view, player.id);
    if (hidden) cells.push(<Later key="res" id={match.id} />);
    else if (place)
      cells.push(
        <Cell
          key="res"
          value={ordinal(place)}
          label={live && view.race !== "knockout" ? `of ${field} now` : `of ${field}`}
        />,
      );
    else if (live)
      // Of a knockout, nobody without a place is out yet: they are one of those left.
      cells.push(
        view.race === "knockout" ? (
          <Cell
            key="res"
            value="Still in"
            label={`of ${field - (match.ranking?.length ?? 0)} left`}
          />
        ) : (
          <Cell key="res" value="Racing" label={`${field} began`} />
        ),
      );
    else if (!done)
      cells.push(<Cell key="res" value={times.clock(match.scheduledAt)} label="Starts" />);
  }
  const event = atlas.tournamentOf(match);
  return (
    <Link
      to="/match/$matchId"
      params={{ matchId: match.id }}
      className="bx-pl-row"
      data-s={live ? "live" : done ? "done" : "next"}
      data-figs={cells.length > 2 ? "" : undefined}
    >
      <span className="bx-pl-when">
        {live ? (
          <>
            <Ping />
            Live
          </>
        ) : (
          times.date(match.scheduledAt).replace(/^\S+ /, "")
        )}
      </span>
      <span className="bx-pl-who">
        <b>
          {other ? (
            <>
              <Disc side={other} size={22} />
              <span>{other.name}</span>
            </>
          ) : (
            <span>{view.where}</span>
          )}
        </b>
        <Meta facts={[fact.lead(event.short || event.name), two ? view.where : ""]} />
      </span>
      <span className="bx-pl-cells">{cells}</span>
    </Link>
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

type Places = { team: string; member?: unknown; moves: { kind: string; date: string }[] }[];

/** The day a team the player is no longer in announced that they left. */
const leftOn = (places: Places, team: string | undefined) =>
  places
    .find((p) => p.team === team && !p.member)
    ?.moves.filter((m) => m.kind === "leave")
    .map((m) => m.date)
    .sort()
    .at(-1);

/** The career's pages run behind the news: a stretch still open there ends on the announced day. */
function withLeaves(career: LeagueCareer | undefined, places: Places): LeagueCareer | undefined {
  if (!career) return undefined;
  return {
    ...career,
    spans: career.spans.map((s) => {
      const to = s.to ? undefined : leftOn(places, s.team);
      return to && to > (s.from ?? "") ? { ...s, to, current: false } : s;
    }),
  };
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
  const [all, setAll] = useFold(`season-${s.year}`);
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
  const [all, setAll] = useFold("careerSeasons");
  // A show match is played for a side made up for the day: no part of a career.
  const seasons = careerSeasons(
    career.events.filter((e) => !/^show/i.test(e.level ?? "")),
    kept,
  );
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

/** The events and results of a player's team, as its own page lists them. */
function TeamBefore({
  board,
  team,
  since = "",
  hide,
}: {
  board: Board;
  team: NonNullable<ReturnType<Board["atlas"]["team"]>>;
  /** The day the player joined, where it is known: nothing before it is theirs. */
  since?: string;
  hide: boolean;
}) {
  const { atlas } = board;
  const older = useHistory(team.id)
    .filter((p) => !atlas.match(p.id) && p.at >= since)
    .sort((a, b) => b.at.localeCompare(a.at));
  const all = atlas.matchesFor(team.id).filter((m) => m.scheduledAt >= since);
  return (
    <EventResults
      board={board}
      lines={eventsOf(board, team.id, team.discipline, all, hide ? [] : older).filter(
        (line) => lastDayOf(atlas, line.t) >= since.slice(0, 10),
      )}
      done={all.filter((m) => m.status === "finished").reverse()}
      older={older}
      subject={team.id}
      hide={hide}
      title={`${team.name}'s events and results`}
    />
  );
}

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
