import type { Mark, Match } from "@bearing/domain";
import { Eye, EyeOff, Trophy } from "lucide-react";
import { type CSSProperties, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useMarks, useWatchLater } from "../lib/world";
import type { Board } from "./board";
import { usePlaced } from "./calendar";
import { Go } from "./links";
import { sideOf } from "./model";
import { MatchRow } from "./rows";
import { Disc, EventMark, useDismiss } from "./ui";

/**
 * Watch later, where the viewer sets it: on a match, on its row, and on a team's, a player's or
 * an event's page; and the list of what is kept, under Following. What is kept back is taken
 * out of the world every screen reads (`lib/later.ts`); these only set and clear the marks.
 */

/** How many results of a team, player or event are kept back now. */
function keptOf(board: Board, kind: Mark["kind"], id: string): number {
  return board.atlas.world.matches.filter(
    (m) =>
      m.veiled &&
      m.status !== "scheduled" &&
      (kind === "tournament" ? m.tournamentId === id : m.sides.some((s) => s.competitorId === id)),
  ).length;
}

/** Keep a match to watch later, or show it again: in words on the match's own page. */
export function LaterButton({
  match,
  board,
  short,
}: {
  match: Match;
  board: Board;
  short?: boolean;
}) {
  const [on, toggle] = useWatchLater("match", match.id, board.atlas);
  const says = on ? "Watched: show the result" : "Watch later: hide the result";
  return (
    <button
      type="button"
      className="bx-btn"
      data-k={short ? "icon" : "quiet"}
      data-later=""
      aria-pressed={on}
      aria-label={says}
      title={short ? says : undefined}
      onClick={toggle}
    >
      {on ? <Eye size={17} aria-hidden /> : <EyeOff size={17} aria-hidden />}
      {short ? null : on ? "Watched" : "Watch later"}
    </button>
  );
}

/**
 * The same on a match's row, as a small icon beside the star, for a pointer only (`later.css`):
 * offered where the result is still to come, and pressed where one is kept back.
 */
export function LaterToggle({ match, board }: { match: Match; board: Board }) {
  const [on, toggle] = useWatchLater("match", match.id, board.atlas);
  if (!on && match.status === "finished") return null;
  return (
    <button
      type="button"
      className="bx-rw-later"
      aria-pressed={on}
      aria-label={on ? "Watched: show the result" : "Watch later: hide the result"}
      title={on ? "Watched" : "Watch later"}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        toggle();
      }}
    >
      <EyeOff size={17} aria-hidden />
    </button>
  );
}

/**
 * Watch later for a whole team, player or event: a button beside Follow and the calendar, with
 * a pane that keeps every result from now on, or shows them all again.
 */
export function LaterFor({
  kind,
  id,
  name,
  board,
}: {
  kind: Exclude<Mark["kind"], "match">;
  id: string;
  name: string;
  board: Board;
}) {
  const [on, toggle] = useWatchLater(kind, id, board.atlas);
  const marks = useMarks();
  const [open, setOpen] = useState(false);
  const [root, setRoot] = useState<HTMLElement | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  useDismiss(open, () => setOpen(false), [button, menu]);
  usePlaced(open, button, menu);
  const since = marks.find((m) => m.kind === kind && m.id === id)?.since;
  const hidden = keptOf(board, kind, id);
  return (
    <>
      <button
        ref={button}
        type="button"
        className="bx-btn"
        data-k="quiet"
        data-later=""
        aria-pressed={on}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Watch later: ${name}`}
        onClick={(event) => {
          // The pane goes into the app's own frame, so that it is drawn in the app's colours.
          setRoot(event.currentTarget.closest<HTMLElement>(".bx") ?? document.body);
          setOpen(!open);
        }}
      >
        <EyeOff size={17} aria-hidden />
        {/* An eye alone was not understood: the button says what it does. */}
        Watch later
      </button>
      {open && root
        ? createPortal(
            <div ref={menu} className="bx-menu" role="menu" style={{ position: "fixed" }}>
              <div className="bx-menu-who">
                <span className="bx-menu-face" data-out="">
                  <EyeOff size={18} aria-hidden />
                </span>
                <span style={{ minWidth: 0 }}>
                  <b>{name}</b>
                  <span className="bx-sub">
                    {on && since
                      ? `Results hidden since ${board.times.day(since, board.now).toLowerCase()}, ${board.times.clock(since)}${hidden ? ` · ${hidden} hidden` : ""}`
                      : "Results hidden until you have watched"}
                  </span>
                </span>
              </div>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  toggle();
                  setOpen(false);
                }}
              >
                {on ? <Eye size={16} aria-hidden /> : <EyeOff size={16} aria-hidden />}
                {on ? "Watched up to now" : "Watch later from now on"}
              </button>
            </div>,
            root,
          )
        : null}
    </>
  );
}

/** A team, player or event kept to watch later, on the list: what it is, since when, and the way to clear it. */
type Whole = Mark & { kind: Exclude<Mark["kind"], "match"> };

function MarkLine({ mark, board }: { mark: Whole; board: Board }) {
  const { atlas, times, now } = board;
  const [, toggle] = useWatchLater(mark.kind, mark.id, atlas);
  const t = mark.kind === "tournament" ? atlas.tournament(mark.id) : undefined;
  const c = mark.kind === "tournament" ? undefined : atlas.competitor(mark.id);
  const name = t?.name ?? (c ? (c.kind === "team" ? c.name : c.handle) : mark.id);
  const hidden = keptOf(board, mark.kind, mark.id);
  const when = `Since ${times.day(mark.since, now).toLowerCase()}, ${times.clock(mark.since)}`;
  return (
    <div className="bx-prow">
      <Go to={{ kind: mark.kind, id: mark.id }}>
        {t?.image ? (
          <EventMark image={t.image} size={30} />
        ) : t ? (
          <span className="bx-disc bx-disc-plain" style={{ "--s": "30px" } as CSSProperties}>
            <Trophy size={14} aria-hidden />
          </span>
        ) : (
          <Disc side={sideOf(atlas, mark.id)} size={30} />
        )}
        <span>
          <b>{name}</b>
          <small>{[when, hidden ? `${hidden} hidden` : ""].filter(Boolean).join(" · ")}</small>
        </span>
      </Go>
      <span className="bx-fc-end">
        <button type="button" className="bx-btn bx-later-done" data-k="quiet" onClick={toggle}>
          <Eye size={16} aria-hidden />
          Watched
        </button>
      </span>
    </div>
  );
}

/** Everything kept to watch later, under Following: each match as its row, then whole teams and events. */
export function WatchLaterList({ board }: { board: Board }) {
  const marks = useMarks();
  const { atlas } = board;
  const kept = marks.filter((m) => !m.watched);
  if (!kept.length) return null;
  const matches = kept
    .filter((m) => m.kind === "match")
    .flatMap((m) => {
      const match = atlas.match(m.id);
      return match ? [match] : [];
    })
    .sort((a, b) => b.scheduledAt.localeCompare(a.scheduledAt));
  const wholes = kept.filter(
    (m): m is Whole =>
      m.kind !== "match" &&
      !!(m.kind === "tournament" ? atlas.tournament(m.id) : atlas.competitor(m.id)),
  );
  if (!matches.length && !wholes.length) return null;
  return (
    <section className="bx-later-list">
      <h2 className="bx-h2">
        Watch later
        <small>{matches.length + wholes.length}</small>
      </h2>
      {wholes.length ? (
        <div className="bx-panel">
          {wholes.map((m) => (
            <MarkLine key={`${m.kind}:${m.id}`} mark={m} board={board} />
          ))}
        </div>
      ) : null}
      {matches.length ? (
        <div className="bx-rows">
          {matches.map((m) => (
            <MatchRow key={m.id} match={m} board={board} day />
          ))}
        </div>
      ) : null}
    </section>
  );
}
