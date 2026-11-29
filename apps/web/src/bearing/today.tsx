import { Atlas, type Match } from "@bearing/domain";
import { Link } from "@tanstack/react-router";
import { ChevronRight, Play, Star } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import {
  type Listed,
  type Upcoming,
  bundle,
  byInterest,
  elsewhere,
  leadMatch,
  recentForYou,
  scoreLine,
  upcomingForYou,
} from "../lib/view";
import { type Board, useBoard, useWide } from "./board";
import { Front, useRoom } from "./front";
import { plainName } from "./model";
import { ListedRow, MatchRow } from "./rows";
import { Moment } from "./sky";
import { until } from "./time";
import { Disc, Later, Ping, Tick, revealed } from "./ui";
import { Welcome, welcomed } from "./welcome";

/** How many other live matches stand as cards before the page points to the schedule. */
const CARDS = 4;

/** "If Vitality beat Aurora": a match that only happens for the viewer if something else goes their way. */
function condition(atlas: Atlas, item: Upcoming): string | undefined {
  const c = item.conditional;
  if (!c) return undefined;
  const who = plainName(atlas, c.competitorId);
  const team = atlas.competitor(c.competitorId)?.kind === "team";
  if (c.via.sides.length > 2) return `If ${who} ${team ? "go" : "goes"} through`;
  const other = c.via.sides.find((s) => s.competitorId !== c.competitorId);
  return `If ${who} ${team ? "beat" : "beats"} ${plainName(atlas, other?.competitorId)}`;
}

/**
 * Followed results first, topped up with the latest others. The others are spread over events:
 * one round of a chess open ends forty games at once, and they would otherwise be the whole list.
 */
function earlier(atlas: Atlas, limit: number, skip?: string): Match[] {
  const mine = recentForYou(atlas, limit).filter((m) => m.id !== skip);
  const rest = atlas.recent().filter((m) => !mine.includes(m) && m.id !== skip);
  const taken = new Map<string, number>();
  const spread: Match[] = [];
  const left: Match[] = [];
  for (const m of rest) {
    const t = atlas.tournamentOf(m);
    const most = atlas.discipline(t.discipline).competitor === "team" ? 2 : 1;
    const n = taken.get(t.id) ?? 0;
    if (n < most) {
      taken.set(t.id, n + 1);
      spread.push(m);
    } else left.push(m);
  }
  return [...mine, ...spread, ...left].slice(0, limit);
}

/**
 * The match that leads the page. When it ends it stays a moment, saying so, before the next one
 * takes its place.
 */
function useLead(atlas: Atlas, pick: Match | undefined): Match | undefined {
  const [shown, setShown] = useState(pick?.id);
  const held = shown ? atlas.match(shown) : undefined;
  const ended = held?.status === "finished";
  useEffect(() => {
    if (pick?.id === shown) return;
    const timer = setTimeout(() => setShown(pick?.id), ended ? 3600 : 0);
    return () => clearTimeout(timer);
  }, [pick?.id, shown, ended]);
  return held ?? pick;
}

/** Why a match is in front, in a few words, and whether the reason is the viewer's own. */
function reason(atlas: Atlas, match: Match, picked: boolean): { why?: string; mine: boolean } {
  const followed = match.sides
    .map((s) => s.competitorId)
    .find((id) => id && atlas.followsCompetitor(id));
  const mine = atlas.isFollowed(match);
  if (picked) return { mine };
  if (match.status === "live") {
    if (followed) return { why: `You follow ${plainName(atlas, followed)}`, mine: true };
    if (mine) return { why: "From what you follow", mine: true };
    return { why: "Biggest match live right now", mine: false };
  }
  if (mine) return { why: "Your next match", mine: true };
  return { why: "Next big match", mine: false };
}

/**
 * Another live match, as a card. With room beside a large front, a tap brings it to the front;
 * on a phone, where the front is one row far above, a tap opens the match, as any card does.
 */
function LiveCard({
  item,
  board,
  onPick,
}: {
  item: Listed;
  board: Board;
  onPick?: (id: string) => void;
}) {
  const { atlas } = board;
  if (item.kind === "round") {
    // A whole round being played (forty boards of a chess open) is one card, and leads to its event.
    const first = item.matches[0]!;
    const tournament = atlas.tournamentOf(first);
    const live = item.matches.filter((m) => m.status === "live").length;
    return (
      <Link
        to="/tournament/$tournamentId"
        params={{ tournamentId: tournament.id }}
        className="bx-ch"
      >
        <div className="bx-ch-k">
          <span>
            <Ping />
            {atlas.discipline(tournament.discipline).short}
          </span>
          <span>{live === 1 ? "1 game" : `${live} games`} live</span>
          {item.matches.some((m) => atlas.isFollowed(m)) ? (
            <Star size={16} className="bx-starred" aria-label="You follow this" />
          ) : null}
        </div>
        <b className="bx-ch-ev" title={tournament.name}>
          {tournament.name}
        </b>
        <div className="bx-ch-f">
          <span>{atlas.roundOf(first)?.name ?? atlas.stageOf(first).name}</span>
        </div>
      </Link>
    );
  }
  const view = board.view(item.match);
  const { match } = view;
  const [a, b] = view.sides;
  const where = view.status.replace(/^Live(?: · )?/, "");
  const game = view.discipline.id === "cs2" ? view.game?.label : undefined;
  const foot = view.solo
    ? view.sides
        .filter((s) => s.id)
        .slice(0, 4)
        .map((s) => s.name)
        .join(", ")
    : [game, where].filter(Boolean).join(", ") || view.where;
  // In a series the card counts games won; the game being played is said in the line below.
  const marks =
    view.solo || view.veiled
      ? []
      : match.bestOf > 1
        ? scoreLine(match).split("–")
        : view.headline.length === 2
          ? view.headline
          : [];
  const card = (children: ReactNode) =>
    onPick ? (
      <button type="button" className="bx-ch" onClick={() => onPick(match.id)}>
        {children}
      </button>
    ) : (
      <Link to="/match/$matchId" params={{ matchId: match.id }} className="bx-ch">
        {children}
      </Link>
    );
  return card(
    <>
      <div className="bx-ch-k">
        <span>
          <Ping />
          {view.discipline.short}
        </span>
        <span>{view.event}</span>
        {atlas.isFollowed(match) ? (
          <Star size={16} className="bx-starred" aria-label="You follow this" />
        ) : null}
      </div>
      {view.solo || !a || !b ? (
        <div>
          <b className="bx-ch-ev">{view.where}</b>
          {view.veiled ? (
            <Later />
          ) : view.standings[0] ? (
            <span className="bx-ch-sub">{view.standings[0].side.name} leads</span>
          ) : null}
        </div>
      ) : (
        <div>
          {[a, b].map((side, i) => (
            <div className="bx-ln" key={side.id ?? i}>
              <Disc side={side} size={26} />
              <span>{side.name}</span>
              {marks[i] !== undefined ? (
                <b {...revealed(match.id)}>
                  <Tick>{marks[i] ?? ""}</Tick>
                </b>
              ) : null}
            </div>
          ))}
          {view.veiled ? <Later /> : null}
        </div>
      )}
      <div className="bx-ch-f">
        <span>{foot}</span>
        {match.stream && match.stream.url !== "#" ? (
          <span className="bx-go" aria-hidden>
            <Play size={13} />
          </span>
        ) : null}
      </div>
    </>,
  );
}

/** The viewer's next match, counted down: Sunrise's card among the live ones. */
function NextCard({ item, board }: { item: Upcoming; board: Board }) {
  const view = board.view(item.match);
  const { match } = view;
  const [a, b] = view.sides;
  return (
    <Link to="/match/$matchId" params={{ matchId: match.id }} className="bx-ch" data-k="soon">
      <div className="bx-ch-k">
        <span>Next for you</span>
        <span>{view.event}</span>
      </div>
      {view.solo || !a || !b ? (
        <div>
          <b className="bx-ch-ev">{view.where}</b>
          <span className="bx-ch-sub">
            {view.sides
              .filter((s) => s.id)
              .slice(0, 4)
              .map((s) => s.name)
              .join(", ")}
          </span>
        </div>
      ) : (
        <div>
          {[a, b].map((side, i) => (
            <div className="bx-ln" key={side.id ?? i}>
              <Disc side={side} size={26} />
              <span>{side.name}</span>
            </div>
          ))}
        </div>
      )}
      <div className="bx-ch-f">
        <b>{until(match.scheduledAt, board.now).replace(/^in /, "")}</b>
        <span>{board.times.clock(match.scheduledAt)}</span>
      </div>
    </Link>
  );
}

/** The game the viewer narrowed Live to, kept on this device. */
const GAME = "kiming.live.game";

function useGame(): [string | undefined, (game: string | undefined) => void] {
  const [game, setGame] = useState<string | undefined>(() => {
    try {
      return localStorage.getItem(GAME) ?? undefined;
    } catch {
      return undefined;
    }
  });
  const pick = (next: string | undefined) => {
    setGame(next);
    try {
      if (next) localStorage.setItem(GAME, next);
      else localStorage.removeItem(GAME);
    } catch {
      // Not remembered: it still holds while the page is open.
    }
  };
  return [game, pick];
}

/** The same world with only one game's matches in it. */
function only(atlas: Atlas, game: string): Atlas {
  return new Atlas({
    ...atlas.world,
    matches: atlas.world.matches.filter(
      (m) => atlas.tournament(m.tournamentId)?.discipline === game,
    ),
  });
}

export function Today() {
  const whole = useBoard();
  // Live narrowed to one game, with a row of games over the page: only the games that have
  // something on now or still to come are offered.
  const [wanted, choose] = useGame();
  const games = useMemo(() => {
    const on = new Set<string>();
    for (const m of whole.atlas.world.matches)
      if (m.status !== "finished") {
        const d = whole.atlas.tournament(m.tournamentId)?.discipline;
        if (d) on.add(d);
      }
    return whole.atlas.world.disciplines.filter((d) => on.has(d.id));
  }, [whole.atlas]);
  const game = games.some((d) => d.id === wanted) ? wanted : undefined;
  const narrowed = useMemo(() => (game ? only(whole.atlas, game) : undefined), [whole.atlas, game]);
  const board = narrowed ? { ...whole, atlas: narrowed } : whole;
  const { atlas, now, times } = board;
  const wide = useWide();
  const room = useRoom();
  const following = atlas.world.follows.length > 0;
  // The first visit asks who the viewer follows, once, and stays until they are done picking.
  const [asking, setAsking] = useState(() => !following && !welcomed());

  const mine = upcomingForYou(atlas);
  // A live match the viewer tapped stands in front for as long as it is live.
  const [picked, setPicked] = useState<string>();
  const chosen = picked ? atlas.match(picked) : undefined;
  const auto = useLead(atlas, leadMatch(atlas, mine));
  const lead = chosen?.status === "live" ? chosen : auto;
  const alsoLive = atlas
    .live()
    .filter((m) => m.id !== lead?.id)
    .sort(byInterest(atlas));
  const live = bundle(atlas, alsoLive);
  // With nothing of their own coming, what matters most of the viewer's games, and then of
  // every game: not merely whatever starts first.
  const next: Upcoming[] = (
    mine.length ? mine : elsewhere(atlas, new Set([lead?.id ?? ""]), 7).map((match) => ({ match }))
  )
    .filter((u) => u.match.id !== lead?.id)
    .slice(0, 6);
  // The viewer's very next match gets its own card beside the live ones, if it is today.
  const soonest = mine.find(
    (u) =>
      !u.conditional &&
      u.match.id !== lead?.id &&
      Date.parse(u.match.scheduledAt) - now < 12 * 60 * 60_000,
  );
  const cards = live.slice(0, soonest ? CARDS - 1 : CARDS);
  // With little of the viewer's own coming up, the page also says what else is on its way.
  const others =
    mine.length && next.length < 4
      ? bundle(
          atlas,
          elsewhere(atlas, new Set([lead?.id ?? "", ...next.map((u) => u.match.id)]), 5),
        ).slice(0, 5)
      : [];
  const results = earlier(atlas, wide ? 6 : 5, lead?.id);
  const tonight = next.every((u) => times.dayKey(u.match.scheduledAt) === times.dayKey(now));
  const { why, mine: own } = lead
    ? reason(atlas, lead, lead.id === picked)
    : { why: undefined, mine: false };

  if (asking) return <Welcome board={whole} onDone={() => setAsking(false)} />;

  return (
    <>
      <h1 className="bx-only">Live</h1>
      {games.length > 1 ? (
        <div className="bx-picks bx-games" role="group" aria-label="Game">
          <button type="button" aria-pressed={!game} onClick={() => choose(undefined)}>
            All games
          </button>
          {games.map((d) => (
            <button
              type="button"
              key={d.id}
              aria-pressed={game === d.id}
              onClick={() => choose(game === d.id ? undefined : d.id)}
            >
              {d.short}
            </button>
          ))}
        </div>
      ) : null}
      {lead ? (
        <Front
          key={lead.id}
          view={board.view(lead)}
          board={board}
          size={room ? "stage" : "row"}
          why={why}
          mine={own}
        />
      ) : (
        <Moment
          title="Clear horizon."
          action={
            <Link to="/schedule" className="bx-ghost">
              See the schedule
            </Link>
          }
        >
          Nothing is live and nothing is scheduled.
        </Moment>
      )}

      {following ? null : (
        <p className="bx-quiet">
          You are not following anything yet, so this is the biggest of what is on. Follow a team, a
          player or an event to make this page yours.
        </p>
      )}

      {cards.length || soonest ? (
        <>
          <h2 className="bx-h2">
            {cards.length ? (lead?.status === "live" ? "Also live" : "Live now") : "Next for you"}
            {room && cards.some((c) => c.kind === "match") ? (
              <small>tap one to bring it to the front</small>
            ) : null}
            {live.length > cards.length ? (
              <Link to="/schedule">
                All {live.length + (lead?.status === "live" ? 1 : 0)} live
                <ChevronRight size={15} aria-hidden />
              </Link>
            ) : null}
          </h2>
          <div className="bx-chan">
            {cards.map((item) => (
              <LiveCard
                key={item.kind === "match" ? item.match.id : item.key}
                item={item}
                board={board}
                onPick={
                  room
                    ? (id) => {
                        setPicked(id);
                        window.scrollTo({ top: 0, behavior: "smooth" });
                      }
                    : undefined
                }
              />
            ))}
            {soonest ? <NextCard item={soonest} board={board} /> : null}
          </div>
        </>
      ) : lead ? (
        <p className="bx-quiet">Nothing else is live right now.</p>
      ) : null}

      <div className="bx-two">
        <div>
          <h2 className="bx-h2">{tonight && next.length ? "Today" : "Coming up"}</h2>
          <div className="bx-rows">
            {next.map((u) => (
              <MatchRow
                key={`${u.match.id}${u.conditional?.competitorId ?? ""}`}
                match={u.match}
                board={board}
                day
                note={condition(atlas, u)}
              />
            ))}
            {others.map((item) => (
              <ListedRow
                key={item.kind === "match" ? item.match.id : item.key}
                item={item}
                board={board}
              />
            ))}
            {next.length || others.length ? null : (
              <p className="bx-quiet" style={{ margin: "4px" }}>
                {following
                  ? "Nothing more is scheduled for what you follow."
                  : "Nothing is scheduled."}
              </p>
            )}
          </div>
        </div>
        <div>
          <h2 className="bx-h2">Results</h2>
          <div className="bx-rows">
            {results.map((m) => (
              <MatchRow key={m.id} match={m} board={board} day />
            ))}
            {results.length ? null : (
              <p className="bx-quiet" style={{ margin: "4px" }}>
                No results yet.
              </p>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
