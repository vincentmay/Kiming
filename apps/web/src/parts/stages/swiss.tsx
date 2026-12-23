import { type Bucket, type Match, type Pool, winnerOf } from "@bearing/domain";
import { Link } from "@tanstack/react-router";
import { ArrowUp, Check, X } from "lucide-react";
import { scoreLine } from "~/view/live";
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Board } from "~/view/board";
import { sideOf } from "~/view/side";
import { Disc } from "~/parts/marks/disc";
import { Later, revealed } from "~/parts/score/score";
import { Ping } from "~/ui/ping";
import { Tick } from "~/ui/tick";

/** The width an element has been given, kept up to date. Zero until it has been measured. */
export function useWidth(ref: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const watch = new ResizeObserver(() => setWidth(el.clientWidth));
    watch.observe(el);
    return () => watch.disconnect();
  }, [ref]);
  return width;
}

/** The narrowest a round's column gets before the grid is moved sideways instead. */
const COLUMN = 150;
const GAP = 10;

/**
 * What a match at a record decides, said of the match and not of the record: its winner goes
 * through, its loser goes out. Nobody at 2–0 is through yet, so the record does not say
 * "Through"; that word belongs to the boxes of those who are.
 */
function Says({ says }: { says: Bucket["says"] }) {
  if (!says) return null;
  const up = says === "through" || says === "both";
  const down = says === "out" || says === "both";
  return (
    <span className="bx-rg-says">
      {up ? (
        <i data-k="go" title="The winner goes through" aria-label="The winner goes through">
          <ArrowUp size={12} strokeWidth={3} aria-hidden />
          Winner through
        </i>
      ) : null}
      {down ? (
        <i data-k="out" title="The loser goes out" aria-label="The loser goes out">
          <X size={12} strokeWidth={3} aria-hidden />
          Loser out
        </i>
      ) : null}
    </span>
  );
}

/** One match of a round: both teams, and the score or the time. */
function Tie({
  match,
  board,
  roomy,
  pointed,
  dimmed,
  onPoint,
}: {
  match: Match;
  board: Board;
  roomy: boolean;
  pointed?: string;
  /** Someone is being pointed at, and it is neither of these two. */
  dimmed: boolean;
  onPoint: (id: string | undefined) => void;
}) {
  const view = board.view(match);
  const w = winnerOf(match);
  // The series' score, as on every plate and list: maps or games won.
  const score = view.sides.length === 2 ? scoreLine(match).split("–") : [];
  const on = !!pointed && view.sides.some((s) => s.id === pointed);
  return (
    <Link
      to="/match/$matchId"
      params={{ matchId: match.id }}
      className="bx-rg-tie"
      data-on={on ? "" : undefined}
      data-dim={dimmed ? "" : undefined}
      data-live={view.live ? "" : undefined}
    >
      {view.sides.map((side, i) => (
        <span
          key={i}
          className="bx-rg-side"
          data-lost={typeof w === "number" && w !== i ? "" : undefined}
          data-me={side.id && side.id === pointed ? "" : undefined}
          onPointerEnter={(e) => {
            if (e.pointerType === "mouse" && side.id) onPoint(side.id);
          }}
        >
          <Disc side={side} size={18} />
          <b>{roomy ? side.name : side.short || side.label}</b>
          {match.status === "scheduled" || view.veiled ? null : (
            <span className="bx-num" {...revealed(match.id)}>
              <Tick>{score[i] ?? ""}</Tick>
            </span>
          )}
        </span>
      ))}
      {match.status === "finished" && !view.veiled ? null : (
        <span className="bx-rg-foot">
          {view.live ? <Ping /> : null}
          {view.veiled && match.status !== "scheduled" ? (
            <Later size="s" />
          ) : view.live ? (
            "Live"
          ) : (
            `${board.times.weekday(match.scheduledAt)} ${board.times.dayOfMonth(match.scheduledAt)}, ${board.times.clock(match.scheduledAt)}`
          )}
        </span>
      )}
    </Link>
  );
}

/**
 * A Swiss stage by record: a column for every round, and in it the matches of each record, the
 * best record on top. Whoever has the wins to go through leaves the grid upwards into the box
 * of those through, in the column after their last match; whoever has the losses to go out
 * leaves it downwards. So the stage reads from left to right as it was played, and where
 * everyone ended is where they stand.
 *
 * A round that has not been drawn yet already holds whoever has got to each record: a team
 * that has just won its second match stands at 2–0 before anyone knows whom it plays there.
 *
 * Point at a team and its way through the rounds is drawn out; press it to keep it picked.
 */
export function RecordsGrid({
  pool,
  board,
  focus,
  onFocus,
}: {
  pool: Pool;
  board: Board;
  /** The competitor being followed through the event. */
  focus?: string;
  onFocus: (id: string | undefined) => void;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const width = useWidth(frame);
  const [hovered, setHovered] = useState<string>();
  const records = pool.records;
  const columns = records?.columns ?? [];
  const fits = width >= columns.length * COLUMN + (columns.length - 1) * GAP;
  // Moved sideways, one round is shown whole with most of the next beside it: full names, and
  // a column cut in half says plainly that there is more that way.
  const each = fits
    ? (width - (columns.length - 1) * GAP) / columns.length
    : Math.max(COLUMN + 18, Math.min(230, (width - 28 - GAP) / 1.7));
  const roomy = each >= 190;
  const byId = new Map(pool.matches.map((m) => [m.id, m]));
  const pointed = hovered ?? focus;

  // The round being played: the first with a match under way or still to come.
  const open = (m?: Match) => !!m && m.status !== "finished";
  const current = columns.findIndex((c) =>
    c.buckets.some((b) => b.open > 0 || b.matchIds.some((id) => open(byId.get(id)))),
  );
  // Whoever is followed through the event is brought into view: the column they stand in now.
  const followedAt = focus
    ? columns.findLastIndex(
        (c) =>
          c.through.includes(focus) ||
          c.out.includes(focus) ||
          c.buckets.some(
            (b) =>
              b.waiting.includes(focus) ||
              b.matchIds.some((id) => byId.get(id)?.sides.some((s) => s.competitorId === focus)),
          ),
      )
    : -1;
  const rest = followedAt >= 0 ? followedAt : Math.max(0, current);
  const settled = useRef(false);
  // Moved sideways on a narrow screen, the grid starts at the round being played.
  useLayoutEffect(() => {
    const box = frame.current;
    if (!box || fits || !width) return;
    const still = !settled.current || matchMedia("(prefers-reduced-motion: reduce)").matches;
    settled.current = true;
    box.scrollTo({ left: rest * (each + GAP), behavior: still ? "auto" : "smooth" });
  }, [fits, rest, each, width]);

  if (!records) return null;
  const chip = (id: string, waits = false) => {
    const side = sideOf(board.atlas, id);
    return (
      <button
        key={id}
        type="button"
        className="bx-rg-chip"
        data-on={pointed === id ? "" : undefined}
        data-dim={pointed && pointed !== id ? "" : undefined}
        data-waits={waits ? "" : undefined}
        aria-pressed={focus === id}
        aria-label={waits ? `${side.name}, waiting to be drawn` : side.name}
        onPointerEnter={(e) => {
          if (e.pointerType === "mouse") setHovered(id);
        }}
        onClick={() => onFocus(focus === id ? undefined : id)}
      >
        <Disc side={side} size={18} />
        <b>{roomy ? side.name : side.short || side.label}</b>
      </button>
    );
  };
  const to = Object.values(pool.fates).find((f) => f.state === "through" && f.to)?.to;

  return (
    <div
      ref={frame}
      className="bx-rg-frame"
      data-wider={fits || !width ? undefined : ""}
      onPointerLeave={() => setHovered(undefined)}
    >
      <div
        className="bx-rg"
        style={{
          width: fits ? "100%" : undefined,
          gridTemplateColumns: `repeat(${columns.length}, ${fits ? "minmax(0, 1fr)" : `${each}px`})`,
        }}
      >
        {columns.map((column, at) => {
          const last = at === columns.length - 1;
          return (
            <section
              key={column.round}
              className="bx-rg-col"
              data-now={at === current ? "" : undefined}
            >
              <h3 className="bx-rg-h">
                <b>{last ? "Decided" : `Round ${column.round}`}</b>
                <span>{column.at ? board.times.date(column.at).replace(",", "") : ""}</span>
              </h3>
              {column.through.length ? (
                <div className="bx-rg-box" data-k="in">
                  <div className="bx-rg-bh">
                    <b>
                      {records.wins}–{column.round - 1 - records.wins}
                    </b>
                    <span className="bx-rg-says">
                      <i data-k="go">
                        <Check size={12} strokeWidth={3} aria-hidden />
                        {to ? `To ${to}` : "Through"}
                      </i>
                    </span>
                  </div>
                  <div className="bx-rg-chips">{column.through.map((id) => chip(id))}</div>
                </div>
              ) : null}
              <div className="bx-rg-mid">
                {column.buckets.map((bucket) => {
                  // Places for whoever is not known yet: the matches still to be drawn, less
                  // the teams that already wait here.
                  const unknown = Math.max(0, bucket.open * 2 - bucket.waiting.length);
                  return (
                    <div key={`${bucket.wins}-${bucket.losses}`} className="bx-rg-bucket">
                      <div className="bx-rg-bh">
                        <b>
                          {bucket.wins}–{bucket.losses}
                        </b>
                        <Says says={bucket.says} />
                      </div>
                      {bucket.matchIds.map((id) => {
                        const match = byId.get(id);
                        return match ? (
                          <Tie
                            key={id}
                            match={match}
                            board={board}
                            roomy={roomy}
                            pointed={pointed}
                            dimmed={
                              !!pointed && !match.sides.some((s) => s.competitorId === pointed)
                            }
                            onPoint={setHovered}
                          />
                        ) : null;
                      })}
                      {bucket.waiting.length ? (
                        <div className="bx-rg-chips">
                          {bucket.waiting.map((id) => chip(id, true))}
                        </div>
                      ) : null}
                      {Array.from({ length: Math.ceil(unknown / 2) }, (_, i) => (
                        <span key={i} className="bx-rg-tie" data-open="" aria-label="To come">
                          <span className="bx-rg-side" />
                          <span className="bx-rg-side" />
                        </span>
                      ))}
                    </div>
                  );
                })}
              </div>
              {column.out.length ? (
                <div className="bx-rg-box" data-k="out">
                  <div className="bx-rg-bh">
                    <b>
                      {column.round - 1 - records.losses}–{records.losses}
                    </b>
                    <span className="bx-rg-says">
                      <i data-k="out">
                        <X size={12} strokeWidth={3} aria-hidden />
                        Out
                      </i>
                    </span>
                  </div>
                  <div className="bx-rg-chips">{column.out.map((id) => chip(id))}</div>
                </div>
              ) : null}
            </section>
          );
        })}
      </div>
    </div>
  );
}
