import { type Atlas, type Match, type Tournament, prominence, winnerOf } from "@bearing/domain";
import { Link, useNavigate } from "@tanstack/react-router";
import { ChevronDown, ChevronRight, LayoutGrid, Rows3, Trophy, X } from "lucide-react";
import { type CSSProperties, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import {
  type Listed,
  type LiveOne,
  bundle,
  forYou,
  gamesOf,
  leadMatch,
  liveTiles,
  scoreLine,
  soonWeight,
  type Upcoming,
  upcomingForYou,
} from "../lib/view";
import { type Board, useBoard, useWide } from "./board";
import { Front, useRoom } from "./front";
import { conditionOf } from "./rows";
import { GameFollows, GamePicks, onlyGame, useGame } from "./games";
import type { MatchView } from "./model";
import { plainName } from "./model";
import "./pages-live.css";
import "./pages-rank.css";
import { Moment } from "./sky";
import { hasRanking } from "./systems";
import { until } from "./time";
import { Disc, EventFace, Later, Meta, Ping, Tick, factsOf, revealed } from "./ui";
import { putWelcomeAside, welcomed } from "./welcome";

/*
 * Live answers three questions, in this order: what is on now, what is next, and what just
 * happened. On top, one match on the sky card; under it every other match being played, as a
 * row of tiles that put their match on the card. Then the matches still to come, a day at a
 * time, and the latest results, with the events under way beside them.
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
function reason(atlas: Atlas, match: Match): { why?: string; mine: boolean } {
  const followed = match.sides
    .map((s) => s.competitorId)
    .find((id) => id && atlas.followsCompetitor(id));
  const mine = atlas.isFollowed(match);
  if (match.status === "live") {
    if (followed) return { why: `You follow ${plainName(atlas, followed)}`, mine: true };
    if (mine) return { why: "From what you follow", mine: true };
    return { why: "Biggest match live", mine: false };
  }
  if (mine) return { why: "Your next match", mine: true };
  return { why: "Next big match", mine: false };
}

/** Names that say nothing beside the event's own: "Matches", "Rounds", "Round robin". */
function plain(name: string | undefined, t: Tournament): boolean {
  return (
    !name ||
    /^(matches|games|main|main event|rounds?|round robin|swiss)$/i.test(name.trim()) ||
    name === t.name
  );
}

/**
 * The family an event belongs to: the London Chess Classic for its Masters and its Swiss. A
 * list shows at most two of one family, so that one festival's five sections do not fill it.
 */
function familyOf(t: Tournament): string {
  return t.series ?? t.name.split(": ")[0] ?? t.name;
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

/**
 * Where an event stands: the part it is at ("Quarterfinals", "Round 5"), its day of all its
 * days (a season of months in weeks).
 */
function progressOf(board: Board, t: Tournament, at?: Match) {
  const { atlas, times, now } = board;
  const start = Date.parse(t.start);
  const end = Date.parse(t.end);
  const days = Math.max(1, Math.round((end - start) / DAY) + 1);
  const day = Math.min(days, Math.max(1, Math.floor((now - start) / DAY) + 1));
  const weeks = Math.ceil(days / 7);
  const week = Math.min(weeks, Math.ceil(day / 7));
  const where = at ? partOf(atlas, at) : undefined;
  const stage =
    t.stages.find((s) => Date.parse(s.start) <= now && now <= Date.parse(s.end) + DAY) ??
    t.stages.find((s) => Date.parse(s.start) > now);
  const said = where ?? (stage && !plain(stage.name, t) ? stage.name : undefined);
  const count =
    now < start
      ? `Begins ${times.date(t.start)}`
      : days > 31
        ? `Week ${week} of ${weeks}`
        : days > 1
          ? `Day ${day} of ${days}`
          : "Today";
  return { said, count };
}

/** What is happening in a match being played, in the fewest words: "Map 2", "move 34", "Break". */
function nowIn(view: MatchView): string {
  if (view.discipline.id === "cs2" && view.game?.label) return view.game.label;
  if (view.game || view.solo) return factsOf(view.status.replace(/^Live(?: · )?/, "")).at(-1) ?? "";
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
  const today = times.dayKey(match.scheduledAt) === times.dayKey(now);
  return (
    <span className="lv-when" data-s="done">
      <b>
        {today
          ? times.clock(match.scheduledAt)
          : `${times.weekday(match.scheduledAt)} ${times.dayOfMonth(match.scheduledAt)}`}
      </b>
      <small>{today ? "" : times.clock(match.scheduledAt)}</small>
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
    <span className="lv-pair">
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

/** The event a row belongs to, small under it: its mark, its name and the part it is at. */
function EventOf({ atlas, match }: { atlas: Atlas; match: Match }) {
  const t = atlas.tournamentOf(match);
  return (
    <span className="lv-ev">
      <EventFace image={t.image} game={t.discipline} size={16} />
      <Meta facts={[{ k: "lead", v: t.name }, partOf(atlas, match)]} />
    </span>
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

/**
 * A match in a list, or a whole round of an event folded into one row. The whole row leads to the
 * match (a round to its event); a hidden score keeps its own button.
 */
function Row({ board, item, note }: { board: Board; item: Listed; note?: string }) {
  const { atlas } = board;
  if (item.kind === "round") {
    const first = item.matches[0]!;
    const t = atlas.tournamentOf(first);
    const done = item.matches.filter((m) => m.status === "finished").length;
    const games = `${item.matches.length} games`;
    const played = done === item.matches.length;
    // A round its source calls only "Matches" is said by its stage, or else by its games alone.
    const part = partOf(atlas, first);
    const round = part ?? games;
    const said = part ? (played ? `${games} played` : games) : played ? "All played" : "";
    return (
      <div className="lv-row">
        <Link
          to="/tournament/$tournamentId"
          params={{ tournamentId: t.id }}
          className="lv-pick"
          aria-label={`${t.name}, ${round}`}
        />
        <When board={board} match={first} />
        <span className="lv-main">
          <span className="lv-round">
            <Sign>
              <Rows3 size={12} strokeWidth={2.4} />
            </Sign>
            <b>{round}</b>
            <small>{said}</small>
          </span>
          <span className="lv-ev">
            <EventFace image={t.image} game={t.discipline} size={16} />
            <Meta facts={[{ k: "lead", v: t.name }]} />
          </span>
        </span>
        <ChevronRight className="lv-end" size={18} aria-hidden />
      </div>
    );
  }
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
        <EventOf atlas={atlas} match={match} />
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
        <b>{t.name}</b>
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
  const ones = useMemo(() => liveTiles(atlas, auto), [atlas, auto]);
  const live = ones.filter((o) => o.match.status === "live").length;
  // One match alone is the one on the card: a tile would say it twice.
  if (ones.length < 2) return null;
  const fold = wide && ones.length > TILES;
  const shown = fold && !all ? ones.slice(0, TILES) : ones;
  return (
    <section className="lv-now" aria-labelledby="lv-now">
      <h2 className="bx-h2" id="lv-now">
        <span>
          Live now
          <small>{live}</small>
        </span>
        {atlas.live().length > 1 ? (
          <Link to="/watch">
            <LayoutGrid size={15} aria-hidden />
            Multi-view
          </Link>
        ) : null}
      </h2>
      <div className="lv-tiles">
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
          {all ? "Show fewer" : `Show all ${ones.length}`}
          <ChevronDown size={16} aria-hidden data-open={all ? "" : undefined} />
        </button>
      ) : null}
    </section>
  );
}

/** The few that matter most of a list, by `weigh`, then in the order `order` puts them. */
function topOf<T>(
  items: T[],
  n: number,
  weigh: (item: T) => number,
  order: (a: T, b: T) => number,
) {
  return [...items]
    .sort((a, b) => weigh(b) - weigh(a))
    .slice(0, n)
    .sort(order);
}

const matchesOf = (item: Listed): Match[] => (item.kind === "match" ? [item.match] : item.matches);
const timeOf = (item: Listed): string => matchesOf(item)[0]!.scheduledAt;

/**
 * The matches still to come: the next day and a half, the viewer's own within the week, the ones
 * that matter most where there are many (a round of forty boards as one row). With nothing in the
 * day and a half, the next day that has something.
 */
function nextOf(
  board: Pick<Board, "atlas" | "now" | "times">,
  mine: Upcoming[],
  skip: string | undefined,
  n: number,
): Listed[] {
  const { atlas, now } = board;
  const games = gamesOf(atlas);
  const iffy = new Set(mine.filter((u) => u.conditional).map((u) => u.match.id));
  const known = (m: Match) =>
    m.sides.every((s) => s.competitorId) || atlas.isFollowed(m) || iffy.has(m.id);
  const coming = atlas.world.matches.filter((m) => m.status === "scheduled" && m.id !== skip);
  let near = coming.filter((m) => {
    const at = Date.parse(m.scheduledAt);
    if (at < now - 3 * HOUR) return false;
    if (at <= now + 36 * HOUR) return known(m);
    return at <= now + 7 * DAY && (atlas.isFollowed(m) || iffy.has(m.id));
  });
  if (!near.some((m) => Date.parse(m.scheduledAt) <= now + 36 * HOUR)) {
    const later = coming
      .filter((m) => Date.parse(m.scheduledAt) > now && known(m))
      .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
    const day = later[0] ? board.times.dayKey(later[0].scheduledAt) : undefined;
    near = [...near, ...later.filter((m) => board.times.dayKey(m.scheduledAt) === day)];
  }
  near = [...new Set(near)].sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
  const weigh = (item: Listed) =>
    Math.max(
      ...matchesOf(item).map(
        (m) =>
          soonWeight(atlas, m, now) +
          (atlas.isFollowed(m) || iffy.has(m.id) ? 100_000 : 0) -
          (forYou(atlas, m, games) ? 0 : 50_000),
      ),
    );
  return topOf(bundle(atlas, near), n, weigh, (a, b) => timeOf(a).localeCompare(timeOf(b)));
}

/**
 * The latest results: the last day and a half, the viewer's own of the week; on a quiet stretch
 * the latest there are. The viewer's own and those that mattered most, newest first.
 */
function resultsOf(
  board: Pick<Board, "atlas" | "now">,
  skip: string | undefined,
  n: number,
): Listed[] {
  const { atlas, now } = board;
  const games = gamesOf(atlas);
  let done = atlas.world.matches.filter((m) => {
    if (m.status !== "finished" || m.id === skip) return false;
    const at = Date.parse(m.scheduledAt);
    return at <= now && (at >= now - 36 * HOUR || (at >= now - 7 * DAY && atlas.isFollowed(m)));
  });
  if (!done.length)
    done = atlas
      .recent(new Date(now).toISOString())
      .filter((m) => m.id !== skip)
      .slice(0, 24);
  done.sort((a, b) => b.scheduledAt.localeCompare(a.scheduledAt));
  const weigh = (item: Listed) =>
    Math.max(
      ...matchesOf(item).map(
        (m) =>
          prominence(atlas, atlas.tournamentOf(m)) -
          4 * ((now - Date.parse(m.scheduledAt)) / HOUR) +
          (atlas.isFollowed(m) ? 100_000 : 0) -
          (forYou(atlas, m, games) ? 0 : 50_000),
      ),
    );
  return topOf(bundle(atlas, done), n, weigh, (a, b) => timeOf(b).localeCompare(timeOf(a)));
}

/** An event under way, in one row: where it stands, and what of it is on now or next. */
interface Running {
  t: Tournament;
  live: number;
  next?: Match;
  at?: Match;
  weight: number;
}

/**
 * The events of now: those being played, those with something in the next day and a half,
 * those running between match days, and those beginning within three days. The viewer's own
 * first, then live, then by how much they matter; at most two of one festival.
 */
function eventsOf(board: Pick<Board, "atlas" | "now" | "times">, n: number): Running[] {
  const { atlas, now, times } = board;
  const games = gamesOf(atlas);
  const today = times.dayKey(now);
  const soon = times.dayKey(now + 3 * DAY);
  const by = new Map<string, Running>();
  const runningOf = (t: Tournament) => {
    let r = by.get(t.id);
    if (!r) by.set(t.id, (r = { t, live: 0, weight: 0 }));
    return r;
  };
  for (const m of atlas.world.matches) {
    const at = Date.parse(m.scheduledAt);
    const t = atlas.tournament(m.tournamentId);
    if (!t) continue;
    if (m.status === "live") {
      const r = runningOf(t);
      r.live++;
      r.at ??= m;
    } else if (m.status === "scheduled" && at >= now - 3 * HOUR && at <= now + 36 * HOUR) {
      const r = runningOf(t);
      if (!r.next || m.scheduledAt < r.next.scheduledAt) r.next = m;
    }
  }
  for (const t of atlas.world.tournaments)
    if (t.start <= soon && today <= t.end && !by.has(t.id)) runningOf(t);
  const list = [...by.values()];
  for (const r of list) {
    const own = atlas.world.follows.some((f) => f.kind === "tournament" && f.id === r.t.id);
    const theirs = !games.size || games.has(r.t.discipline);
    const begun = Date.parse(r.t.start) <= now;
    r.weight =
      prominence(atlas, r.t) +
      (r.live ? 1000 : r.next ? 500 : begun ? 0 : -200) +
      (own || (r.at && atlas.isFollowed(r.at)) || (r.next && atlas.isFollowed(r.next))
        ? 100_000
        : 0) -
      (theirs ? 0 : 50_000);
  }
  list.sort((a, b) => b.weight - a.weight);
  const seen = new Map<string, number>();
  const out: Running[] = [];
  for (const r of list) {
    const k = familyOf(r.t);
    const had = seen.get(k) ?? 0;
    if (had >= 2) continue;
    seen.set(k, had + 1);
    out.push(r);
    if (out.length >= n) break;
  }
  return out;
}

/** One event under way: its mark and name, where it stands, and what of it is on now or next. */
function EventRow({ board, r }: { board: Board; r: Running }) {
  const { times, now } = board;
  const { said, count } = progressOf(board, r.t, r.at);
  return (
    <Link to="/tournament/$tournamentId" params={{ tournamentId: r.t.id }} className="lv-event">
      <EventFace image={r.t.image} game={r.t.discipline} size={34} />
      <span className="lv-name">
        <b>{r.t.name}</b>
        <Meta facts={[said, count]} />
      </span>
      <span className="lv-aside" data-live={r.live ? "" : undefined}>
        {r.live ? (
          <>
            <Ping />
            {r.live} live
          </>
        ) : r.next ? (
          <span>
            <small>{times.day(r.next.scheduledAt, now)}</small>
            {times.clock(r.next.scheduledAt)}
          </span>
        ) : null}
      </span>
    </Link>
  );
}

export function Today({ focus }: { focus?: string }) {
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
  const narrowed = useMemo(
    () => (game ? onlyGame(whole.atlas, game) : undefined),
    [whole.atlas, game],
  );
  const board = narrowed ? { ...whole, atlas: narrowed } : whole;
  const { atlas, now } = board;
  const wide = useWide();
  const room = useRoom();
  const navigate = useNavigate();
  const stage = useRef<HTMLDivElement>(null);
  const following = atlas.world.follows.length > 0;
  // While nothing is followed, a card under the live matches offers to make Live the viewer's
  // own. It stays put while they follow from it (so a tap does not pull it away) and goes once
  // closed.
  const [offering, setOffering] = useState(() => !following && !welcomed());

  // On top: the match the viewer put there from the tiles, or the one that matters most now.
  const mine = useMemo(() => upcomingForYou(atlas), [atlas]);
  const auto = useLead(atlas, leadMatch(atlas, mine, now));
  const asked = focus ? atlas.match(focus) : undefined;
  const picked = asked && asked.id !== auto?.id ? asked : undefined;
  const lead = picked ?? auto;
  // The card changes softly from the first press on; the page's first match simply stands.
  const [swapped, setSwapped] = useState(false);
  const setFocus = (m: Match | undefined) =>
    void navigate({ to: "/", search: m ? { m: m.id } : {}, replace: true, resetScroll: false });
  const onPick = (m: Match) => {
    if (m.id === lead?.id) return;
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
  const notes = new Map<string, string>();
  for (const u of mine) {
    const note = conditionOf(atlas, u);
    if (note) notes.set(u.match.id, note);
  }

  const { times } = board;
  // What is on the card is not listed again under it.
  const skip = lead?.id;
  const next = useMemo(
    () => nextOf({ atlas, now, times }, mine, skip, wide ? 10 : 7),
    [atlas, now, times, mine, skip, wide],
  );
  const results = useMemo(
    () => resultsOf({ atlas, now }, skip, wide ? 8 : 6),
    [atlas, now, skip, wide],
  );
  const events = useMemo(
    () => eventsOf({ atlas, now, times }, wide ? 10 : 6),
    [atlas, now, times, wide],
  );
  // The matches to come, a day at a time: a time alone does not say which day.
  const days: { key: string; label: string; items: Listed[] }[] = [];
  for (const item of next) {
    const key = times.dayKey(timeOf(item));
    const last = days.at(-1);
    if (last?.key === key) last.items.push(item);
    else days.push({ key, label: times.day(timeOf(item), now), items: [item] });
  }

  const { why, mine: own } = picked
    ? // The viewer's own pick needs no reason beyond theirs, unless it is one they follow.
      reason(atlas, picked).mine
      ? reason(atlas, picked)
      : { why: undefined, mine: false }
    : lead
      ? reason(atlas, lead)
      : { why: undefined, mine: false };

  const rows = (items: Listed[]) =>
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
      {games.length > 1 ? (
        <GamePicks games={games} game={game} onPick={choose}>
          {/* One game picked: the way to its rankings, quietly at the end of the row. */}
          {game && hasRanking(whole.atlas, game) ? (
            <Link to="/ranking/$discipline" params={{ discipline: game }} className="bx-games-rank">
              <Trophy size={15} aria-hidden />
              Ranking
              <ChevronRight size={15} aria-hidden />
            </Link>
          ) : null}
        </GamePicks>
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
      {offering ? (
        <section className="lv-yours" aria-labelledby="lv-yours">
          <h2 id="lv-yours">Make Live yours</h2>
          <p>Add your games, and star a team or a player: their matches come first here.</p>
          <GameFollows games={whole.atlas.world.disciplines} />
          <Link to="/following/add" className="lv-yours-more">
            Pick teams and players
            <ChevronRight size={15} aria-hidden />
          </Link>
          <button
            type="button"
            className="lv-yours-x"
            aria-label="Close"
            onClick={() => {
              putWelcomeAside();
              setOffering(false);
            }}
          >
            <X size={18} aria-hidden />
          </button>
        </section>
      ) : null}

      <div className="lv-board">
        <div className="lv-main-col">
          <section aria-labelledby="lv-next">
            <h2 className="bx-h2" id="lv-next">
              Up next
              <Link to="/schedule">
                Schedule
                <ChevronRight size={15} aria-hidden />
              </Link>
            </h2>
            {days.length ? (
              days.map((d) => (
                <div className="lv-day" key={d.key}>
                  <h3 className="lv-day-h">{d.label}</h3>
                  <div className="lv-list">{rows(d.items)}</div>
                </div>
              ))
            ) : (
              <p className="bx-quiet lv-none">
                {following
                  ? "Nothing more is scheduled for what you follow."
                  : "Nothing more is scheduled."}
              </p>
            )}
          </section>
          {results.length ? (
            <section aria-labelledby="lv-results">
              <h2 className="bx-h2" id="lv-results">
                Results
              </h2>
              <div className="lv-list">{rows(results)}</div>
            </section>
          ) : null}
        </div>
        {events.length ? (
          <section className="lv-side-col" aria-labelledby="lv-events">
            <h2 className="bx-h2" id="lv-events">
              Events
              <Link to="/schedule">
                All
                <ChevronRight size={15} aria-hidden />
              </Link>
            </h2>
            <div className="lv-list">
              {events.map((r) => (
                <EventRow key={r.t.id} board={board} r={r} />
              ))}
            </div>
          </section>
        ) : null}
      </div>
    </>
  );
}
