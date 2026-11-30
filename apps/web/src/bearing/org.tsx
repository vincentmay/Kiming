import "./pages-people.css";
import "./pages-org.css";
import { CompareLink } from "./compare";
import { type Follow, type Match, type Player, type Team, ordinal } from "@bearing/domain";
import type { Rated } from "@bearing/domain/rating";
import { type ClubLine, clubTable } from "@bearing/domain/seasons";
import { Link } from "@tanstack/react-router";
import { ChevronRight, Star, Trophy } from "lucide-react";
import { type CSSProperties, type ReactNode, useMemo } from "react";
import { useToggleFollow } from "../lib/account";
import { useRatings } from "../lib/ratings";
import { useSeasonBook, useSeasons } from "../lib/seasons";
import { achievements, didWin, scoreLine } from "../lib/view";
import { useAtlas } from "../lib/world";
import { type Board, useBoard } from "./board";
import { Back, Go, useVisit } from "./links";
import { memberOf, plainName, sideOf } from "./model";
import { type Org, answersTo, orgSide, signedTo, useOrgWorld } from "./orgs";
import { MatchRow } from "./rows";
import { CardSky, light } from "./sky";
import { Figures, NowStrip, lineupOf, rankOf } from "./team";
import { Disc, Meta, Ping, Problem, TopCard, Waiting, fact } from "./ui";
import { rankingLabel } from "./systems";

const MONEY = new Intl.NumberFormat("en", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});

/** Where a team stands in its game: Valve's world ranking where it has one, else Kiming's rating. */
function standingOf(board: Board, team: Team, rating: Rated | undefined) {
  const rank = rankOf(board.atlas, team.discipline, team.id);
  if (rank) return { n: rank, label: rankingLabel(board.atlas, team.discipline), kiming: false };
  if (rating?.rank) return { n: rating.rank, label: "Kiming rating", kiming: true };
  return undefined;
}

/** One line on what a team is doing: playing now, its next match, or how its last one went. */
function statusOf(board: Board, team: Team): { k: string; text: ReactNode } {
  const { atlas, now, times } = board;
  const all = atlas.matchesFor(team.id);
  const against = (m: Match) => {
    const other = m.sides.find((s) => s.competitorId !== team.id)?.competitorId;
    return m.sides.length === 2
      ? `against ${other ? plainName(atlas, other) : "a team to come"}`
      : "";
  };
  const live = all.find((m) => m.status === "live");
  if (live) return { k: "live", text: `Live ${against(live)}` };
  const next = all.find((m) => m.status === "scheduled");
  if (next)
    return {
      k: "next",
      text: `${times.day(next.scheduledAt, now)} ${times.clock(next.scheduledAt)} ${against(next)}`,
    };
  const last = all.filter((m) => m.status === "finished").at(-1);
  if (last) {
    const won = last.veiled ? undefined : didWin(last, team.id);
    const me = last.sides.findIndex((s) => s.competitorId === team.id);
    const line = scoreLine(last).split("–");
    const score = me === 1 ? line.reverse().join("–") : line.join("–");
    const how =
      won === true ? `Won ${score}` : won === false ? `Lost ${score}` : won ? "Drew" : "Played";
    return {
      k: "last",
      text: (
        <Meta facts={[fact.lead(`${how} ${against(last)}`), times.day(last.scheduledAt, now)]} />
      ),
    };
  }
  return { k: "none", text: "No matches lately" };
}

/** A team of the organisation as a card: its game, where it stands there, what it is doing. */
function TeamCard({ team, board, rating }: { team: Team; board: Board; rating?: Rated }) {
  const { atlas } = board;
  const side = sideOf(atlas, team.id);
  const d = atlas.discipline(team.discipline);
  const place = standingOf(board, team, rating);
  const status = statusOf(board, team);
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
      <span className="bx-og-st" data-k={status.k}>
        {status.k === "live" ? <Ping /> : null}
        {status.text}
      </span>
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

/** Each team's line-up, game by game, and the chess players the organisation has signed. */
function LineUps({ board, teams, org }: { board: Board; teams: Team[]; org: Org }) {
  const { atlas } = board;
  const rows = teams.flatMap((team) => {
    const { playing } = lineupOf(atlas.roster(team.id), atlas.matchesFor(team.id));
    return playing.length
      ? [
          {
            key: team.id,
            game: atlas.discipline(team.discipline).name,
            team: team.id,
            players: playing.map((p) => p.player),
          },
        ]
      : [];
  });
  const chess = signedTo(atlas, org);
  if (chess.length)
    rows.push({ key: "chess", game: atlas.discipline("chess").name, team: "", players: chess });
  if (!rows.length) return null;
  return (
    <>
      <h2 className="bx-h2">
        Players
        <small>{rows.reduce((n, r) => n + r.players.length, 0)} in all</small>
      </h2>
      <div className="bx-panel bx-og-lus">
        {rows.map((r) => (
          <div key={r.key} className="bx-og-lu">
            <small>{r.game}</small>
            <div>
              {r.players.map((p) => (
                <PlayerChip key={p.id} board={board} player={p} team={r.team || undefined} />
              ))}
            </div>
          </div>
        ))}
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
  const { reads, atlas } = useSeasons(board.atlas, seasons, board.now);
  return useMemo(() => {
    if (!org) return [];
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
  }, [reads, atlas, org]);
}

/** Where the organisation stands in a Club Championship: its place, its prize, its games. */
function CupCard({ cup, board }: { cup: Cup; board: Board }) {
  const { atlas } = board;
  return (
    <>
      <h2 className="bx-h2">
        {cup.name}
        <small>Club Championship</small>
        <Link to="/season/$seasonId" params={{ seasonId: cup.season }}>
          Standings
          <ChevronRight size={15} aria-hidden />
        </Link>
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
        {cup.line ? (
          <span className="bx-og-cup-f">
            <b className="bx-num">{cup.line.points.toLocaleString("en")}</b>
            <small>Points in Kiming's games</small>
          </span>
        ) : null}
        {cup.line?.results.length ? (
          <span className="bx-og-cup-g">
            {cup.line.results.map((r) => (
              <span key={r.step} className="bx-og-chip" data-k={r.place === 1 ? "won" : undefined}>
                {atlas.discipline(r.game).short} {ordinal(r.place)}
              </span>
            ))}
          </span>
        ) : null}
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
  const ratings = useRatings(useMemo(() => teams.map((t) => t.id), [teams]));
  const cups = useCups(board, org);
  useVisit("organization", orgId, !!org);
  if (!org) {
    if (loading || own.loading) return <Waiting inner at="organisation" />;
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
  const next = matches.filter((m) => m.status === "scheduled").sort(byTime);
  const done = matches
    .filter((m) => m.status === "finished")
    .sort(byTime)
    .reverse();
  const front = live[0] ?? next[0];
  const subject = front?.sides.find((s) =>
    teams.some((t) => t.id === s.competitorId),
  )?.competitorId;
  const games = [...new Set(teams.map((t) => atlas.discipline(t.discipline).name))];
  if (signedTo(atlas, org).length && !games.includes(atlas.discipline("chess").name))
    games.push(atlas.discipline("chess").name);
  // The best place any of its teams holds, in Valve's ranking or Kiming's rating.
  const places = teams.flatMap((t) => {
    const p = standingOf(board, t, ratings.get(t.id));
    return p ? [{ ...p, team: t }] : [];
  });
  const best = places.sort((x, y) => x.n - y.n)[0];
  const titles = teams.reduce(
    (n, t) => n + achievements(atlas, t.id).filter((x) => x.p.rank === 1).length,
    0,
  );
  const cup = cups.find((c) => c.final);
  const figs = [
    ...(best
      ? [
          {
            value: `#${best.n}`,
            label: `${atlas.discipline(best.team.discipline).short} ${best.kiming ? "Kiming rating" : rankingLabel(atlas, best.team.discipline)}`,
            to: { discipline: best.team.discipline, kiming: best.kiming },
          },
        ]
      : []),
    ...(cup?.final
      ? [
          {
            value: ordinal(cup.final.rank),
            label: `${cup.name.replace(/^Esports World Cup/, "EWC")} clubs`,
          },
        ]
      : []),
    ...(titles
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
              <h1>{org.name}</h1>
              <p>{games.length ? games.join(", ") : "Organisation"}</p>
            </div>
            <Figures figs={figs} />
            <div className="bx-eh-acts">
              <OrgFollow org={org} teams={teams} />
              <CompareLink a={org.id} org />
            </div>
          </div>
          {front && subject ? <NowStrip match={front} board={board} subject={subject} /> : null}
        </div>
      </TopCard>

      {teams.length ? (
        <>
          <h2 className="bx-h2">
            {teams.length === 1 ? "Team" : "Teams"}
            <small>{games.length === 1 ? games[0] : `in ${games.length} games`}</small>
          </h2>
          <div className="bx-og-teams">
            {teams.map((t) => (
              <TeamCard key={t.id} team={t} board={board} rating={ratings.get(t.id)} />
            ))}
          </div>
        </>
      ) : loading ? (
        <Waiting inner at="teams" />
      ) : null}

      {cups.map((c) => (
        <CupCard key={c.season} cup={c} board={board} />
      ))}

      <div className="bx-cols2">
        <div>
          {live.length || next.length ? (
            <>
              <h2 className="bx-h2">{live.length ? "On now and next" : "Next"}</h2>
              <div className="bx-rows">
                {[...live, ...next].slice(0, 6).map((m) => (
                  <MatchRow key={m.id} match={m} board={board} day />
                ))}
              </div>
            </>
          ) : null}
          {done.length ? (
            <>
              <h2 className="bx-h2">Results</h2>
              <div className="bx-rows">
                {done.slice(0, 6).map((m) => (
                  <MatchRow key={m.id} match={m} board={board} day />
                ))}
              </div>
            </>
          ) : null}
        </div>
        <div>
          <LineUps board={board} teams={teams} org={org} />
        </div>
      </div>
    </>
  );
}
