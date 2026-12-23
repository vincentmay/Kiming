import { Link } from "@tanstack/react-router";
import { ChevronDown, ChevronRight, LayoutGrid, Rows3, Trophy } from "lucide-react";
import { type CSSProperties, type ReactNode, useMemo, useState } from "react";
import { type Atlas, type Match, winnerOf } from "@bearing/domain";
import { Disc } from "~/parts/marks/disc";
import { EventFace } from "~/parts/marks/event";
import { pairingsOf } from "~/parts/rows/round-line";
import { Later, revealed } from "~/parts/score/score";
import { useKept } from "~/ui/kept";
import { Ping } from "~/ui/ping";
import { Tick } from "~/ui/tick";
import { useWide } from "~/ui/wide";
import type { Board } from "~/view/board";
import { undated } from "~/view/events";
import {
  boardOf,
  forYou,
  gamesOf,
  type Listed,
  type LiveOne,
  liveTiles,
  scoreLine,
} from "~/view/live";
import { until } from "~/view/time";
import { counted } from "~/view/words";
import { nowIn, partOf } from "./sections";
import { HOUR } from "@bearing/domain/days";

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
export function EventLine({ atlas, match }: { atlas: Atlas; match: Match }) {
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
export function Row({ board, item, note }: { board: Board; item: Listed; note?: string }) {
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
export function LiveRow({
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
