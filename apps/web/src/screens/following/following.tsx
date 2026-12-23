import "./following.css";

import { Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import type { DisciplineId, Follow, Match, Move } from "@bearing/domain";
import { useFidePlayer } from "~/data/fide";
import { useMoves } from "~/data/rosters";
import { FollowAlerts } from "~/parts/alerts/follow-alerts";
import { FollowingExtras } from "~/parts/alerts/subscribe";
import { FollowStar } from "~/parts/follow/star";
import { GameFollows } from "~/parts/game-picks";
import { Go } from "~/parts/go";
import { Disc } from "~/parts/marks/disc";
import { Flag } from "~/parts/marks/flag";
import { MoveRow } from "~/parts/roster/team-moves";
import { fact, Meta } from "~/ui/facts";
import { CardSky } from "~/ui/sky/sky";
import { TopCard } from "~/ui/sky/top-card";
import { type Board, useBoard } from "~/view/board";
import { fideSide } from "~/view/fide-side";
import { defined, type Target } from "~/parts/follow/targets";
import { isStale } from "~/view/upcoming";
import { counted } from "~/view/words";
import { FollowCard } from "./card";
import { standing, type Watch } from "~/parts/follow/standing";
import { useSuggestions } from "./suggested";
import { Suggestions } from "./suggestions";
import { target } from "~/parts/follow/targets";
import { HOUR } from "@bearing/domain/days";

function watch(board: Board, item: Target): Watch {
  const { atlas, now } = board;
  const relevant = atlas.world.matches.filter((m) => atlas.touches(m, item.follow));
  const byTime = (a: Match, b: Match) => a.scheduledAt.localeCompare(b.scheduledAt);
  const live = relevant.filter((m) => m.status === "live").sort(byTime);
  const next = relevant.filter((m) => m.status === "scheduled" && !isStale(m, now)).sort(byTime);
  const last = relevant
    .filter((m) => m.status === "finished")
    .sort(byTime)
    .at(-1);
  const focus = live[0] ?? next[0];
  // Of an event, what comes after is what begins later, and not a match played side by side.
  const rest = live.length ? next : next.slice(1);
  const after =
    item.follow.kind === "tournament"
      ? rest.find((m) => m.scheduledAt > (focus?.scheduledAt ?? ""))
      : rest[0];
  const left = next[0] ? Date.parse(next[0].scheduledAt) - now : Infinity;
  const state = live.length
    ? "live"
    : next[0]
      ? left <= HOUR
        ? "soon"
        : "next"
      : item.follow.kind === "tournament" && last
        ? "done"
        : "none";
  return { item, state, live, focus, after, last };
}

const ORDER = { live: 0, soon: 1, next: 2, done: 3, none: 4 } as const;

function byState(x: Watch, y: Watch): number {
  return (
    ORDER[x.state] - ORDER[y.state] ||
    (x.focus?.scheduledAt ?? "").localeCompare(y.focus?.scheduledAt ?? "")
  );
}

/** How far back a move is still news on Following: half a year. */
const RECENT_MOVES = 183 * 24 * 3600 * 1000;

/**
 * The latest moves that concern what the viewer follows: those of their teams, and of the teams
 * their players play for. A move of a team nobody here follows is news for that team's page.
 */
function FollowingMoves({ board }: { board: Board }) {
  const { now } = board;
  const followed = useMemo(() => {
    const teams = new Set<string>();
    const players = new Set<string>();
    for (const c of board.atlas.world.competitors) {
      if (!board.atlas.followsCompetitor(c.id)) continue;
      (c.kind === "team" ? teams : players).add(c.id);
    }
    for (const s of board.atlas.world.stints)
      if (players.has(s.playerId) && !s.to) teams.add(s.teamId);
    const games = [
      ...new Set(
        [...teams].flatMap((id) => {
          const team = board.atlas.team(id);
          return team ? [team.discipline] : [];
        }),
      ),
    ];
    return { games: games as DisciplineId[], teams: [...teams], players };
  }, [board.atlas]);
  const { moves, atlas } = useMoves(board.atlas, followed.games, followed.teams);
  const concerns = (m: Move) =>
    followed.players.has(m.player) ||
    followed.teams.includes(m.team) ||
    (!!m.other && followed.teams.includes(m.other));
  const lists = followed.games
    .map((game) => {
      // News, not history: a move of years ago is on the team's page, not here.
      const all = (moves.get(game) ?? []).filter(
        (m) =>
          concerns(m) &&
          atlas.player(m.player) &&
          atlas.team(m.team) &&
          Date.parse(m.date) >= now - RECENT_MOVES,
      );
      // A transfer is one row: the join, which shows where the player came from, says the leave.
      const list = all.filter(
        (m) =>
          m.kind === "join" ||
          !all.some(
            (j) =>
              j.kind === "join" &&
              j.player === m.player &&
              j.other === m.team &&
              j.team === m.other,
          ),
      );
      return { game, list: list.slice(0, 5) };
    })
    .filter((g) => g.list.length);
  if (!lists.length) return null;
  return (
    <>
      <h2 className="bx-h2">Latest moves</h2>
      <div className="bx-mv-games">
        {lists.map(({ game, list }) => (
          <div key={game} className="bx-panel">
            {lists.length > 1 ? <h3 className="bx-mv-h">{atlas.discipline(game).name}</h3> : null}
            {list.map((m) => (
              <MoveRow key={m.id} move={m} atlas={atlas} now={now} />
            ))}
          </div>
        ))}
      </div>
    </>
  );
}

/** A followed chess player who is in no event Kiming has: who they are, and the star. */
function ListedRow({ id }: { id: string }) {
  const { player } = useFidePlayer(id);
  const name = player?.name ?? "Chess player";
  return (
    <div className="bx-prow">
      <Link to="/player/$playerId" params={{ playerId: id }}>
        <Disc size={30} side={fideSide(id, name, player)} />
        <span>
          <b>{name}</b>
          <small>
            <Flag country={player?.country} />
            <Meta facts={[fact.tag(player?.title), fact.num(player?.ratings[0]?.value)]} />
          </small>
        </span>
      </Link>
      <span className="bx-fc-end">
        <FollowAlerts follow={{ kind: "player", id }} name={name} />
        <FollowStar follow={{ kind: "player", id }} name={name} said />
      </span>
    </div>
  );
}

/** A followed organisation: a row with what is next for its teams. */
function WiderRow({ item, board }: { item: Target; board: Board }) {
  return (
    <div className="bx-prow">
      <Go to={item.follow}>
        {item.disc}
        <span>
          <b>{item.name}</b>
          <small>{standing(board, item.follow)}</small>
        </span>
      </Go>
      <span className="bx-fc-end">
        <FollowAlerts follow={item.follow} name={item.name} />
        <FollowStar follow={item.follow} name={item.name} said />
      </span>
    </div>
  );
}

export function Following() {
  const board = useBoard();
  const { atlas } = board;
  // The page keeps still while the viewer taps: what it opened with stays, let go of or not, and
  // a suggestion taken stays among the suggestions. Whatever else is followed meanwhile (from
  // search) joins at once.
  const [before] = useState(atlas);
  const suggested = useSuggestions(board, before);
  const taken = [...suggested.people, ...suggested.events].map((p) => p.follow);
  const now = atlas.world.follows;
  const is = (list: { kind: string; id: string }[], f: Follow) =>
    list.some((x) => x.kind === f.kind && x.id === f.id);
  const follows = [
    ...before.world.follows,
    ...now.filter((f) => !is(before.world.follows, f) && !is(taken, f)),
  ].filter((f) => f.kind !== "discipline");
  // What was followed by name: a team reached through an organisation is in the organisation's
  // card, not a second card of its own.
  const named = new Set(
    follows.filter((f) => f.kind === "team" || f.kind === "player").map((f) => f.id),
  );
  const competitors = atlas.world.competitors
    .filter((c) => named.has(c.id))
    .map((c) => target(atlas, { kind: c.kind, id: c.id }))
    .filter(defined);
  const of = (kind: Follow["kind"]) =>
    follows
      .filter((f) => f.kind === kind)
      .map((f) => target(atlas, f))
      .filter(defined);
  const events = of("tournament");
  const wider = of("organization");
  const listed = follows.filter(
    (f) => f.kind === "player" && f.id.startsWith("fide-") && !atlas.player(f.id),
  );
  const people = competitors.map((item) => watch(board, item)).sort(byState);
  const happenings = events.map((item) => watch(board, item)).sort(byState);
  // What the viewer follows now, each kind counted as followed: an organisation's teams come with
  // it and are not counted again.
  const many = (kind: Follow["kind"], one: string) => {
    const n = now.filter((f) => f.kind === kind).length;
    return n ? counted(n, one) : "";
  };
  const line = [
    many("team", "team"),
    many("player", "player"),
    many("tournament", "event"),
    many("organization", "organisation"),
  ]
    .filter(Boolean)
    .join(", ");

  // With only games or organisations followed there are no cards: their rows take the page.
  const cards = people.length > 0 || happenings.length > 0;
  const aside = (
    <>
      {wider.length ? (
        <>
          <h2 className="bx-h2">Organisations</h2>
          <div className="bx-panel">
            {wider.map((item) => (
              <WiderRow key={item.follow.id} item={item} board={board} />
            ))}
          </div>
        </>
      ) : null}
      {listed.length ? (
        <>
          <h2 className="bx-h2">Not playing at the moment</h2>
          <div className="bx-panel">
            {listed.map((f) => (
              <ListedRow key={f.id} id={f.id} />
            ))}
          </div>
        </>
      ) : null}
    </>
  );
  const side = cards && (wider.length > 0 || listed.length > 0);
  return (
    <>
      <TopCard className="bx-stage bx-fhead">
        <CardSky />
        <div className="bx-ent-in">
          <div className="bx-eh">
            <div>
              <h1>Following</h1>
              <p>
                {line ? (
                  <b>{line}</b>
                ) : (
                  "Teams, players and events you follow come first on Live and on the schedule."
                )}
              </p>
            </div>
          </div>
        </div>
      </TopCard>
      <FollowingExtras />
      {/* A game is interest, not news: no star, no bell. */}
      <h2 className="bx-h2">
        My games
        <small>Shown first on Live and Schedule</small>
      </h2>
      <GameFollows games={atlas.world.disciplines} />
      <div className={side ? "bx-one" : undefined}>
        <div>
          {people.length ? (
            <>
              <h2 className="bx-h2">Teams and players</h2>
              <div className="bx-fgrid" data-wide={side ? undefined : ""}>
                {people.map((w) => (
                  <FollowCard key={w.item.follow.id} board={board} w={w} />
                ))}
              </div>
            </>
          ) : null}
          {happenings.length ? (
            <>
              <h2 className="bx-h2">Events</h2>
              <div className="bx-fgrid" data-wide={side ? undefined : ""}>
                {happenings.map((w) => (
                  <FollowCard key={w.item.follow.id} board={board} w={w} />
                ))}
              </div>
            </>
          ) : null}
          {cards ? null : aside}
        </div>
        {side ? <div>{aside}</div> : null}
      </div>
      {/* Under everything followed, organisations included, on a phone as on a wide screen. */}
      <FollowingMoves board={board} />
      <Suggestions picks={suggested} few={follows.length > 0} />
    </>
  );
}
