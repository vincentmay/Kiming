import { type Bucket, type Match, type Pool, type RecordLine, winnerOf } from "@bearing/domain";
import { Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Board } from "./board";
import { Go } from "./links";
import { plainName, sideOf } from "./model";
import { Disc, Ping, Tick } from "./ui";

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

const SAYS: Record<Bucket["says"], string> = {
  "": "",
  through: "Winner goes through",
  out: "Loser goes out",
  both: "Winner through, loser out",
};

/** One match of a round: both teams, and the score or the time. */
function Tie({
  match,
  board,
  roomy,
  pointed,
  onPoint,
}: {
  match: Match;
  board: Board;
  roomy: boolean;
  pointed?: string;
  onPoint: (id: string | undefined) => void;
}) {
  const view = board.view(match);
  const w = winnerOf(match);
  const score = view.headline.length === 2 ? view.headline : [];
  const on = !!pointed && view.sides.some((s) => s.id === pointed);
  return (
    <Link
      to="/match/$matchId"
      params={{ matchId: match.id }}
      className="bx-rg-tie"
      data-on={on ? "" : undefined}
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
          {match.status === "scheduled" ? null : (
            <span className="bx-num">
              <Tick>{score[i] ?? ""}</Tick>
            </span>
          )}
        </span>
      ))}
      {match.status === "finished" ? null : (
        <span className="bx-rg-foot">
          {view.live ? <Ping /> : null}
          {view.live
            ? "Live"
            : `${board.times.weekday(match.scheduledAt)} ${board.times.clock(match.scheduledAt)}`}
        </span>
      )}
    </Link>
  );
}

/** A team that has finished the stage, in the box of those through or of those out. */
function Chip({
  line,
  board,
  roomy,
  on,
  pinned,
  onPoint,
  onPin,
}: {
  line: RecordLine;
  board: Board;
  roomy: boolean;
  on: boolean;
  pinned: boolean;
  onPoint: (id: string | undefined) => void;
  onPin: (id: string) => void;
}) {
  const side = sideOf(board.atlas, line.competitorId);
  return (
    <button
      type="button"
      className="bx-rg-chip"
      data-on={on ? "" : undefined}
      aria-pressed={pinned}
      aria-label={`${side.name}, ${line.wins} won, ${line.losses} lost`}
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse") onPoint(line.competitorId);
      }}
      onClick={() => onPin(line.competitorId)}
    >
      <Disc side={side} size={18} />
      <b>{roomy ? side.name : side.short || side.label}</b>
    </button>
  );
}

/**
 * A Swiss stage by record: a column for every round, and in it the matches of each record, the
 * best record on top. Whoever has the wins to go through leaves the grid upwards into the box
 * of those through, in the column after their last match; whoever has the losses to go out
 * leaves it downwards. So the stage reads from left to right as it was played, and where
 * everyone ended is where they stand.
 *
 * Point at a team and its way through the rounds is drawn out; press it and the way is told.
 */
export function RecordsGrid({ pool, board }: { pool: Pool; board: Board }) {
  const frame = useRef<HTMLDivElement>(null);
  const width = useWidth(frame);
  const [hovered, setHovered] = useState<string>();
  const [pinned, setPinned] = useState<string>();
  const records = pool.records;
  const columns = records?.columns ?? [];
  const fits = width >= columns.length * COLUMN + (columns.length - 1) * GAP;
  const each = fits ? (width - (columns.length - 1) * GAP) / columns.length : COLUMN + 18;
  const roomy = each >= 190;
  const byId = new Map(pool.matches.map((m) => [m.id, m]));
  const lines = new Map(records?.lines.map((l) => [l.competitorId, l]));
  const pointed = hovered ?? pinned;

  // The round being played: the first with a match under way or still to come.
  const open = (m?: Match) => !!m && m.status !== "finished";
  const current = columns.findIndex((c) =>
    c.buckets.some((b) => b.open > 0 || b.matchIds.some((id) => open(byId.get(id)))),
  );
  // Moved sideways on a narrow screen, the grid starts at the round being played.
  useLayoutEffect(() => {
    const box = frame.current;
    if (!box || fits || current < 1 || !width) return;
    box.scrollLeft = current * (each + GAP) - 14;
  }, [fits, current, each, width]);

  if (!records) return null;
  const pin = (id: string) => setPinned(pinned === id ? undefined : id);
  const chips = (ids: string[]) =>
    ids.flatMap((id) => {
      const line = lines.get(id);
      return line ? (
        <Chip
          key={id}
          line={line}
          board={board}
          roomy={roomy}
          on={pointed === id}
          pinned={pinned === id}
          onPoint={setHovered}
          onPin={pin}
        />
      ) : (
        []
      );
    });
  const to = Object.values(pool.fates).find((f) => f.state === "through" && f.to)?.to;
  const told = pinned ? lines.get(pinned) : undefined;
  const fate = told ? pool.fates[told.competitorId] : undefined;

  return (
    <>
      <div
        ref={frame}
        className="bx-rg-frame"
        data-wider={fits || !width ? undefined : ""}
        onPointerLeave={() => setHovered(undefined)}
      >
        <div
          className="bx-rg"
          data-tracing={pointed ? "" : undefined}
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
                      <span>{to ? `Through to ${to}` : "Through"}</span>
                    </div>
                    <div className="bx-rg-chips">{chips(column.through)}</div>
                  </div>
                ) : null}
                <div className="bx-rg-mid">
                  {column.buckets.map((bucket) => (
                    <div key={`${bucket.wins}-${bucket.losses}`} className="bx-rg-bucket">
                      <div className="bx-rg-bh">
                        <b>
                          {bucket.wins}–{bucket.losses}
                        </b>
                        <span>{SAYS[bucket.says]}</span>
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
                            onPoint={setHovered}
                          />
                        ) : null;
                      })}
                      {Array.from({ length: bucket.open }, (_, i) => (
                        <span key={i} className="bx-rg-tie" data-open="" aria-label="To come">
                          <span className="bx-rg-side" />
                          <span className="bx-rg-side" />
                        </span>
                      ))}
                    </div>
                  ))}
                </div>
                {column.out.length ? (
                  <div className="bx-rg-box" data-k="out">
                    <div className="bx-rg-bh">
                      <b>
                        {column.round - 1 - records.losses}–{records.losses}
                      </b>
                      <span>Out</span>
                    </div>
                    <div className="bx-rg-chips">{chips(column.out)}</div>
                  </div>
                ) : null}
              </section>
            );
          })}
        </div>
      </div>
      {told ? (
        <div className="bx-rg-story" aria-live="polite">
          <Go to={{ kind: "team", id: told.competitorId }} className="bx-rg-who">
            <Disc side={sideOf(board.atlas, told.competitorId)} size={30} />
            <b>{plainName(board.atlas, told.competitorId)}</b>
            <span>
              {told.wins}–{told.losses}
              {fate?.state === "through"
                ? ` · through${fate.to ? ` to ${fate.to}` : ""}`
                : fate?.state === "out"
                  ? " · out"
                  : ""}
            </span>
            <ChevronRight size={16} aria-hidden />
          </Go>
          <ol>
            {told.path.map((step, i) => (
              <li key={step.matchId} data-won={step.won ? "" : undefined}>
                <Link to="/match/$matchId" params={{ matchId: step.matchId }}>
                  <small>Round {i + 1}</small>
                  {step.won ? "Beat" : "Lost to"} {plainName(board.atlas, step.other)}
                </Link>
              </li>
            ))}
          </ol>
        </div>
      ) : null}
    </>
  );
}
