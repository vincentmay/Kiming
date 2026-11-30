import { Atlas, type Match, type Tournament, winnerOf } from "@bearing/domain";
import { Link } from "@tanstack/react-router";
import { ChevronRight, Star, Trophy } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import {
  type Upcoming,
  boardOf,
  byInterest,
  elsewhere,
  gamesOf,
  gather,
  leadMatch,
  recentForYou,
  scoreLine,
  upcomingForYou,
} from "../lib/view";
import { type Board, useBoard, useWide } from "./board";
import { Front, useRoom } from "./front";
import { plainName } from "./model";
import "./pages-live.css";
import "./pages-rank.css";
import { Moment } from "./sky";
import { hasRanking } from "./systems";
import { until } from "./time";
import { Disc, EventFace, GameIcon, Later, Ping, Tick, factsOf, revealed } from "./ui";
import { Welcome, welcomed } from "./welcome";

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
const TIER = { S: 0, A: 1, B: 2, C: 3, D: 4 } as const;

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

/** A game of one against one (chess): its rounds are many boards, and only the top few are shown. */
function single(atlas: Atlas, match: Match): boolean {
  return atlas.discipline(atlas.tournamentOf(match).discipline).competitor !== "team";
}

/**
 * The few matches of a group to show. Teams' matches stay in the order they came (the most
 * interesting first). Of a round of boards or divisions, the viewer's own come first and then the
 * top boards, as a chess site lists them; of a finished event only its latest round counts.
 */
function pick(atlas: Atlas, matches: Match[], n: number, latest = false): Match[] {
  const first = matches[0];
  if (!first) return [];
  if (!single(atlas, first) && first.sides.length <= 2) return matches.slice(0, n);
  const pool = latest
    ? matches.filter((m) => m.roundId === first.roundId || atlas.isFollowed(m))
    : matches;
  return [...pool]
    .sort(
      (a, b) =>
        Number(atlas.isFollowed(b)) - Number(atlas.isFollowed(a)) ||
        boardOf(atlas, a) - boardOf(atlas, b),
    )
    .slice(0, n);
}

/**
 * How many games a round of boards has on the day: "19 games", where only three are shown. A
 * league keeps its whole season in one round, so only the games of the same day count.
 */
function boardsIn(board: Board, matches: Match[]): number {
  const { atlas, times } = board;
  const rounds = new Set<string>();
  let n = 0;
  for (const m of matches) {
    if (rounds.has(m.roundId)) continue;
    rounds.add(m.roundId);
    const ids = atlas.roundOf(m)?.matchIds ?? [];
    const day = times.dayKey(m.scheduledAt);
    const same = ids.filter((id) => {
      const other = atlas.match(id);
      return other && times.dayKey(other.scheduledAt) === day;
    }).length;
    n += same || ids.length;
  }
  return n;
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

function fewPerFamily<T>(items: T[], tOf: (item: T) => Tournament, most = 2): T[] {
  const seen = new Map<string, number>();
  return items.filter((item) => {
    const k = familyOf(tOf(item));
    const n = seen.get(k) ?? 0;
    seen.set(k, n + 1);
    return n < most;
  });
}

/** Where in its event a group of matches is: "Round 9", "Stage 2", "Playoffs". */
function partOf(atlas: Atlas, matches: Match[]): string | undefined {
  const first = matches[0];
  if (!first) return undefined;
  const t = atlas.tournamentOf(first);
  const stage = atlas.stageOf(first);
  const round = atlas.roundOf(first);
  const rounds = new Set(matches.map((m) => m.roundId));
  const stages = new Set(matches.map((m) => m.stageId));
  const stageName = plain(stage.name, t) ? undefined : stage.name;
  if (rounds.size === 1 && round && !plain(round.name, t)) {
    // "Round 3" alone does not say which part of a Major it is in.
    if (stageName && t.stages.length > 1 && /^round\b/i.test(round.name))
      return `${stageName}, ${round.name}`;
    return round.name;
  }
  return stages.size === 1 ? stageName : undefined;
}

/** The round of a match in a few letters, where one group holds several rounds. */
function roundShort(atlas: Atlas, match: Match): string | undefined {
  const round = atlas.roundOf(match);
  const t = atlas.tournamentOf(match);
  if (!round || plain(round.name, t)) return undefined;
  return round.short || round.name;
}

/** An event's mark, or its game's sign where it has none. */
function Face({ t, size = 32 }: { t: Tournament; size?: number }) {
  return <EventFace image={t.image} game={t.discipline} size={size} />;
}

/**
 * The matches of one event, under its name. The name leads to the event; each match below it
 * to the match.
 */
function Group({
  t,
  part,
  aside,
  live,
  mine,
  children,
}: {
  t: Tournament;
  part?: string;
  /** On the right of the name: a day, or how many games there are in all. */
  aside?: ReactNode;
  live?: boolean;
  mine?: boolean;
  children: ReactNode;
}) {
  return (
    <section className="lv-grp" data-mine={mine ? "" : undefined}>
      <Link to="/tournament/$tournamentId" params={{ tournamentId: t.id }} className="lv-head">
        <Face t={t} />
        <span className="lv-name">
          <b>{t.name}</b>
          {part ? <small>{part}</small> : null}
        </span>
        <span className="lv-aside" data-live={live ? "" : undefined}>
          {aside}
          <ChevronRight size={16} aria-hidden />
        </span>
      </Link>
      <div className="lv-list">{children}</div>
    </section>
  );
}

/** When a match is, on the left of its row: live and what is being played, its time, or its day. */
function When({ board, match, part }: { board: Board; match: Match; part?: string }) {
  const { times, now } = board;
  if (match.status === "live") {
    const view = board.view(match);
    const what =
      view.discipline.id === "cs2" && view.game?.label
        ? view.game.label
        : view.game || view.solo
          ? // The narrow column holds one fact: the latest ("12:34", "move 23").
            factsOf(view.status.replace(/^Live(?: · )?/, "")).at(-1)
          : // Between two games there is no room for who took the last one: the row's score says.
            "Break";
    return (
      <span className="lv-when" data-s="live">
        <b>
          <Ping />
          Live
        </b>
        <small>{what || part}</small>
      </span>
    );
  }
  if (match.status === "scheduled") {
    const left = Date.parse(match.scheduledAt) - now;
    return (
      <span className="lv-when" data-s={left < HOUR ? "soon" : "next"}>
        <b>{times.clock(match.scheduledAt)}</b>
        <small>{left > 0 && left < 12 * HOUR ? until(match.scheduledAt, now, true) : part}</small>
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
      <small>{part}</small>
    </span>
  );
}

function Mine({ match, atlas }: { match: Match; atlas: Atlas }) {
  return atlas.isFollowed(match) ? (
    <Star size={15} className="bx-starred lv-star" aria-label="You follow this" />
  ) : null;
}

/**
 * Two sides, one above the other, each with its score on the right, as a football app lists a
 * match. The winner keeps the full weight; the loser greys. A chess game marks who has White.
 */
function PairRow({
  board,
  match,
  note,
  part,
}: {
  board: Board;
  match: Match;
  note?: string;
  part?: string;
}) {
  const { atlas } = board;
  const view = board.view(match);
  const [a, b] = view.sides;
  const live = match.status === "live";
  const done = match.status === "finished";
  const begun = match.status !== "scheduled" || view.resumes;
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
    <Link
      to="/match/$matchId"
      params={{ matchId: match.id }}
      className="lv-row"
      aria-label={`${a?.name ?? ""} against ${b?.name ?? ""}, ${view.tournament.name}`}
    >
      <When board={board} match={match} part={part} />
      <span className="lv-pair">
        {[a, b].map((side, i) =>
          side ? (
            <span className="lv-side" data-k={state(i)} key={side.id ?? i}>
              <Disc side={side} size={22} />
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
        {note ? <span className="lv-if">{note}</span> : null}
      </span>
      <Mine match={match} atlas={atlas} />
    </Link>
  );
}

/** A field of many (a Trackmania division): its name, and who leads it or won it. */
function FieldRow({ board, match, part }: { board: Board; match: Match; part?: string }) {
  const { atlas } = board;
  const view = board.view(match);
  const done = match.status === "finished";
  const live = match.status === "live";
  const top = view.standings.slice(0, 3);
  return (
    <Link
      to="/match/$matchId"
      params={{ matchId: match.id }}
      className="lv-row"
      aria-label={`${view.where}, ${view.tournament.name}`}
    >
      <When board={board} match={match} part={part} />
      <span className="lv-field">
        <b>{view.where}</b>
        {view.veiled && (live || done) ? (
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
      <Mine match={match} atlas={atlas} />
    </Link>
  );
}

function Row(props: { board: Board; match: Match; note?: string; part?: string }) {
  return props.match.sides.length > 2 ? <FieldRow {...props} /> : <PairRow {...props} />;
}

/**
 * Groups of unequal height in columns of about the same height, so that no hole is left beside
 * a tall group: the tallest are placed first, each in the shorter column, and every column then
 * reads in the order the groups came, the first of all top left.
 */
function inColumns<T>(items: T[], weigh: (item: T) => number, n: number): T[][] {
  const cols = Array.from({ length: Math.max(1, Math.min(n, items.length)) }, () => ({
    weight: 0,
    at: [] as number[],
  }));
  const byWeight = items.map((item, i) => ({ i, w: weigh(item) })).sort((x, y) => y.w - x.w);
  for (const { i, w } of byWeight) {
    const to = cols.reduce((least, c) => (c.weight < least.weight ? c : least));
    to.at.push(i);
    to.weight += w;
  }
  return cols
    .map((c) => c.at.sort((x, y) => x - y))
    .sort((x, y) => (x[0] ?? 0) - (y[0] ?? 0))
    .map((at) => at.map((i) => items[i]!));
}

/** One event's matches as a group: the few to show, and how many there are in all. */
function EventGroup({
  board,
  matches,
  rows,
  aside,
  latest,
  notes,
}: {
  board: Board;
  matches: Match[];
  rows: number;
  aside?: (shown: Match[]) => ReactNode;
  /** Of an event's results only its latest round of boards is shown. */
  latest?: boolean;
  notes?: Map<string, string>;
}) {
  const { atlas } = board;
  const first = matches[0]!;
  const t = atlas.tournamentOf(first);
  const shown = pick(atlas, matches, rows, latest);
  const many = new Set(shown.map((m) => m.roundId)).size > 1;
  const boards = single(atlas, first) || first.sides.length > 2;
  const live = matches.some((m) => m.status === "live");
  const hidden = matches.length - shown.length;
  return (
    <Group
      t={t}
      part={partOf(atlas, shown)}
      live={live}
      mine={matches.some((m) => atlas.isFollowed(m))}
      aside={
        aside?.(shown) ??
        (boards && first.sides.length <= 2
          ? `${boardsIn(board, shown)} games`
          : hidden > 0
            ? `${hidden} more`
            : null)
      }
    >
      {shown.map((m) => (
        <Row
          key={`${m.id}${notes?.get(m.id) ?? ""}`}
          board={board}
          match={m}
          note={notes?.get(m.id)}
          part={many ? roundShort(atlas, m) : undefined}
        />
      ))}
    </Group>
  );
}

/** An event being played now, for the rail: its mark, how far through it is, what is live. */
function RunningRow({
  board,
  t,
  live,
  at,
}: {
  board: Board;
  t: Tournament;
  live: number;
  /** The latest match of it that has begun, which says where it stands. */
  at?: Match;
}) {
  const { atlas, times, now } = board;
  const start = Date.parse(t.start);
  const end = Date.parse(t.end);
  const days = Math.max(1, Math.round((end - start) / DAY) + 1);
  const day = Math.min(days, Math.max(1, Math.floor((now - start) / DAY) + 1));
  // A season of months is counted in weeks: "Day 5 of 110" says little.
  const long = days > 31;
  const weeks = Math.ceil(days / 7);
  const week = Math.min(weeks, Math.ceil(day / 7));
  const where = at ? partOf(atlas, [at]) : undefined;
  const stage =
    t.stages.find((s) => Date.parse(s.start) <= now && now <= Date.parse(s.end) + DAY) ??
    t.stages.find((s) => Date.parse(s.start) > now);
  const said = where ?? (stage && !plain(stage.name, t) ? stage.name : undefined);
  return (
    <Link to="/tournament/$tournamentId" params={{ tournamentId: t.id }} className="lv-ev">
      <Face t={t} size={34} />
      <span className="lv-ev-main">
        <b>{t.name}</b>
        <span className="lv-bar" aria-hidden>
          <i style={{ width: `${Math.max(4, (day / days) * 100)}%` }} />
        </span>
        <span className="lv-ev-foot">
          <span>{said ?? `Ends ${times.date(t.end)}`}</span>
          <span>
            {long ? `Week ${week} of ${weeks}` : days > 1 ? `Day ${day} of ${days}` : "Today"}
          </span>
        </span>
      </span>
      {live ? (
        <span className="lv-ev-live" aria-label={`${live} live`}>
          <Ping />
          {live}
        </span>
      ) : null}
    </Link>
  );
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
  const lead = useLead(atlas, leadMatch(atlas, mine));
  const order = byInterest(atlas);
  const theirs = useMemo(() => gamesOf(atlas), [atlas]);

  // Live now, by event: the events the viewer follows first, then those of their games, then the
  // biggest. Each event shows its few best matches or top boards.
  const liveGroups = gather(
    atlas
      .live()
      .filter((m) => m.id !== lead?.id)
      .sort(order),
    (m) => m.tournamentId,
  );
  const liveAll = atlas.live().length;
  const liveShown = fewPerFamily(liveGroups, (g) => atlas.tournamentOf(g.matches[0]!)).slice(
    0,
    wide ? 6 : 4,
  );

  // Next: what the viewer follows, then what comes next at the top of their games and of every
  // game, each event on each day one group.
  const skip = new Set([lead?.id ?? ""]);
  const ownNext = mine.filter((u) => u.match.id !== lead?.id).slice(0, 8);
  const notes = new Map<string, string>();
  for (const u of ownNext) {
    const note = condition(atlas, u);
    if (note) notes.set(u.match.id, note);
    skip.add(u.match.id);
  }
  const dayOf = (m: Match) => `${times.dayKey(m.scheduledAt)}|${m.tournamentId}`;
  const nextMine = gather(
    ownNext.map((u) => u.match),
    dayOf,
  ).slice(0, 3);
  const nextBig = fewPerFamily(gather(elsewhere(atlas, skip, 8), dayOf), (g) =>
    atlas.tournamentOf(g.matches[0]!),
  ).slice(0, Math.max(2, (wide ? 5 : 3) - nextMine.length));

  // Results: the viewer's own, then the latest of the biggest events, a day and a half back.
  // A round of forty chess games is one line under its event, not forty.
  const ownDone = recentForYou(atlas, 6).filter((m) => m.id !== lead?.id);
  const doneMine = gather(ownDone, (m) => m.tournamentId).slice(0, 2);
  const since = now - 36 * HOUR;
  const recent = atlas.recent().filter((m) => !atlas.isFollowed(m) && m.id !== lead?.id);
  const fresh = recent.filter((m) => Date.parse(m.scheduledAt) >= since);
  const doneBig = fewPerFamily(
    gather(fresh.length ? fresh : recent.slice(0, 80), (m) => m.tournamentId)
      .map((g) => ({ ...g, t: atlas.tournamentOf(g.matches[0]!) }))
      .sort(
        (x, y) =>
          Number(theirs.size > 0 && !theirs.has(x.t.discipline)) -
            Number(theirs.size > 0 && !theirs.has(y.t.discipline)) ||
          TIER[x.t.tier] - TIER[y.t.tier] ||
          y.matches[0]!.scheduledAt.localeCompare(x.matches[0]!.scheduledAt),
      ),
    (g) => g.t,
  ).slice(0, wide ? 5 : 4);

  // Beside it all on a wide screen, and below it on a phone: the events being played now, the
  // viewer's first, with how far through each is. Kiming knows every event's days and stages;
  // this is where the rest of the week's competitions are one tap away.
  const running = useMemo(() => {
    const count = new Map<string, { live: number; mine: boolean; at?: Match }>();
    for (const m of atlas.world.matches) {
      const c = count.get(m.tournamentId) ?? { live: 0, mine: false };
      if (m.status === "live") c.live += 1;
      if (m.status !== "scheduled" && (!c.at || m.scheduledAt > c.at.scheduledAt)) c.at = m;
      if (!c.mine && atlas.isFollowed(m)) c.mine = true;
      count.set(m.tournamentId, c);
    }
    const all = atlas.world.tournaments
      .filter(
        (t) =>
          count.has(t.id) &&
          Date.parse(t.start) <= now &&
          now <= Date.parse(t.end) + DAY &&
          (!game || t.discipline === game),
      )
      .map((t) => ({ t, ...count.get(t.id)! }))
      .sort(
        (x, y) =>
          Number(y.mine) - Number(x.mine) ||
          Number(theirs.size > 0 && !theirs.has(x.t.discipline)) -
            Number(theirs.size > 0 && !theirs.has(y.t.discipline)) ||
          TIER[x.t.tier] - TIER[y.t.tier] ||
          Number(y.live > 0) - Number(x.live > 0) ||
          x.t.end.localeCompare(y.t.end),
      );
    return { all: all.length, few: fewPerFamily(all, (r) => r.t) };
  }, [atlas, now, game, theirs]);

  const liveRows = (m: Match) => (single(atlas, m) ? 3 : wide ? 4 : 3);
  const { why, mine: own } = lead ? reason(atlas, lead) : { why: undefined, mine: false };
  const day = (m: Match) => times.day(m.scheduledAt, now);

  if (asking) return <Welcome board={whole} onDone={() => setAsking(false)} />;

  const events = running.few.length ? (
    <section className="lv-rail" aria-labelledby="lv-events">
      <h2 className="bx-h2" id="lv-events">
        Events now
        {running.all > Math.min(running.few.length, wide ? 8 : 4) ? (
          <Link to="/schedule">
            All {running.all}
            <ChevronRight size={15} aria-hidden />
          </Link>
        ) : null}
      </h2>
      <div className="lv-evs">
        {running.few.slice(0, wide ? 8 : 4).map((r) => (
          <RunningRow key={r.t.id} board={board} t={r.t} live={r.live} at={r.at} />
        ))}
      </div>
    </section>
  ) : null;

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
              <GameIcon game={d.id} size={16} />
              {d.short}
            </button>
          ))}
          {/* One game picked: the way to its rankings, quietly at the end of the row. */}
          {game && hasRanking(whole.atlas, game) ? (
            <Link to="/ranking/$discipline" params={{ discipline: game }} className="bx-games-rank">
              <Trophy size={15} aria-hidden />
              Ranking
              <ChevronRight size={15} aria-hidden />
            </Link>
          ) : null}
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

      <div className="lv-cols">
        <div className="lv-main">
          {liveShown.length ? (
            <section className="lv-sec" aria-labelledby="lv-live">
              <h2 className="bx-h2" id="lv-live">
                Live now
                {liveGroups.length > liveShown.length ? (
                  <Link to="/schedule">
                    All {liveAll} live
                    <ChevronRight size={15} aria-hidden />
                  </Link>
                ) : null}
              </h2>
              <div className="lv-grid">
                {inColumns(
                  liveShown,
                  // A group's head and its rows, in rows.
                  (g) => 1 + Math.min(g.matches.length, liveRows(g.matches[0]!)),
                  wide ? 2 : 1,
                ).map((col, i) => (
                  <div className="lv-stack" key={i}>
                    {col.map((g) => (
                      <EventGroup
                        key={g.key}
                        board={board}
                        matches={g.matches}
                        rows={liveRows(g.matches[0]!)}
                        aside={(shown) =>
                          // A league keeps its season in one round: what it has live is the count.
                          plain(
                            atlas.roundOf(g.matches[0]!)?.name,
                            atlas.tournamentOf(g.matches[0]!),
                          )
                            ? `${g.matches.length + (lead?.tournamentId === g.key ? 1 : 0)} live`
                            : single(atlas, g.matches[0]!) && g.matches[0]!.sides.length <= 2
                              ? `${boardsIn(board, shown)} games`
                              : g.matches.length > shown.length
                                ? `${g.matches.length} live`
                                : null
                        }
                      />
                    ))}
                  </div>
                ))}
              </div>
            </section>
          ) : lead?.status === "live" ? (
            <p className="bx-quiet lv-sec">Nothing else is live right now.</p>
          ) : null}

          <div className="lv-pair-cols">
            <section className="lv-sec" aria-labelledby="lv-next">
              <h2 className="bx-h2" id="lv-next">
                Next
                <Link to="/schedule">
                  Schedule
                  <ChevronRight size={15} aria-hidden />
                </Link>
              </h2>
              <div className="lv-stack">
                {[...nextMine, ...nextBig].map((g) => (
                  <EventGroup
                    key={g.key}
                    board={board}
                    matches={g.matches}
                    rows={single(atlas, g.matches[0]!) ? 3 : wide ? 4 : 3}
                    notes={notes}
                    aside={() => day(g.matches[0]!)}
                  />
                ))}
                {nextMine.length || nextBig.length ? null : (
                  <p className="bx-quiet">
                    {following
                      ? "Nothing more is scheduled for what you follow."
                      : "Nothing is scheduled."}
                  </p>
                )}
              </div>
            </section>

            <section className="lv-sec" aria-labelledby="lv-done">
              <h2 className="bx-h2" id="lv-done">
                Results
              </h2>
              <div className="lv-stack">
                {[...doneMine, ...doneBig].map((g) => (
                  <EventGroup
                    key={`done${g.key}`}
                    board={board}
                    matches={g.matches}
                    rows={single(atlas, g.matches[0]!) ? 1 : 3}
                    latest
                  />
                ))}
                {doneMine.length || doneBig.length ? null : (
                  <p className="bx-quiet">No results yet.</p>
                )}
              </div>
            </section>
          </div>
        </div>
        {events}
      </div>
    </>
  );
}
