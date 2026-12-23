import { Link } from "@tanstack/react-router";
import { ChevronDown, ChevronRight, Trophy } from "lucide-react";
import type { ReactNode } from "react";
import { type Atlas, type Match, ordinal, bareName } from "@bearing/domain";
import { Go } from "~/parts/go";
import { Disc } from "~/parts/marks/disc";
import { EventFace } from "~/parts/marks/event";
import { Later, revealed } from "~/parts/score/score";
import { Meta } from "~/ui/facts";
import { useFold } from "~/ui/kept";
import { More } from "~/ui/more";
import { Ping } from "~/ui/ping";
import { useWide } from "~/ui/wide";
import type { Board } from "~/view/board";
import { nameParts } from "~/view/events";
import { didWin, scoreLine } from "~/view/live";
import { daysOf, type EventLine, monthsOf, type Past, points } from "~/view/past-events";
import { PastEvent } from "./past-event";
import { fieldPlace } from "~/view/match";
import { sideOf, standIn } from "~/view/side";

/** One finished match of the team or player: one Kiming has a page for, or one it only read of. */
type Row = { id: string; at: string } & (
  | { match: Match; past?: undefined }
  | { past: Past; match?: undefined }
);

/** One event with the matches played at it. */
interface Group {
  key: string;
  /** The event, where Kiming has its page. */
  line?: EventLine;
  name: string;
  rows: Row[];
}

/** Events shown before "All". */
const EVENTS = 4;

/** And on a phone, where they stand above everything else. */
const EVENTS_PHONE = 3;

/** Matches of one event shown before the rest. */
const ROWS = 4;

/** The matches under their events: what is played now first, then what comes, then the latest. */
function groupsOf(
  lines: EventLine[],
  done: Match[],
  older: Past[],
  board: Board,
  subject: string,
): Group[] {
  const groups = new Map<string, Group>();
  const named = new Map<string, Group>();
  for (const line of lines) {
    const group: Group = { key: line.t.id, line, name: line.t.name, rows: [] };
    groups.set(line.t.id, group);
    named.set(bareName(line.t.name), group);
    named.set(bareName(line.t.short), group);
  }
  for (const match of done) {
    const t = board.atlas.tournamentOf(match);
    let group = groups.get(t.id);
    if (!group) {
      group = { key: t.id, name: t.name, rows: [], line: { t, kind: "done", big: "" } };
      groups.set(t.id, group);
      named.set(bareName(t.name), group);
    }
    group.rows.push({ id: match.id, at: match.scheduledAt, match });
  }
  for (const past of older) {
    const key = bareName(past.event);
    let group = named.get(key);
    if (!group) {
      group = { key: `past ${key}`, name: past.event, rows: [] };
      groups.set(group.key, group);
      named.set(key, group);
    }
    group.rows.push({ id: past.id, at: past.at, past });
  }
  const order = { now: 0, later: 1, won: 2, done: 2 } as const;
  const rank = (g: Group) => (g.line ? order[g.line.kind] : 2);
  const last = (g: Group) => g.rows[0]?.at ?? `${g.line?.t.end ?? ""}T23:59:59Z`;
  for (const g of groups.values()) g.rows.sort((a, b) => b.at.localeCompare(a.at));
  // Lichess carries some stages twice, a group on its own and all groups together: the same
  // games under two names are listed once.
  const seen = new Set<string>();
  const once = [...groups.values()].filter((g) => {
    if (!g.line?.t.series || !g.rows.length) return true;
    const games = g.rows.map((r) => {
      const other = r.match?.sides.find((s) => s.competitorId !== subject)?.competitorId;
      return `${r.at.slice(0, 13)} ${other ?? r.id}`;
    });
    const key = `${g.line.t.series}|${games.join("|")}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return once.sort(
    (a, b) =>
      rank(a) - rank(b) ||
      Number(!!b.line?.live) - Number(!!a.line?.live) ||
      (a.line?.kind === "later" && b.line?.kind === "later"
        ? a.line.t.start.localeCompare(b.line.t.start)
        : last(b).localeCompare(last(a))),
  );
}

/** Won and lost over a group's matches: "3–1"; for chess, the points of how many. */
function tally(rows: Row[], subject: string, chess: boolean): string {
  if (rows.some((r) => r.match?.veiled)) return "";
  const matches = rows.flatMap((r) => (r.match ? [r.match] : []));
  if (chess) return matches.length ? `${points(matches, subject)}/${matches.length}` : "";
  const results = rows.map((r) =>
    r.match
      ? // A field of many has places, no won and lost: each race says its own.
        r.match.sides.length > 2
        ? undefined
        : didWin(r.match, subject)
      : r.past.won,
  );
  const won = results.filter((r) => r === true).length;
  const lost = results.filter((r) => r === false).length;
  return won + lost ? `${won}–${lost}` : "";
}

/**
 * What a team or player has played, event by event: each event with how it went, and under it
 * every match, the latest first. The one place on their page for events and results alike.
 */
export function EventResults({
  board,
  lines,
  done,
  older = [],
  subject,
  hide = false,
  two = false,
  title,
}: {
  board: Board;
  lines: EventLine[];
  done: Match[];
  /** Series from before the weeks Kiming keeps as matches (a team's). */
  older?: Past[];
  /** The team or player whose page it is. */
  subject: string;
  /** The scores are hidden: who and when are said, how it ended is not. */
  hide?: boolean;
  /** Two events side by side, where the page has nothing beside them. */
  two?: boolean;
  title?: string;
}) {
  const [all, setAll] = useFold("eventResults");
  const wide = useWide();
  const groups = groupsOf(lines, done, older, board, subject);
  if (!groups.length) return null;
  // What comes is told by its two nearest, so that how it went is always there too.
  const later = groups.filter((g) => g.line?.kind === "later");
  const first = groups
    .filter((g) => !later.includes(g) || later.indexOf(g) < 2)
    .slice(0, wide ? EVENTS : EVENTS_PHONE);
  const shown = all ? groups : first;
  const card = (g: Group) => (
    <EventCard key={g.key} group={g} board={board} subject={subject} hide={hide} />
  );
  // Two columns of their own, each next card in the shorter: rows of a grid would leave a hole
  // under every card shorter than its neighbour.
  const columns: Group[][] = [[], []];
  const tall = [0, 0];
  for (const g of shown) {
    const to = tall[1]! < tall[0]! ? 1 : 0;
    columns[to]!.push(g);
    tall[to]! += 1.6 + Math.min(g.rows.length, ROWS + 1);
  }
  const apart = two && wide && shown.length > 1;
  return (
    <>
      <h2 className="bx-h2">
        {title ?? (groups.some((g) => g.rows.length) ? "Events and results" : "Events")}
        {groups.length > first.length ? (
          <More open={all} count={groups.length} onClick={() => setAll(!all)} />
        ) : null}
      </h2>
      <div className="bx-rec" data-two={apart ? "" : undefined}>
        {apart
          ? columns.map((list, i) => (
              <div key={i} className="bx-rec">
                {list.map(card)}
              </div>
            ))
          : shown.map(card)}
      </div>
    </>
  );
}

/** The game a team or a player plays: what an event known by its name alone was in. */
const gameOf = (atlas: Atlas, id: string) =>
  atlas.team(id)?.discipline ?? atlas.player(id)?.discipline ?? "chess";

function EventCard({
  group,
  board,
  subject,
  hide,
}: {
  group: Group;
  board: Board;
  subject: string;
  hide: boolean;
}) {
  const [all, setAll] = useFold(group.key);
  const { line, rows } = group;
  const chess = line?.t.discipline === "chess";
  // An event that is one long match (a final of the chess tour) is won or lost by it.
  const single = chess && rows.length === 1 && rows[0]!.match!.bestOf > 2 ? rows[0]!.match! : null;
  const result = single && !single.veiled ? didWin(single, subject) : undefined;
  const big =
    result !== undefined
      ? WORD[`${result}`]
      : line?.big || (hide || line?.kind === "later" ? "" : tally(rows, subject, chess));
  // A bare record says what it counts; its series are under it.
  const bare = !chess && /^\d+–\d+$/.test(big);
  const small = line?.small ?? (bare ? "Series" : undefined);
  const name = line ? nameParts(line.t) : { head: group.name, part: undefined };
  const days = line
    ? daysOf(line.t.start, line.t.end, board.now)
    : // Only the days of these matches are known, not the event's own: its months are said.
      monthsOf(rows.at(-1)!.at.slice(0, 10), rows[0]!.at.slice(0, 10));
  // One row more than the fold takes no more room than the button would.
  const fold = rows.length > ROWS + 1;
  const list = all || !fold ? rows : rows.slice(0, ROWS);
  const head = (
    <>
      <EventFace
        image={line?.t.image}
        game={line?.t.discipline ?? gameOf(board.atlas, subject)}
        size={34}
      />
      <span>
        <b>{name.head}</b>
        <span className="bx-pp-evd">
          {name.part ? <strong>{name.part}</strong> : null}
          {line?.live && line.big ? (
            <span className="bx-rec-on">
              <Ping />
              On now
            </span>
          ) : (
            <span>{days}</span>
          )}
          {line ? <em data-t={line.t.tier}>{line.t.tier}-tier</em> : null}
        </span>
      </span>
      <span className="bx-pp-out bx-pp-evo" data-k={line?.kind ?? "done"}>
        {big ? (
          <b>
            {line?.kind === "won" ? <Trophy size={16} aria-hidden /> : null}
            {big}
          </b>
        ) : null}
        {small ? (
          <small>
            {line?.live && !line.big ? <Ping /> : null}
            {small}
          </small>
        ) : null}
      </span>
      <ChevronRight size={16} className="bx-rec-go" aria-hidden />
    </>
  );
  return (
    <section className="bx-panel bx-rec-e">
      {line ? (
        <Go to={{ kind: "tournament", id: line.t.id }} className="bx-rec-h">
          {head}
        </Go>
      ) : (
        <PastEvent
          name={group.name}
          game={gameOf(board.atlas, subject)}
          match={rows[0]!.id}
          className="bx-rec-h"
        >
          {head}
        </PastEvent>
      )}
      {rows.length ? (
        <div className="bx-rec-rs">
          {list.map((r) => (
            <ResultRow key={r.id} row={r} board={board} subject={subject} hide={hide} />
          ))}
          {fold ? (
            <button type="button" className="bx-rec-more" onClick={() => setAll(!all)}>
              {all ? "Show fewer" : `${rows.length - ROWS} earlier ${chess ? "games" : "matches"}`}
              <ChevronDown size={15} data-open={all ? "" : undefined} aria-hidden />
            </button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

const WORD = { true: "Won", false: "Lost", draw: "Drawn" } as const;

/** One match under its event: the day, the other side, the round, and how it ended. */
function ResultRow({
  row,
  board,
  subject,
  hide,
}: {
  row: Row;
  board: Board;
  subject: string;
  hide: boolean;
}) {
  const { atlas, times } = board;
  const day = times.date(row.at).replace(/^[^\s\d]+,?\s+/, "");
  if (row.past) {
    const p = row.past;
    const known = atlas.team(p.opponentId);
    const side = known
      ? sideOf(atlas, known.id)
      : standIn({
          name: p.opponent,
          short: p.opponent.slice(0, 2).toUpperCase(),
          image: p.image,
          person: false,
        });
    const drawn = p.won === undefined && p.score[0] === p.score[1];
    return (
      <Link to="/match/$matchId" params={{ matchId: p.id }} className="bx-rec-r">
        <span className="bx-rec-d">{day}</span>
        <span className="bx-rec-w">
          <Disc side={side} size={22} />
          <b>{p.opponent}</b>
        </span>
        <Outcome
          hidden={hide ? <Later size="s" /> : undefined}
          big={`${p.score[0]}–${p.score[1]}`}
          word={p.won === undefined ? (drawn ? "Drawn" : "") : WORD[`${p.won}`]}
          lost={p.won === false}
        />
      </Link>
    );
  }
  const { match } = row;
  const view = board.view(match);
  const me = match.sides.findIndex((s) => s.competitorId === subject);
  const two = !view.solo && view.sides.length === 2;
  const other = two ? view.sides[1 - Math.max(0, me)] : undefined;
  const chess = view.discipline.id === "chess";
  const game = two && match.bestOf <= 1 && chess;
  // Whoever wins the armageddon wins the match, whatever the points say.
  const armageddon = chess && !view.veiled && /armageddon/i.test(match.games.at(-1)?.label ?? "");
  const won = two ? didWin(match, subject) : undefined;
  const place = two ? undefined : fieldPlace(view, subject);
  const word = won === undefined ? "" : WORD[`${won}`];
  const score = scoreLine(match).split("–");
  // Who has white is the first game's to say, else the side named first.
  const colour = game
    ? (match.games[0]?.firstSide ?? 0) === Math.max(0, me)
      ? "White"
      : "Black"
    : "";
  return (
    <Link to="/match/$matchId" params={{ matchId: match.id }} className="bx-rec-r">
      <span className="bx-rec-d">{day}</span>
      <span className="bx-rec-w">
        {/* In their own colours, not those of the pieces: the row says who had White. */}
        {other ? (
          <Disc side={chess && other.id ? sideOf(atlas, other.id) : other} size={22} />
        ) : null}
        <b>{other ? other.name : view.where}</b>
      </span>
      {other ? (
        <Meta
          className="bx-rec-m"
          wrap
          facts={[armageddon ? "In armageddon" : chess && !game ? "" : view.where, colour]}
        />
      ) : null}
      <Outcome
        id={match.id}
        hidden={view.veiled ? <Later id={match.id} /> : undefined}
        // A single game of chess is won, drawn or lost: its score says the same again.
        big={
          two
            ? game
              ? word
              : (me === 1 ? [...score].reverse() : score).join("–")
            : place
              ? ordinal(place)
              : ""
        }
        word={two ? (game ? "" : word) : place ? `of ${match.sides.length}` : ""}
        lost={won === false}
      />
    </Link>
  );
}

function Outcome({
  id,
  hidden,
  big,
  word,
  lost,
}: {
  id?: string;
  hidden?: ReactNode;
  big: string;
  word: string;
  lost: boolean;
}) {
  if (hidden) return <span className="bx-rec-o">{hidden}</span>;
  return (
    <span
      className="bx-rec-o"
      data-lost={lost ? "" : undefined}
      {...(id ? revealed(id) : undefined)}
    >
      <b>{big}</b>
      {word ? <small>{word}</small> : null}
    </span>
  );
}
