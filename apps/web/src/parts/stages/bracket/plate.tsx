import { Link } from "@tanstack/react-router";
import { ArrowDownRight, ArrowRight } from "lucide-react";
import type { ReactNode } from "react";
import type { Match } from "@bearing/domain";
import { Disc } from "~/parts/marks/disc";
import { Later, revealed } from "~/parts/score/score";
import { Ping } from "~/ui/ping";
import { Tick } from "~/ui/tick";
import type { Board } from "~/view/board";
import { scoreLine } from "~/view/live";
import type { MatchView } from "~/view/match";
import type { SideView } from "~/view/side";
import { capital } from "~/view/words";
import { FateMark } from "../fate-mark";
import type { Feed, Placed } from "./feeds";
import { type Bracket, outcomeOf } from "./read";
import { lettersIn, nameThatFits, type Size } from "./size";

interface PlateProps {
  bracket: Bracket;
  size: Size;
  placed: Placed;
  board: Board;
  /** Whose way through is drawn out. */
  traced: string | undefined;
  onPoint: (id: string) => void;
}

/** A code without the bracket it is of, whose name stands over it. */
const shortCode = (code: string) => code.replace(/^(Mid|Lower) /, "");

/** One match: a row for each side, and what is to be said of it at the end. */
export function Plate({ bracket: b, size, placed, board, traced, onPoint }: PlateProps) {
  const { match, x, y } = placed;
  const view = board.view(match);
  const outcome = outcomeOf(b, placed);
  const order = [0, 1].map((row) => b.rowOf(match, row)).filter((i) => view.sides[i]);
  return (
    <Link
      to="/match/$matchId"
      params={{ matchId: match.id }}
      className="bx-br-tie"
      style={{ left: x, top: y, width: size.tileW }}
      data-on={traced && match.sides.some((s) => s.competitorId === traced) ? "" : undefined}
      data-live={view.live ? "" : undefined}
      aria-label={`${view.sides.map((s) => s.name).join(" vs ")}, ${view.status}`}
    >
      {order.map((i) =>
        view.sides[i]!.id ? (
          <SideRow
            key={i}
            {...{ bracket: b, size, match, outcome, traced, onPoint }}
            side={view.sides[i]!}
            at={i}
          />
        ) : (
          <OpenRow key={i} {...{ bracket: b, size, placed }} side={view.sides[i]!} at={i} />
        ),
      )}
      <span className="bx-br-open">
        {match.status === "scheduled" ? (
          <When bracket={b} placed={placed} board={board} />
        ) : view.veiled ? (
          <Later size="s" />
        ) : (
          <Score view={view} order={order} won={outcome.won} />
        )}
        <GameOn view={view} roomy={size.roomy} />
      </span>
    </Link>
  );
}

/** A side whose name is known, with what became of it here. */
function SideRow({
  bracket: { double, pool, final, champ },
  size,
  match,
  side,
  at,
  outcome: { won, ends, onward },
  traced,
  onPoint,
}: Omit<PlateProps, "placed" | "board"> & {
  match: Match;
  side: SideView;
  at: number;
  outcome: ReturnType<typeof outcomeOf>;
}) {
  const id = side.id!;
  const lost = won !== undefined && won !== at;
  // Where one defeat is not the end, a sign tells the losses that end it from those that lead to
  // the lower bracket, and the wins that lead out of the bracket.
  const sign =
    !double || won === undefined ? undefined : lost ? ends && "out" : onward && "through";
  // A day and a time take more of a plate than a score does. One such plate decides for the
  // whole tree, so that a team goes by one name in all of it.
  const timed = pool.matches.some((m) => m.status === "scheduled");
  return (
    <span
      className="bx-br-side"
      data-lost={lost ? "" : undefined}
      data-me={id === traced ? "" : undefined}
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse") onPoint(id);
      }}
    >
      <Disc side={side} size={20} />
      <b>{nameThatFits(size, side, timed || !!sign)}</b>
      {/* A cup for the event's winner; whoever won a stage before the last goes through. */}
      {id === champ && match.id === final?.id ? (
        <FateMark fate={{ state: pool.fates[id]?.state === "through" ? "through" : "won" }} />
      ) : null}
      {sign ? <FateMark fate={{ state: sign }} /> : null}
    </span>
  );
}

/**
 * A side still open. Where a line leads to it, it says whose winner it waits for in the line's
 * own short name ("Winner SF1"): the line shows the rest, and the words always fit. Any other
 * way in is said with a mark. Once it is known who came, the name says it.
 */
function OpenRow({
  bracket: b,
  size,
  placed: { match, part, x },
  side,
  at,
}: Pick<PlateProps, "bracket" | "size" | "placed"> & { side: SideView; at: number }) {
  const feed = b.feeds.get(match.id)?.find((f) => f.row === at);
  const line = feed?.drawn ? feed.from : undefined;
  // Both who play for third place lost a semifinal: that needs no sign.
  const mark = !feed || feed.drawn || match.id === b.tree.third ? undefined : feed;
  let words: ReactNode;
  if (mark) words = <From feed={mark} double={b.double} letters={lettersIn(size)} />;
  else if (b.dropped && part === 1 && x === 0 && !line) {
    const said = `A loser of ${b.dropped}`;
    words = (
      <i className="bx-br-from" title={said} aria-label={said} data-k="lost">
        <span>Loser of {b.dropped}</span>
      </i>
    );
  } else {
    // The match the line comes from by the number the drawing gives it: the source may count its
    // semifinals the other way round. "Winner of Semifinal 2" as the lists of matches say it,
    // where a plate has the room; else always the same short form, "Winner SF2".
    const full = line
      ? size.tileW >= 250
        ? `Winner of ${line.title}`
        : `Winner ${shortCode(line.code)}`
      : side.name;
    const fits = full.length <= lettersIn(size) - (line ? 1 : 3);
    // Where the words have no room the line into it says of which match.
    words = <b title={side.name}>{fits ? full : (/^(Winner|Loser)\b/.exec(full)?.[0] ?? "TBD")}</b>;
  }
  return (
    <span className="bx-br-side" data-open="">
      <span className="bx-br-hole" aria-hidden />
      {words}
    </span>
  );
}

/** The match an open side waits for, in as many words as the plate has room for. */
function From({ feed, double, letters }: { feed: Feed; double: boolean; letters: number }) {
  const { code, title } = feed.from;
  const word = feed.kind === "lost" ? "Loser" : "Winner";
  const full = /^(Mid|Lower) /.test(code) || !double ? code : `Upper ${code}`;
  const said = double ? full.charAt(0).toLowerCase() + full.slice(1) : code;
  const words = [`${word} of ${said}`, `${word} ${said}`, `${word} ${code}`].find(
    (w) => w.length <= letters + 1,
  );
  const Arrow = feed.kind === "lost" ? ArrowDownRight : ArrowRight;
  return (
    <i
      className="bx-br-from"
      title={`${word} of ${title}`}
      aria-label={`${word} of ${title}`}
      data-k={feed.kind}
    >
      {words ? null : <Arrow size={13} strokeWidth={2.6} aria-hidden />}
      <span>{words ?? code}</span>
    </i>
  );
}

function When({
  bracket: b,
  placed: { match, code },
  board: { times },
}: Pick<PlateProps, "bracket" | "placed" | "board">) {
  const at = match.scheduledAt;
  const month = times.month(at);
  return (
    <span className="bx-br-when">
      <b>
        {/* "Thu 14", and once the bracket has run into another month which one: "4 Feb". */}
        {month === b.month
          ? `${times.weekday(at)} ${times.dayOfMonth(at)}`
          : `${times.dayOfMonth(at)} ${month.slice(0, 3)}`}
      </b>
      {times.clock(at)}
      {/* What it is called where another plate says it waits for its winner or its loser. */}
      {code && b.awaited.has(match.id) ? <i>{shortCode(code)}</i> : null}
    </span>
  );
}

/** The score on a plate is the series', as in the event's card and every list: maps or games won. */
function Score({
  view,
  order,
  won,
}: {
  view: MatchView;
  order: number[];
  won: number | undefined;
}) {
  const score = view.sides.length === 2 ? scoreLine(view.match).split("–") : [];
  return order.map((i) => (
    <span
      key={i}
      className="bx-num bx-br-num"
      data-lost={won !== undefined && won !== i ? "" : undefined}
      {...revealed(view.match.id)}
    >
      <Tick>{score[i] ?? ""}</Tick>
    </span>
  ));
}

/** What the game being played stands at, small beside the series, with its name. */
function GameOn({
  view: { match, game, live, veiled, discipline },
  roomy,
}: {
  view: MatchView;
  roomy: boolean;
}) {
  if (!live) return null;
  const at = game ? match.games.indexOf(game) : -1;
  const scores = !veiled && roomy && match.bestOf > 1 && at >= 0 ? game?.scores : undefined;
  if (scores?.length !== 2) return <Ping />;
  return (
    <small className="bx-br-game">
      <b>
        {capital(discipline.unit.one)} {at + 1}
      </b>{" "}
      {scores.join("–")}
    </small>
  );
}
