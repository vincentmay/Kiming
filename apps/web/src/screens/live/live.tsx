import {
  type Atlas,
  type Follow,
  type Match,
  type Tournament,
  prominence,
  winnerOf,
} from "@bearing/domain";
import { Link, useNavigate } from "@tanstack/react-router";
import { ChevronDown, ChevronRight, LayoutGrid, Rows3, Trophy } from "lucide-react";
import {
  type CSSProperties,
  Fragment,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  type Listed,
  type LiveOne,
  boardOf,
  bundle,
  byWeight,
  closeness,
  forYou,
  gamesOf,
  leadMatch,
  liveTiles,
  scoreLine,
  soonWeight,
  type Upcoming,
  upcomingForYou,
} from "~/view/live";
import { type Board, useBoard } from "~/view/board";
import { useWide } from "~/ui/wide";
import { Front } from "~/parts/front/front";
import { useRoom } from "~/parts/front/room";
import { families, nameParts, undated } from "~/view/events";
import { conditionOf } from "~/view/upcoming";
import { counted } from "~/view/words";
import { pairingsOf } from "~/parts/rows/round-line";
import { useKept } from "~/ui/kept";
import { GameFollows, GamePicks, onlyGame, useGame } from "~/parts/game-picks";
import { Go } from "~/parts/go";
import type { MatchView } from "~/view/match";
import { plainName } from "~/view/side";
import { sidesKnown } from "~/view/match";
import { orgById } from "~/view/orgs";
import { Moment } from "~/ui/sky/sky";
import { until } from "~/view/time";
import { Disc } from "~/parts/marks/disc";
import { EventFace } from "~/parts/marks/event";
import { Later, revealed } from "~/parts/score/score";
import { Ping } from "~/ui/ping";
import { Tick } from "~/ui/tick";
import { factsOf } from "~/ui/facts";
import { putWelcomeAside, welcomed } from "~/viewer/welcomed";

/*
 * Live answers three questions, in this order: what is on now, what is next, and what just
 * happened. On top, one match on the sky card; under it every other match being played, as a
 * row of tiles that put their match on the card. Then the matches still to come, a day at a
 * time, with the latest results beside them.
 */

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;

/**
 * The match the page puts on top by itself. When it ends it stays a moment, saying so, before
 * the next one takes its place.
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
function reason(atlas: Atlas, match: Match, game?: string): { why?: string; mine: boolean } {
  const followed = match.sides
    .map((s) => s.competitorId)
    .find((id) => id && atlas.followsCompetitor(id));
  const mine = atlas.isFollowed(match);
  if (match.status === "finished") return { why: "Latest result", mine: false };
  if (match.status === "live") {
    if (followed) return { why: `You follow ${plainName(atlas, followed)}`, mine: true };
    if (mine) {
      const event = atlas.tournamentOf(match);
      const own = atlas.world.follows.some((f) => f.kind === "tournament" && f.id === event.id);
      // Where who came through is hidden, it may be them.
      const who = atlas.world.follows.find(
        (f) => f.kind !== "tournament" && atlas.touches(match, f),
      );
      const name = who && nameOf(atlas, who);
      return {
        why: own ? `You follow ${event.short}` : name ? `${name} may be playing` : undefined,
        mine: true,
      };
    }
    const live = atlas.live();
    // The only one being played is not the biggest of anything.
    if (live.length < 2) return { why: undefined, mine: false };
    const short = game && atlas.discipline(atlas.tournamentOf(match).discipline).short;
    return {
      why:
        biggest(atlas, match, live) ?? (short ? `Biggest in ${short} now` : "Biggest match on now"),
      mine: false,
    };
  }
  if (mine) return { why: "Your next match", mine: true };
  return { why: "Biggest match coming up", mine: false };
}

/**
 * "Biggest in LoL": why a match leads that is not the biggest of all being played, but of a game
 * the viewer cares for. Said for what it is, and nothing where it is the biggest after all.
 */
function biggest(atlas: Atlas, match: Match, among: Match[]): string | undefined {
  const order = byWeight(atlas);
  if (!among.some((m) => order(m, match) < 0)) return undefined;
  const game = atlas.tournamentOf(match).discipline;
  const own = atlas.world.follows.some((f) => f.kind === "discipline" && f.id === game);
  return `Biggest in ${atlas.discipline(game).short}${own ? ", one of your games" : ""}`;
}

/** Names that say nothing beside the event's own: "Matches", "Rounds", "Round robin". */
function plain(name: string | undefined, t: Tournament): boolean {
  return (
    !name ||
    /^(matches|games|main|main event|rounds?|round robin|swiss)$/i.test(name.trim()) ||
    name === t.name
  );
}

/** Where in its event a match is: "Round 9", "Stage 2, Round 3", "Playoffs". */
function partOf(atlas: Atlas, match: Match): string | undefined {
  const t = atlas.tournamentOf(match);
  const stage = atlas.stageOf(match);
  const round = atlas.roundOf(match);
  const stageName = plain(stage.name, t) ? undefined : stage.name;
  if (round && !plain(round.name, t)) {
    // "Round 3" alone does not say which part of a Major it is in.
    if (stageName && t.stages.length > 1 && /^round\b/i.test(round.name))
      return `${stageName}, ${round.name}`;
    return round.name;
  }
  return stageName;
}

/** What is happening in a match being played, in the fewest words: "Map 2", "move 34", "Break". */
function nowIn(view: MatchView): string {
  // A hidden score hides which map is on too: the third map would say it stands 1–1.
  if (view.veiled) return "Live";
  // The same words in every game: which map or game is on, or the move of a single game.
  const { match, game } = view;
  if (game && match.bestOf > 1) {
    const unit = view.discipline.unit.one;
    return `${unit.charAt(0).toUpperCase()}${unit.slice(1)} ${match.games.indexOf(game) + 1}`;
  }
  if (game?.chess) return `Move ${game.chess.move ?? 1}`;
  if (view.solo) {
    const last = factsOf(view.status.replace(/^Live(?: · )?/, "")).at(-1) ?? "";
    // Who leads is said by the tile itself.
    return !last || / leads?$/.test(last) ? "Live" : last;
  }
  if (game) return factsOf(view.status.replace(/^Live(?: · )?/, "")).at(-1) ?? "";
  // Between two games there is no room for who took the last one: the score says.
  return "Break";
}

/** When a match is, on the left of its row: live and what is being played, its time, or its day. */
function When({ board, match }: { board: Board; match: Match }) {
  const { times, now } = board;
  if (match.status === "live")
    return (
      <span className="lv-when" data-s="live">
        <b>
          <Ping />
          Live
        </b>
        <small>{nowIn(board.view(match))}</small>
      </span>
    );
  if (match.status === "scheduled") {
    const left = Date.parse(match.scheduledAt) - now;
    return (
      <span className="lv-when" data-s={left < HOUR ? "soon" : "next"}>
        <b>{times.clock(match.scheduledAt)}</b>
        <small>{left > 0 && left < 12 * HOUR ? until(match.scheduledAt, now, true) : ""}</small>
      </span>
    );
  }
  return (
    <span className="lv-when" data-s="done">
      <b>{times.clock(match.scheduledAt)}</b>
    </span>
  );
}

/**
 * The two sides of a match, one above the other, each with its score on the right, as a
 * football app lists a match. The winner keeps the full weight; the loser greys. A single chess
 * game marks who has White. A field of more than two is said by its name and who leads it.
 */
function Sides({ board, match, size = 22 }: { board: Board; match: Match; size?: number }) {
  const view = board.view(match);
  const live = match.status === "live";
  const done = match.status === "finished";
  const begun = match.status !== "scheduled" || view.resumes;
  if (view.solo || match.sides.length > 2) {
    const top = view.standings.slice(0, 3);
    return (
      <span className="lv-field">
        <b>{view.where}</b>
        {view.veiled && begun ? (
          <Later id={match.id} />
        ) : done && view.unplaced ? (
          <small>Winner not known yet</small>
        ) : done && top.length ? (
          <span className="lv-podium">
            {top.map((s, i) => (
              <span key={s.side.id ?? i} data-k={i === 0 ? "won" : undefined}>
                {i === 0 ? <Trophy size={13} strokeWidth={2.4} aria-hidden /> : <i>{i + 1}</i>}
                {s.side.name}
              </span>
            ))}
          </span>
        ) : live && top[0] ? (
          <small>{`${top[0].side.name} leads`}</small>
        ) : (
          <small>
            {view.sides
              .filter((s) => s.id)
              .slice(0, 4)
              .map((s) => s.name)
              .join(", ")}
          </small>
        )}
      </span>
    );
  }
  const [a, b] = view.sides;
  const chess = view.discipline.id === "chess";
  // A series is told by its games won; a single game while it is played by its own score (a
  // chess game being played has none until it ends).
  const marks =
    view.veiled || !begun || (chess && live && match.bestOf === 1)
      ? undefined
      : match.bestOf > 1 || done
        ? scoreLine(match).split("–")
        : view.headline.length === 2
          ? view.headline
          : undefined;
  const won = done ? winnerOf(match) : undefined;
  const state = (i: number) =>
    typeof won === "number" ? (won === i ? "won" : "lost") : won === "draw" ? "draw" : undefined;
  return (
    // Two names in one place ("Vitality or NAVI") need the row's whole width.
    <span className="lv-pair" data-open={a?.id && b?.id ? undefined : ""}>
      {[a, b].map((side, i) =>
        side ? (
          <span className="lv-side" data-k={state(i)} key={side.id ?? i}>
            <Disc side={side} size={size} />
            {chess && match.bestOf === 1 ? (
              <i className="lv-colour" data-c={i === 0 ? "white" : "black"} aria-hidden />
            ) : null}
            <span>{side.name}</span>
            {marks ? (
              <b {...revealed(match.id)}>
                {live ? <Tick>{marks[i] ?? ""}</Tick> : (marks[i] ?? "")}
              </b>
            ) : null}
          </span>
        ) : null,
      )}
      {view.veiled && begun ? (
        <span className="lv-veil">
          <Later id={match.id} />
        </span>
      ) : null}
    </span>
  );
}

/**
 * The event and the part of it a few rows belong to, once over them: "LCK 2026, Week 8, round
 * 15". It leads to the event.
 */
function EventLine({ atlas, match }: { atlas: Atlas; match: Match }) {
  const t = atlas.tournamentOf(match);
  return (
    <Link to="/tournament/$tournamentId" params={{ tournamentId: t.id }} className="lv-ev">
      <EventFace image={t.image} game={t.discipline} size={18} />
      <b>{t.name}</b>
      {/* The heat of a field is the name of its row. */}
      <small>{match.sides.length > 2 ? null : partOf(atlas, match)}</small>
    </Link>
  );
}

/** A plain disc with a sign in it, where a row stands for no one side: a whole round. */
function Sign({ children }: { children: ReactNode }) {
  return (
    <span className="bx-disc bx-disc-plain" style={{ "--s": "22px" } as CSSProperties} aria-hidden>
      {children}
    </span>
  );
}

/** Boards of a round shown when its row is opened; the rest are on the event's page. */
const BOARDS = 8;

/** A whole round of an event as one row, which opens to its boards where it stands. */
function Round({ board, matches, id }: { board: Board; matches: Match[]; id: string }) {
  const { atlas } = board;
  const [open, setOpen] = useKept(`live|${id}`);
  const first = matches[0]!;
  const t = atlas.tournamentOf(first);
  const played = matches.every((m) => m.status === "finished");
  // The last boards of a round still on: how many are over, of all there are.
  const whole = atlas.roundOf(first)?.matchIds.flatMap((x) => atlas.match(x) ?? []) ?? matches;
  const on = whole.some((m) => m.status !== "finished" && !m.withdrawn && !m.lapsed);
  // A board the viewer follows has its own row above: these are the others of its round.
  const apart = atlas.roundOf(first)?.matchIds.some((other) => {
    const m = atlas.match(other);
    return !!m && atlas.isFollowed(m);
  });
  const unit = t.discipline === "chess" ? "games" : "matches";
  const games = `${matches.length} ${apart ? "other " : ""}${unit}`;
  return (
    <>
      <div className="lv-row" data-open={open || undefined}>
        <button
          type="button"
          className="lv-pick"
          aria-expanded={open}
          aria-label={`${games}, ${t.name}`}
          onClick={() => setOpen(!open)}
        />
        <When board={board} match={first} />
        <span className="lv-main">
          <span className="lv-round">
            <Sign>
              <Rows3 size={12} strokeWidth={2.4} />
            </Sign>
            <b>
              {!played
                ? games
                : on
                  ? `${matches.length} of ${whole.length} ${unit} played`
                  : `${games}, all played`}
            </b>
          </span>
          {/* A round that is over is a result: how its first boards ended. */}
          {played && !open ? <small>{pairingsOf(atlas, matches, true)}</small> : null}
        </span>
        <ChevronDown className="lv-end" size={18} aria-hidden />
      </div>
      {open ? (
        <div className="lv-boards">
          {matches.slice(0, BOARDS).map((m) => (
            <Row key={m.id} board={board} item={{ kind: "match", match: m }} />
          ))}
          {matches.length > BOARDS ? (
            <Link
              to="/tournament/$tournamentId"
              params={{ tournamentId: t.id }}
              hash={atlas.stageOf(first).id}
              className="lv-boards-all"
            >
              {`All ${matches.length} ${unit}`}
              <ChevronRight size={15} aria-hidden />
            </Link>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

/**
 * A match in a list, or a whole round of an event folded into one row. The whole row leads to the
 * match; a hidden score keeps its own button.
 */
function Row({ board, item, note }: { board: Board; item: Listed; note?: string }) {
  const { atlas } = board;
  if (item.kind === "round") return <Round board={board} matches={item.matches} id={item.key} />;
  const { match } = item;
  const view = board.view(match);
  const [a, b] = view.sides;
  return (
    <div className="lv-row" data-mine={atlas.isFollowed(match) || undefined}>
      <Link
        to="/match/$matchId"
        params={{ matchId: match.id }}
        className="lv-pick"
        aria-label={
          view.solo || !a || !b
            ? `${view.where}, ${view.tournament.name}`
            : `${a.name} against ${b.name}, ${view.tournament.name}`
        }
      />
      <When board={board} match={match} />
      <span className="lv-main">
        <Sides board={board} match={match} />
        {note ? <span className="lv-if">{note}</span> : null}
      </span>
      <ChevronRight className="lv-end" size={18} aria-hidden />
    </div>
  );
}

/**
 * A match being played, as a tile under the card on top: its event and what is happening in it,
 * then the two sides and the score. Pressed, it puts its match on the card.
 */
function Tile({
  board,
  one,
  on,
  onPick,
}: {
  board: Board;
  one: LiveOne;
  on: boolean;
  onPick: (match: Match) => void;
}) {
  const { match, more } = one;
  const view = board.view(match);
  const t = view.tournament;
  const live = match.status === "live";
  const [a, b] = view.sides;
  const said = live
    ? nowIn(view)
    : // Still to come (the viewer's own, on the card before anything of theirs is live).
      `${board.times.day(match.scheduledAt, board.now)} ${board.times.clock(match.scheduledAt)}`;
  // A field's divisions, a chess round's boards.
  const kind = match.sides.length > 2 ? "division" : "board";
  return (
    // The press is a button laid over the tile, not the tile itself: a hidden score on it is a
    // control of its own, which may not stand inside a button.
    <div className="lv-tile" data-on={on || undefined} data-live={live || undefined}>
      <button
        type="button"
        className="lv-pick"
        aria-pressed={on}
        onClick={() => onPick(match)}
        aria-label={
          view.solo || !a || !b
            ? `${t.name}, ${view.where}`
            : `${a.name} against ${b.name}, ${t.name}`
        }
      />
      <span className="lv-tile-top">
        <EventFace image={t.image} game={t.discipline} size={18} />
        <b>{live ? undated(t.name) : t.name}</b>
        <small>
          {live ? <Ping /> : null}
          {said}
        </small>
      </span>
      <Sides board={board} match={match} size={20} />
      {more ? (
        <span className="lv-tile-more">{`and ${more} more ${kind}${more === 1 ? "" : "s"}`}</span>
      ) : null}
    </div>
  );
}

/** How many tiles stand before "Show all": two or three rows, as wide as the page is. */
const TILES = 8;

/**
 * The matches being played, a tile each, the one on the card marked. The viewer's own and their
 * games' come first. Where the card holds a match still to come (the viewer's, before anything
 * of theirs is live), it is the first tile, so that the way back to it is always there.
 */
function LiveRow({
  board,
  lead,
  auto,
  onPick,
}: {
  board: Board;
  lead: Match | undefined;
  auto: Match | undefined;
  onPick: (match: Match) => void;
}) {
  const { atlas } = board;
  const [all, setAll] = useState(false);
  // On a phone the tiles are a row to swipe, all of them; with room, two rows and the rest
  // behind a press.
  const wide = useWide();
  const ones = useMemo(() => {
    const tiles = liveTiles(atlas, auto);
    const live = atlas.live();
    if (tiles.length > 1 || live.length < 2) return tiles;
    // One round and nothing else: its boards are the tiles, the last of them for the rest.
    const boards = live.sort((x, y) => boardOf(atlas, x) - boardOf(atlas, y));
    return boards
      .slice(0, TILES)
      .map((match, i) => ({ match, more: i === TILES - 1 ? boards.length - TILES : 0 }));
  }, [atlas, auto]);
  // The viewer's own under a heading of their own, as the number on the Live tab counts them
  // (L2b); the rest under theirs. With nothing followed, or nothing of theirs on, one list.
  const mine = useMemo(() => {
    if (!atlas.world.follows.length) return undefined;
    const games = gamesOf(atlas);
    return new Set(ones.filter((o) => forYou(atlas, o.match, games)).map((o) => o.match.id));
  }, [atlas, ones]);
  // One match alone is the one on the card: a tile would say it twice.
  if (ones.length < 2) return null;
  const oneRound = new Set(ones.map((o) => `${o.match.tournamentId}|${o.match.roundId}`)).size < 2;
  const yours = mine ? ones.filter((o) => mine.has(o.match.id)) : [];
  const others = mine ? ones.filter((o) => !mine.has(o.match.id)) : ones;
  // One of theirs alone is a tile before the rest: a heading over it would only stand between the
  // card and what else is on.
  const groups =
    yours.length > 1
      ? [
          { title: "Yours, live now", list: yours },
          ...(others.length ? [{ title: "Also live", list: others }] : []),
        ]
      : [{ title: "Live now", list: [...yours, ...others] }];
  return (
    <>
      {groups.map(({ title, list }, i) => {
        // One row more stands as it is: a press that shows two tiles more is not worth it.
        const fold = wide && list.length > TILES + 4;
        const shown = fold && !all ? list.slice(0, TILES) : list;
        const live = list.filter((o) => o.match.status === "live").length;
        return (
          <section className="lv-now" aria-label={title} key={title}>
            <h2 className="bx-h2">
              <span>
                {title}
                {/* One round shown by its boards is one match on, as the Live tab counts it. */}
                {live ? <small>{oneRound ? counted(live, "board") : live}</small> : null}
              </span>
              {i === 0 && atlas.live().length > 1 ? (
                <Link to="/watch">
                  <LayoutGrid size={15} aria-hidden />
                  Multi-view
                </Link>
              ) : null}
            </h2>
            {/* Begun at its start again when the games put first change. */}
            <div className="lv-tiles" key={[...gamesOf(atlas)].join()}>
              {shown.map((o) => (
                <Tile
                  key={o.match.id}
                  board={board}
                  one={o}
                  on={o.match.id === lead?.id}
                  onPick={onPick}
                />
              ))}
            </div>
            {fold ? (
              <button
                type="button"
                className="lv-tiles-all"
                onClick={() => setAll(!all)}
                aria-expanded={all}
              >
                {all ? "Show fewer" : `Show ${list.length - TILES} more`}
                <ChevronDown size={16} aria-hidden data-open={all ? "" : undefined} />
              </button>
            ) : null}
          </section>
        );
      })}
    </>
  );
}

/** Rows of one event that a list holds at most, so that one tournament does not fill it. */
const OF_ONE = 4;

/** Rows of the viewer's own, and of the rest: each has its room, so that neither hides the other. */
const OWN = 6;
const REST = 6;
/** So many of those about to begin are never left out for one that matters more. */
const SOONEST = 3;
/** Rows where nothing is followed and there is one list. */
const ALL = 8;

/** The few that matter most of a list, by `weigh`, then in the order `order` puts them. */
function topOf(
  items: Listed[],
  own: ((item: Listed) => boolean) | undefined,
  weigh: (item: Listed) => number,
  order: (a: Listed, b: Listed) => number,
  /** What stands whatever else there is. */
  sure: (item: Listed) => boolean = () => false,
) {
  const had = new Map<string, number>();
  const best = [...items]
    .sort((a, b) => Number(sure(b)) - Number(sure(a)) || weigh(b) - weigh(a))
    .filter((item) => {
      const event = matchesOf(item)[0]!.tournamentId;
      had.set(event, (had.get(event) ?? 0) + 1);
      return had.get(event)! <= OF_ONE;
    });
  if (!own) return best.slice(0, ALL).sort(order);
  const ours = best.filter(own).slice(0, OWN);
  return [...ours, ...best.filter((item) => !own(item)).slice(0, REST)].sort(order);
}

const matchesOf = (item: Listed): Match[] => (item.kind === "match" ? [item.match] : item.matches);
const timeOf = (item: Listed): string => matchesOf(item)[0]!.scheduledAt;

/**
 * The matches as rows, without the one on the card above. Its round is folded with it, so that a
 * round of three boards says three, and is left out only where the card already shows all of it.
 */
const rest = (atlas: Atlas, matches: Match[], skip: string | undefined): Listed[] =>
  bundle(atlas, matches).filter((item) => matchesOf(item).some((m) => m.id !== skip));

/**
 * The matches still to come: the next day and a half, the viewer's own within the week, the ones
 * that matter most where there are many (a round of forty boards as one row). With nothing in the
 * day and a half, the next day that has something.
 */
function nextOf(
  board: Pick<Board, "atlas" | "now" | "times">,
  mine: Upcoming[],
  skip: string | undefined,
  own: ((item: Listed) => boolean) | undefined,
): Listed[] {
  const { atlas, now } = board;
  const games = gamesOf(atlas);
  const iffy = new Set(mine.filter((u) => u.conditional).map((u) => u.match.id));
  // One whose sides a hidden result decides is known all the same: it is tomorrow's final.
  const known = (m: Match) =>
    sidesKnown(atlas, m) ||
    m.sides.some((s) => s.maybe?.length) ||
    atlas.isFollowed(m) ||
    iffy.has(m.id);
  const coming = atlas.world.matches.filter((m) => m.status === "scheduled");
  // One of My games with nothing in the day and a half: its next match, however far off.
  const later = atlas.world.follows.flatMap((f) =>
    f.kind === "discipline"
      ? (coming
          .filter((m) => atlas.tournamentOf(m).discipline === f.id && known(m))
          .filter((m) => Date.parse(m.scheduledAt) > now)
          .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))[0] ?? [])
      : [],
  );
  // A board that begins late in a round being played belongs to that round, which is live.
  const playing = new Set(atlas.live().map((m) => m.tournamentId));
  let near = coming.filter((m) => {
    const at = Date.parse(m.scheduledAt);
    if (at < now - 3 * HOUR || (at < now && playing.has(m.tournamentId))) return false;
    if (at <= now + 36 * HOUR) return known(m);
    return at <= now + 7 * DAY && (atlas.isFollowed(m) || iffy.has(m.id));
  });
  if (!near.some((m) => Date.parse(m.scheduledAt) <= now + 36 * HOUR)) {
    const after = coming
      .filter((m) => Date.parse(m.scheduledAt) > now && known(m))
      .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
    const day = after[0] ? board.times.dayKey(after[0].scheduledAt) : undefined;
    near = [...near, ...after.filter((m) => board.times.dayKey(m.scheduledAt) === day)];
  }
  near = [...new Set([...near, ...later])].sort((a, b) =>
    a.scheduledAt.localeCompare(b.scheduledAt),
  );
  const weigh = (item: Listed) =>
    Math.max(
      ...matchesOf(item).map(
        (m) =>
          soonWeight(atlas, m, now) +
          (atlas.isFollowed(m) || iffy.has(m.id) ? 100_000 : 0) +
          (forYou(atlas, m, games) ? 50_000 : 0) -
          (closeness(atlas, m, games) < 4 ? 0 : 50_000),
      ),
    );
  // The very next to begin are always there: a list that opens on 21:30 says nothing is on at 20:00.
  const first = near.filter((m) => Date.parse(m.scheduledAt) <= now + 2 * HOUR).slice(0, SOONEST);
  return topOf(
    rest(atlas, near, skip),
    own,
    weigh,
    (a, b) => timeOf(a).localeCompare(timeOf(b)),
    (item) => matchesOf(item).some((m) => first.includes(m)),
  );
}

/**
 * The latest results: the last day and a half, the viewer's own of the week; on a quiet stretch
 * the latest there are. The viewer's own and those that mattered most, newest first.
 */
function resultsOf(
  board: Pick<Board, "atlas" | "now">,
  skip: string | undefined,
  own: ((item: Listed) => boolean) | undefined,
): Listed[] {
  const { atlas, now } = board;
  const games = gamesOf(atlas);
  let done = atlas.world.matches.filter((m) => {
    if (m.status !== "finished") return false;
    const at = Date.parse(m.scheduledAt);
    return at <= now && (at >= now - 36 * HOUR || (at >= now - 7 * DAY && atlas.isFollowed(m)));
  });
  if (!done.length)
    done = atlas
      .recent(new Date(now).toISOString())
      .filter((m) => m.id !== skip)
      .slice(0, 24);
  // The latest of each game in My games and of whoever is followed, however long ago.
  const latest = atlas.world.follows.flatMap((f) => {
    if (f.kind === "tournament") return [];
    let last: Match | undefined;
    for (const m of atlas.world.matches)
      if (
        m.status === "finished" &&
        (!last || m.scheduledAt > last.scheduledAt) &&
        (f.kind === "discipline" ? atlas.tournamentOf(m).discipline === f.id : atlas.touches(m, f))
      )
        last = m;
    return last ?? [];
  });
  done = [...new Set([...done, ...latest])];
  done.sort((a, b) => b.scheduledAt.localeCompare(a.scheduledAt));
  const weigh = (item: Listed) =>
    Math.max(
      ...matchesOf(item).map(
        (m) =>
          prominence(atlas, atlas.tournamentOf(m)) -
          4 * ((now - Date.parse(m.scheduledAt)) / HOUR) +
          // Today's results first, the viewer's own of the last day and a half above all; the
          // viewer's older ones only where there is room.
          (now - Date.parse(m.scheduledAt) < 18 * HOUR ? 20_000 : 0) +
          (atlas.isFollowed(m)
            ? now - Date.parse(m.scheduledAt) < 36 * HOUR
              ? 100_000
              : 10_000
            : 0) -
          (closeness(atlas, m, games) < 4 ? 0 : 50_000),
      ),
    );
  return topOf(rest(atlas, done, skip), own, weigh, (a, b) => timeOf(b).localeCompare(timeOf(a)));
}

/** What a followed thing is called in a sentence; a game by its short name. */
function nameOf(atlas: Atlas, f: Follow): string | undefined {
  if (f.kind === "discipline") return atlas.world.disciplines.find((d) => d.id === f.id)?.short;
  if (f.kind === "organization") return orgById(atlas, f.id)?.name;
  return atlas.competitor(f.id) ? plainName(atlas, f.id) : undefined;
}

/**
 * The games picked from the welcome, said back so the change on the page is not a mystery: which
 * now come first, and of one with nothing on today when it plays next.
 */
function Picked({ board, picks }: { board: Board; picks: string[] }) {
  const { atlas, now, times } = board;
  // By the name on the chip just pressed.
  const short = (id: string) => atlas.world.disciplines.find((d) => d.id === id)?.name ?? "";
  const today: string[] = [];
  const quiet: string[] = [];
  for (const id of picks) {
    const of = atlas.world.matches.filter((m) => atlas.tournamentOf(m).discipline === id);
    const next = of
      .filter((m) => m.status === "scheduled" && Date.parse(m.scheduledAt) > now)
      .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))[0];
    if (of.some((m) => m.status === "live")) today.push(short(id));
    else if (next && times.dayKey(next.scheduledAt) === times.dayKey(now)) today.push(short(id));
    else
      quiet.push(
        next
          ? `No ${short(id)} today, next on ${times.date(next.scheduledAt)}.`
          : `No ${short(id)} match is scheduled yet.`,
      );
  }
  const said = today.length < 2 ? today[0] : `${today.slice(0, -1).join(", ")} and ${today.at(-1)}`;
  return (
    <p className="lv-yours-done" role="status">
      {[said ? `${said} now come${today.length === 1 ? "s" : ""} first.` : "", ...quiet]
        .filter(Boolean)
        .join(" ")}
    </p>
  );
}

/** Names said in the line of what is idle; more of them stand on Following. */
const NAMED = 3;

/** "Nothing scheduled for Vitality, ZywOo and 2 more": said rather than left to be missed. */
function Idle({ atlas, follows }: { atlas: Atlas; follows: Follow[] }) {
  const shown = follows.slice(0, follows.length === NAMED + 1 ? NAMED + 1 : NAMED);
  const rest = follows.length - shown.length;
  return (
    <p className="lv-idle">
      Nothing scheduled for{" "}
      {shown.map((f, i) => (
        <Fragment key={`${f.kind}:${f.id}`}>
          {i ? (i === shown.length - 1 && !rest ? " or " : ", ") : null}
          {f.kind === "discipline" ? (
            nameOf(atlas, f)
          ) : (
            <Go to={{ kind: f.kind, id: f.id }}>{nameOf(atlas, f)}</Go>
          )}
        </Fragment>
      ))}
      {rest ? (
        <>
          {" "}
          or <Link to="/following">{rest} more</Link>
        </>
      ) : null}
    </p>
  );
}

/** The result to show where nothing is on: of the last day with any, the one that matters most. */
function latestOf(atlas: Atlas, now: number): Match | undefined {
  const done = atlas.recent(new Date(now).toISOString());
  const last = done[0] ? Date.parse(done[0].scheduledAt) : 0;
  return done.filter((m) => last - Date.parse(m.scheduledAt) < DAY / 2).sort(byWeight(atlas))[0];
}

export function Today({ focus }: { focus?: string }) {
  const whole = useBoard();
  // Live narrowed to one game, with a row of games over the page: every game with a match at
  // hand, played or to come.
  const [wanted, setWanted] = useGame();
  const games = useMemo(() => {
    const on = new Set<string>();
    for (const m of whole.atlas.world.matches) {
      const d = whole.atlas.tournament(m.tournamentId)?.discipline;
      if (d) on.add(d);
    }
    return whole.atlas.world.disciplines.filter((d) => on.has(d.id));
  }, [whole.atlas]);
  const game = games.some((d) => d.id === wanted) ? wanted : undefined;
  const narrowed = useMemo(
    () => (game ? onlyGame(whole.atlas, game) : undefined),
    [whole.atlas, game],
  );
  const board = narrowed ? { ...whole, atlas: narrowed } : whole;
  const { atlas, now } = board;
  const room = useRoom();
  const navigate = useNavigate();
  const stage = useRef<HTMLDivElement>(null);
  const following = atlas.world.follows.length > 0;
  // While nothing is followed, a card under the live matches offers to make Live the viewer's
  // own. It stays put while they follow from it (so a tap does not pull it away) and goes once
  // closed.
  const [offering, setOffering] = useState(() => !following && !welcomed());
  const picks = whole.atlas.world.follows.flatMap((f) => (f.kind === "discipline" ? [f.id] : []));

  // On top: the match the viewer put there from the tiles, or the one that matters most now.
  const mine = useMemo(() => upcomingForYou(atlas), [atlas]);
  // With nothing on and nothing to come (one game on a quiet day), its latest result.
  const auto = useLead(atlas, leadMatch(atlas, mine, now, !!game) ?? latestOf(atlas, now));
  const asked = focus ? atlas.match(focus) : undefined;
  const picked = asked && asked.id !== auto?.id ? asked : undefined;
  const lead = picked ?? auto;
  // The card changes softly from the first press on; the page's first match simply stands.
  const [swapped, setSwapped] = useState(false);
  const setFocus = (m: Match | undefined) =>
    void navigate({ to: "/", search: m ? { m: m.id } : {}, replace: true, resetScroll: false });
  // Another game opens on its own biggest match: the one put on top belonged to the last view.
  const choose = (to: string | undefined) => {
    setWanted(to);
    if (focus) setFocus(undefined);
  };
  const onPick = (m: Match) => {
    // The viewer's own pick pressed again puts the page's own choice back on top.
    if (m.id === lead?.id) {
      if (picked && auto && auto.id !== m.id) {
        setSwapped(true);
        setFocus(undefined);
      }
      return;
    }
    setSwapped(true);
    // The page's own choice pressed again is no choice of the viewer's: the address stays clean.
    setFocus(m.id === auto?.id ? undefined : m);
    const top = stage.current?.getBoundingClientRect().top ?? 0;
    if (top < 0) {
      const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      stage.current?.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "start" });
    }
  };
  // A match the viewer put on top that has ended stays a moment, saying so, then the page's own
  // choice comes back.
  const ended = picked?.status === "finished";
  useEffect(() => {
    if (!ended) return;
    const timer = setTimeout(() => {
      setSwapped(true);
      void navigate({ to: "/", search: {}, replace: true, resetScroll: false });
    }, 3600);
    return () => clearTimeout(timer);
  }, [ended, navigate]);

  // Notes for the matches the viewer's side only reaches by winning another.
  const notes = useMemo(() => {
    const out = new Map<string, string>();
    for (const u of mine) {
      const note = conditionOf(atlas, u);
      if (note) out.set(u.match.id, note);
    }
    return out;
  }, [atlas, mine]);
  // The viewer's own: what they follow and My games.
  const ours = useMemo(
    () =>
      following
        ? (item: Listed) => {
            const m = matchesOf(item)[0]!;
            return notes.has(m.id) || forYou(atlas, m);
          }
        : undefined,
    [atlas, following, notes],
  );

  const { times } = board;
  // What is on the card is not listed again under it.
  const skip = lead?.id;
  const next = useMemo(
    () => nextOf({ atlas, now, times }, mine, skip, ours),
    [atlas, now, times, mine, skip, ours],
  );
  // Nothing within the day and a half: the events that begin before the next known match.
  const coming = useMemo(() => {
    const first = next[0] ? timeOf(next[0]) : undefined;
    if (first && Date.parse(first) <= now + 36 * HOUR) return [];
    const [today, until] = [times.dayKey(now), first ? times.dayKey(first) : undefined];
    // Those whose first matches are listed right under them are not said twice.
    const listed = new Set(next.map((item) => matchesOf(item)[0]!.tournamentId));
    const begins = atlas.world.tournaments
      .filter((t) => (!game || t.discipline === game) && !listed.has(t.id))
      .filter((t) => t.start > today && (!until || t.start <= until))
      .filter((t) => Date.parse(t.start) <= now + 21 * DAY)
      .sort((x, y) => x.start.localeCompare(y.start))
      .filter((t, i, all) => all.findIndex((o) => undated(o.name) === undated(t.name)) === i);
    return families(begins, (t) => t)
      .map((group) => group[0]!)
      .sort((x, y) => prominence(atlas, y) - prominence(atlas, x))
      .slice(0, 5)
      .sort((x, y) => x.start.localeCompare(y.start));
  }, [atlas, game, next, now, times]);
  const results = useMemo(() => resultsOf({ atlas, now }, skip, ours), [atlas, now, skip, ours]);
  // Both lists go a day at a time: a time alone does not say which day.
  const byDay = (items: Listed[]) => {
    const days: { key: string; label: string; items: Listed[] }[] = [];
    for (const item of items) {
      const key = times.dayKey(timeOf(item));
      const last = days.at(-1);
      if (last?.key === key) last.items.push(item);
      else days.push({ key, label: times.day(timeOf(item), now), items: [item] });
    }
    return days.map((d) => {
      // Within the day, each event's rows together under its name, in the order they begin.
      const parts = new Map<string, Listed[]>();
      for (const item of d.items) {
        const m = matchesOf(item)[0]!;
        const key = `${m.tournamentId}|${partOf(atlas, m) ?? ""}`;
        parts.set(key, [...(parts.get(key) ?? []), item]);
      }
      return (
        <div className="lv-day" key={d.key}>
          <h3 className="lv-day-h">{d.label}</h3>
          <div className="lv-list">
            {[...parts].map(([key, list]) => (
              <div className="lv-part" key={key}>
                <EventLine atlas={atlas} match={matchesOf(list[0]!)[0]!} />
                {rows(list)}
              </div>
            ))}
          </div>
        </div>
      );
    });
  };

  // The viewer's own under a heading of their own, as what is live is: what they follow and My
  // games, in both lists. What they follow with nothing on and nothing coming is said there too.
  const apart = (items: Listed[]) =>
    [items.filter((x) => ours?.(x)), items.filter((x) => !ours?.(x))] as const;
  const [ourNext, otherNext] = apart(next);
  const [ourResults, otherResults] = apart(results);
  const busy = (f: Follow) =>
    atlas.world.matches.some(
      (m) =>
        (m.status === "live" || (m.status === "scheduled" && Date.parse(m.scheduledAt) > now)) &&
        (f.kind === "discipline" ? atlas.tournamentOf(m).discipline === f.id : atlas.touches(m, f)),
    );
  const idle = game
    ? []
    : atlas.world.follows.filter((f) => f.kind !== "tournament" && !busy(f) && nameOf(atlas, f));

  const { why, mine: own } = picked
    ? // The viewer's own pick needs no reason beyond theirs, unless it is one they follow.
      reason(atlas, picked, game).mine
      ? reason(atlas, picked, game)
      : { why: undefined, mine: false }
    : lead
      ? reason(atlas, lead, game)
      : { why: undefined, mine: false };

  const rows = (items: Listed[]): ReactNode =>
    items.map((item) => (
      <Row
        key={item.kind === "match" ? item.match.id : item.key}
        board={board}
        item={item}
        note={item.kind === "match" ? notes.get(item.match.id) : undefined}
      />
    ));

  return (
    <>
      <h1 className="bx-only">Live</h1>
      {/* A first visit: the welcome leads, and its game chips are the only ones on screen, so
          that a row that picks My games is not taken for the row that filters. */}
      {offering ? (
        <section className="lv-yours" aria-labelledby="lv-yours">
          <h2 id="lv-yours">Welcome to Kiming</h2>
          <p>
            Live scores, schedules and rankings for esports and chess. Pick your games and their
            matches come first.
          </p>
          <GameFollows games={whole.atlas.world.disciplines} full />
          {picks.length ? <Picked board={whole} picks={picks} /> : null}
          <div className="lv-yours-acts">
            <Link to="/following" className="lv-yours-more">
              Follow teams and players
              <ChevronRight size={15} aria-hidden />
            </Link>
            <button
              type="button"
              className="bx-btn"
              data-k={picks.length ? "main" : undefined}
              onClick={() => {
                putWelcomeAside();
                setOffering(false);
              }}
            >
              {picks.length ? "Done" : "Not now"}
            </button>
          </div>
        </section>
      ) : null}
      {games.length > 1 && !offering ? (
        <GamePicks games={games} game={game} onPick={choose} />
      ) : null}
      <div className="lv-stage" ref={stage} data-swapped={swapped ? "" : undefined}>
        {lead ? (
          <Front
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
      </div>
      <LiveRow board={board} lead={lead} auto={auto} onPick={onPick} />

      <div
        className="lv-board"
        data-one={!results.length || !(next.length || coming.length) || undefined}
      >
        {next.length || idle.length || coming.length ? (
          <div>
            {ourNext.length || idle.length ? (
              <section aria-labelledby="lv-yours-next">
                <h2 className="bx-h2" id="lv-yours-next">
                  Yours, up next
                </h2>
                {byDay(ourNext)}
                {idle.length ? <Idle atlas={atlas} follows={idle} /> : null}
              </section>
            ) : null}
            {otherNext.length || coming.length ? (
              <section aria-labelledby="lv-next">
                <h2 className="bx-h2" id="lv-next">
                  Up next
                </h2>
                {coming.length ? (
                  <div className="lv-day">
                    <h3 className="lv-day-h">Events beginning</h3>
                    <div className="lv-list">
                      {coming.map((t) => (
                        <div className="lv-part" key={t.id}>
                          <Link
                            to="/tournament/$tournamentId"
                            params={{ tournamentId: t.id }}
                            className="lv-ev"
                            data-alone=""
                          >
                            <EventFace image={t.image} game={t.discipline} size={18} />
                            <b>{nameParts(t).head}</b>
                            <small>{times.day(`${t.start}T12:00:00Z`, now)}</small>
                            <ChevronRight size={16} aria-hidden />
                          </Link>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
                {byDay(otherNext)}
              </section>
            ) : null}
          </div>
        ) : null}
        {results.length ? (
          <div>
            {ourResults.length ? (
              <section aria-labelledby="lv-yours-results">
                <h2 className="bx-h2" id="lv-yours-results">
                  Your results
                </h2>
                {byDay(ourResults)}
              </section>
            ) : null}
            {otherResults.length ? (
              <section aria-labelledby="lv-results">
                <h2 className="bx-h2" id="lv-results">
                  Results
                </h2>
                {byDay(otherResults)}
              </section>
            ) : null}
          </div>
        ) : null}
      </div>
    </>
  );
}
