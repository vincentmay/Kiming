import {
  Atlas,
  type Match,
  type Tournament,
  isTopEvent,
  matchProminence,
  prominence,
  winnerOf,
} from "@bearing/domain";
import { Link, useNavigate } from "@tanstack/react-router";
import { ChevronDown, ChevronRight, LayoutGrid, RotateCcw, Trophy, X } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import {
  boardOf,
  gamesOf,
  gather,
  leadMatch,
  scoreLine,
  soonWeight,
  type Upcoming,
  upcomingForYou,
} from "../lib/view";
import { type Board, useBoard, useWide } from "./board";
import { Front, useRoom } from "./front";
import { conditionOf } from "./rows";
import { GameFollows, GamePicks, onlyGame, useGame } from "./games";
import { plainName } from "./model";
import "./pages-live.css";
import "./pages-rank.css";
import { Moment } from "./sky";
import { hasRanking } from "./systems";
import { until } from "./time";
import { Disc, EventFace, Later, Ping, Tick, factsOf, revealed } from "./ui";
import { putWelcomeAside, welcomed } from "./welcome";

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;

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

/** Putting a match on top of the page. */
type OnPick = (match: Match) => void;

interface RowProps {
  board: Board;
  match: Match;
  note?: string;
  part?: string;
  /** This match is the one on top of the page. */
  on: boolean;
  onPick: OnPick;
}

/**
 * A match in a card. A press on it puts it on top of the page, where it is told in full; the
 * arrow at its end opens its own page. Both are buttons of their own, so a keyboard reaches each.
 */
function RowShell({
  match,
  label,
  on,
  onPick,
  children,
}: Pick<RowProps, "match" | "on" | "onPick"> & { label: string; children: ReactNode }) {
  return (
    <div className="lv-row" data-on={on ? "" : undefined}>
      <button
        type="button"
        className="lv-pick"
        aria-pressed={on}
        aria-label={`Show ${label} on top`}
        onClick={() => onPick(match)}
      />
      {children}
      <span className="lv-end">
        <Link
          to="/match/$matchId"
          params={{ matchId: match.id }}
          className="lv-go"
          aria-label={`Open ${label}`}
        >
          <ChevronRight size={18} aria-hidden />
        </Link>
      </span>
    </div>
  );
}

/**
 * Two sides, one above the other, each with its score on the right, as a football app lists a
 * match. The winner keeps the full weight; the loser greys. A chess game marks who has White.
 */
function PairRow({ board, match, note, part, on, onPick }: RowProps) {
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
    <RowShell
      match={match}
      on={on}
      onPick={onPick}
      label={`${a?.name ?? ""} against ${b?.name ?? ""}`}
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
    </RowShell>
  );
}

/** A field of many (a Trackmania division): its name, and who leads it or won it. */
function FieldRow({ board, match, part, on, onPick }: RowProps) {
  const view = board.view(match);
  const done = match.status === "finished";
  const live = match.status === "live";
  const top = view.standings.slice(0, 3);
  return (
    <RowShell match={match} on={on} onPick={onPick} label={view.where}>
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
    </RowShell>
  );
}

function Row(props: RowProps) {
  return props.match.sides.length > 2 ? <FieldRow {...props} /> : <PairRow {...props} />;
}

/**
 * Cards of unequal height in columns, in the order they matter: each in turn goes to the column
 * that is shorter so far, so the first stands top left, the second top right, and the eye reads
 * them down the page in about their order, with no hole beside a tall card.
 */
function inColumns<T>(items: T[], weigh: (item: T) => number, n: number): T[][] {
  const cols = Array.from({ length: Math.max(1, Math.min(n, items.length)) }, () => ({
    weight: 0,
    items: [] as T[],
  }));
  for (const item of items) {
    const to = cols.reduce((least, c) => (c.weight < least.weight ? c : least));
    to.items.push(item);
    to.weight += weigh(item);
  }
  return cols.map((c) => c.items);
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
  const long = days > 31;
  const weeks = Math.ceil(days / 7);
  const week = Math.min(weeks, Math.ceil(day / 7));
  const where = at ? partOf(atlas, [at]) : undefined;
  const stage =
    t.stages.find((s) => Date.parse(s.start) <= now && now <= Date.parse(s.end) + DAY) ??
    t.stages.find((s) => Date.parse(s.start) > now);
  const said = where ?? (stage && !plain(stage.name, t) ? stage.name : undefined);
  const count =
    now < start
      ? `Begins ${times.date(t.start)}`
      : long
        ? `Week ${week} of ${weeks}`
        : days > 1
          ? `Day ${day} of ${days}`
          : "Today";
  return { said, count };
}

/** One event on Live: what of it is live, what comes next and what has just ended. */
interface Card {
  t: Tournament;
  live: Match[];
  next: Match[];
  done: Match[];
  weight: number;
}

const cardSize = (c: Card) => c.live.length + c.next.length + c.done.length;

/**
 * An event, once, with all of its matches around now: the live ones, those still to come day by
 * day, and the latest results. A chess round of forty boards shows its top boards (the viewer's
 * own first) until the card is opened in full.
 */
function EventCard({
  board,
  card,
  focus,
  onPick,
  notes,
  onFold,
}: {
  board: Board;
  card: Card;
  focus?: string;
  onPick: OnPick;
  notes: Map<string, string>;
  /** Folds the card back into its line, where it was opened from one. */
  onFold?: () => void;
}) {
  const [all, setAll] = useState(false);
  const { atlas, times, now } = board;
  const { t } = card;
  const first = card.live[0] ?? card.next[0] ?? card.done[0]!;
  const boards = single(atlas, first) || first.sides.length > 2;
  const few = (list: Match[], n: number, latest = false) =>
    all ? list : boards ? pick(atlas, list, n, latest) : list.slice(0, n);
  const live = few(card.live, boards ? 3 : 4);
  const next = few(card.next, live.length ? 2 : 3);
  const done = few(card.done, live.length || next.length ? 2 : 3, true);
  const shown = live.length + next.length + done.length;
  const total = cardSize(card);
  const progress = progressOf(board, t, card.live[0] ?? card.done[0]);
  // The matches still to come, a day at a time: a time alone does not say which day.
  const days = gather(next, (m) => times.dayKey(m.scheduledAt));
  const segments: { key: string; label: string; matches: Match[] }[] = [
    { key: "live", label: "Live", matches: live },
    ...days.map((d) => ({
      key: d.key,
      label: times.day(d.matches[0]!.scheduledAt, now),
      matches: d.matches,
    })),
    { key: "done", label: "Results", matches: done },
  ].filter((s) => s.matches.length);
  const labelled = segments.length > 1;
  const rows = (list: Match[]) => {
    const rounds = new Set(list.map((m) => m.roundId)).size > 1;
    return list.map((m) => (
      <Row
        key={`${m.id}${notes.get(m.id) ?? ""}`}
        board={board}
        match={m}
        note={notes.get(m.id)}
        part={rounds ? roundShort(atlas, m) : undefined}
        on={m.id === focus}
        onPick={onPick}
      />
    ));
  };
  return (
    <section
      className="lv-card"
      data-live={card.live.length ? "" : undefined}
      data-mine={
        [...card.live, ...card.next, ...card.done].some((m) => atlas.isFollowed(m)) ? "" : undefined
      }
    >
      <Link to="/tournament/$tournamentId" params={{ tournamentId: t.id }} className="lv-head">
        <Face t={t} />
        <span className="lv-name">
          <b>{t.name}</b>
          <small>{[progress.said, progress.count].filter(Boolean).join(" · ")}</small>
        </span>
        <span className="lv-aside" data-live={card.live.length ? "" : undefined}>
          {card.live.length ? (
            <>
              <Ping />
              {card.live.length} live
            </>
          ) : null}
          <ChevronRight size={16} aria-hidden />
        </span>
      </Link>
      {segments.map((s) => (
        <div className="lv-seg" key={s.key}>
          {labelled ? (
            <h3 className="lv-seg-h" data-k={s.key === "live" ? "live" : undefined}>
              {s.label}
            </h3>
          ) : null}
          <div className="lv-list">{rows(s.matches)}</div>
        </div>
      ))}
      {total > shown || all ? (
        <button type="button" className="lv-all" onClick={() => setAll(!all)} aria-expanded={all}>
          {all ? "Show fewer" : `Show all ${total} ${boards ? "games" : "matches"}`}
          <ChevronDown size={16} aria-hidden data-open={all ? "" : undefined} />
        </button>
      ) : null}
      {onFold ? (
        <button type="button" className="lv-all" onClick={onFold}>
          Fold away
          <ChevronDown size={16} aria-hidden data-open="" />
        </button>
      ) : null}
    </section>
  );
}

/** "Ended today", "Ended yesterday", "Ended on Sat 5 Dec". */
function endedOn(day: string): string {
  return /^(Today|Yesterday)$/.test(day) ? `Ended ${day.toLowerCase()}` : `Ended on ${day}`;
}

/** An event further down, in one line: tapped, it opens into its card in place. */
function EventLine({
  board,
  card,
  focus,
  onPick,
  notes,
}: {
  board: Board;
  card: Card;
  focus?: string;
  onPick: OnPick;
  notes: Map<string, string>;
}) {
  const [open, setOpen] = useState(false);
  const { times, now } = board;
  const { t } = card;
  const soon = card.next[0];
  const said = card.live.length
    ? `${card.live.length} live`
    : soon
      ? `${times.day(soon.scheduledAt, now)} ${times.clock(soon.scheduledAt)}`
      : card.done[0]
        ? endedOn(times.day(card.done[0].scheduledAt, now))
        : "";
  return open ? (
    <EventCard
      board={board}
      card={card}
      focus={focus}
      onPick={onPick}
      notes={notes}
      onFold={() => setOpen(false)}
    />
  ) : (
    <button type="button" className="lv-line" aria-expanded={false} onClick={() => setOpen(true)}>
      <Face t={t} size={28} />
      <b>{t.name}</b>
      <span data-live={card.live.length ? "" : undefined}>
        {card.live.length ? <Ping /> : null}
        {said}
      </span>
      <ChevronDown size={16} aria-hidden />
    </button>
  );
}

/**
 * The events on Live, each once, with its matches from a day and a half back to a day and a half
 * ahead (an event with nothing in that time shows its next match day within the week). The
 * viewer's own come first; then what is worth the most now: an event live, at the top of its
 * game and late in it before one that only begins on Thursday. The viewer's own results stay for
 * a week, and on a quiet stretch with nothing in that time the latest results stand in.
 */
function cardsOf(board: Pick<Board, "atlas" | "now" | "times">, mine: Upcoming[]): Card[] {
  const { atlas, now, times } = board;
  const ahead = now + 36 * HOUR;
  const week = now + 7 * DAY;
  const since = now - 36 * HOUR;
  const iffy = new Set(mine.filter((u) => u.conditional).map((u) => u.match.id));
  const known = (m: Match) =>
    m.sides.every((s) => s.competitorId) || atlas.isFollowed(m) || iffy.has(m.id);
  const by = new Map<string, Card>();
  const cardOf = (m: Match) => {
    let c = by.get(m.tournamentId);
    if (!c) {
      const t = atlas.tournament(m.tournamentId);
      if (!t) return undefined;
      by.set(m.tournamentId, (c = { t, live: [], next: [], done: [], weight: -Infinity }));
    }
    return c;
  };
  const later: Match[] = [];
  for (const m of atlas.world.matches) {
    const at = Date.parse(m.scheduledAt);
    if (m.status === "live") cardOf(m)?.live.push(m);
    else if (m.status === "scheduled" && known(m)) {
      // A match a little late to begin is still next, not gone.
      if (at >= now - 3 * HOUR && at <= ahead) cardOf(m)?.next.push(m);
      else if (at > ahead && at <= week) later.push(m);
    } else if (
      m.status === "finished" &&
      at <= now &&
      (at >= since || (at >= now - 7 * DAY && atlas.isFollowed(m)))
    )
      cardOf(m)?.done.push(m);
  }
  // Nothing in the day and a half at all: the latest results, so the page is not bare.
  if (!by.size)
    for (const m of atlas.recent(new Date(now).toISOString()).slice(0, 24)) cardOf(m)?.done.push(m);
  // An event with nothing to come within the day and a half: its next match day of the week.
  const firstDay = new Map<string, string>();
  for (const m of later.sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))) {
    const had = by.get(m.tournamentId);
    if (had?.next.length && !firstDay.has(m.tournamentId)) continue;
    const day = times.dayKey(m.scheduledAt);
    const first = firstDay.get(m.tournamentId) ?? day;
    if (first !== day) continue;
    firstDay.set(m.tournamentId, day);
    cardOf(m)?.next.push(m);
  }
  const games = gamesOf(atlas);
  const cards = [...by.values()];
  for (const c of cards) {
    c.live.sort((a, b) => boardOf(atlas, a) - boardOf(atlas, b) || byTime(a, b));
    c.next.sort(byTime);
    c.done.sort((a, b) => byTime(b, a));
    const hoursAgo = (m: Match) => (now - Date.parse(m.scheduledAt)) / HOUR;
    const w = Math.max(
      ...c.live.map((m) => matchProminence(atlas, m) + 200),
      ...c.next.map((m) => soonWeight(atlas, m, now)),
      ...c.done.map((m) => matchProminence(atlas, m) - 150 - 4 * hoursAgo(m)),
    );
    // The viewer's own leads while it is on or just over; a result of days ago stays, lower.
    const recent = c.done.filter((m) => Date.parse(m.scheduledAt) >= since);
    const own = [...c.live, ...c.next, ...recent].some((m) => atlas.isFollowed(m));
    const theirs = !games.size || games.has(c.t.discipline);
    c.weight = w + (own ? 100_000 : 0) - (theirs ? 0 : 50_000);
  }
  return cards.sort((a, b) => b.weight - a.weight);
}

function byTime(a: Match, b: Match): number {
  return a.scheduledAt.localeCompare(b.scheduledAt);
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
  // While nothing is followed, a card under the hero offers to make Live the viewer's own. It
  // stays put while they follow from it (so a tap does not pull it away) and goes once closed.
  const [offering, setOffering] = useState(() => !following && !welcomed());

  // On top: the match the viewer put there, or the one that matters most now.
  const mine = useMemo(() => upcomingForYou(atlas), [atlas]);
  const auto = useLead(atlas, leadMatch(atlas, mine, now));
  const picked = focus ? atlas.match(focus) : undefined;
  const lead = picked ?? auto;
  const setFocus = (m: Match | undefined) =>
    void navigate({ to: "/", search: m ? { m: m.id } : {}, replace: true, resetScroll: false });
  const onPick: OnPick = (m) => {
    // The match on top pressed again goes back to the page's own choice; the page's own choice
    // pressed stays as it is.
    if (picked && m.id === picked.id) return setFocus(undefined);
    if (!picked && m.id === lead?.id) return;
    setFocus(m);
    const top = stage.current?.getBoundingClientRect().top ?? 0;
    if (top < 0) {
      const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      stage.current?.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "start" });
    }
  };

  // Notes for the matches the viewer's side only reaches by winning another.
  const notes = new Map<string, string>();
  for (const u of mine) {
    const note = conditionOf(atlas, u);
    if (note) notes.set(u.match.id, note);
  }

  const { times } = board;
  const cards = useMemo(() => cardsOf({ atlas, now, times }, mine), [atlas, now, times, mine]);
  // In full: the viewer's own, and the first of the rest, at most two of one festival; an event
  // that is over only where it stands at the top of its game. Every other event is one line
  // that opens in place.
  const room4 = wide ? 8 : 5;
  const seen = new Map<string, number>();
  const full: Card[] = [];
  const lines: Card[] = [];
  for (const c of cards) {
    const k = familyOf(c.t);
    const n = seen.get(k) ?? 0;
    const own = c.weight >= 50_000;
    const over = !c.live.length && !c.next.length && !isTopEvent(atlas, c.t);
    if (own || (full.length < room4 && n < 2 && !over)) {
      full.push(c);
      seen.set(k, n + 1);
    } else lines.push(c);
  }
  const columns = inColumns(full, (c) => 2 + Math.min(cardSize(c), 7), wide ? 2 : 1);
  // Events running with nothing known near (a league between match days, a round not yet
  // paired): a line each, to their page, the viewer's games and the biggest first.
  const resting = useMemo(() => {
    const today = times.dayKey(now);
    const carded = new Set(cards.map((c) => c.t.id));
    const games = gamesOf(atlas);
    const theirs = (t: Tournament) => (!games.size || games.has(t.discipline) ? 0 : 1);
    return atlas.world.tournaments
      .filter((t) => !carded.has(t.id) && t.start <= today && today <= t.end)
      .sort((a, b) => theirs(a) - theirs(b) || prominence(atlas, b) - prominence(atlas, a));
  }, [atlas, now, times, cards]);

  // Every live game at once, on a page of its own (Multi-view), where there is more than one.
  const liveAll = atlas.live().length;
  const { why, mine: own } = picked
    ? { why: "Your pick", mine: reason(atlas, picked).mine }
    : lead
      ? reason(atlas, lead)
      : { why: undefined, mine: false };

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
      <div className="lv-stage" ref={stage}>
        {lead ? (
          <div className="lv-stage-in" key={lead.id}>
            <Front
              view={board.view(lead)}
              board={board}
              size={room ? "stage" : "row"}
              why={why}
              mine={own}
            />
          </div>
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
        {picked || liveAll > 1 ? (
          <div className="lv-tools">
            {liveAll > 1 ? (
              <Link to="/watch" className="lv-multi">
                <LayoutGrid size={14} aria-hidden />
                Multi-view
              </Link>
            ) : null}
            {picked ? (
              <button type="button" className="lv-unpick" onClick={() => setFocus(undefined)}>
                <RotateCcw size={14} aria-hidden />
                Back to the top match
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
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

      {full.length ? (
        <div className="lv-board">
          {columns.map((col, i) => (
            <div className="lv-col" key={i}>
              {col.map((c) => (
                <EventCard
                  key={c.t.id}
                  board={board}
                  card={c}
                  focus={lead?.id}
                  onPick={onPick}
                  notes={notes}
                />
              ))}
            </div>
          ))}
        </div>
      ) : (
        <p className="bx-quiet lv-none">
          {following ? "Nothing more is on for what you follow." : "Nothing else is on."}
        </p>
      )}
      {lines.length || resting.length ? (
        <section className="lv-more" aria-labelledby="lv-more">
          <h2 className="bx-h2" id="lv-more">
            More events
            <Link to="/schedule">
              Schedule
              <ChevronRight size={15} aria-hidden />
            </Link>
          </h2>
          <div className="lv-lines">
            {lines.map((c) => (
              <EventLine
                key={c.t.id}
                board={board}
                card={c}
                focus={lead?.id}
                onPick={onPick}
                notes={notes}
              />
            ))}
            {resting.slice(0, 6).map((t) => {
              const { said, count } = progressOf(board, t);
              return (
                <Link
                  key={t.id}
                  to="/tournament/$tournamentId"
                  params={{ tournamentId: t.id }}
                  className="lv-line"
                >
                  <Face t={t} size={28} />
                  <b>{t.name}</b>
                  <span>{said ? `${said} · ${count}` : count}</span>
                  <ChevronRight size={16} aria-hidden />
                </Link>
              );
            })}
          </div>
        </section>
      ) : null}
    </>
  );
}
