import { type Match, type Pool, type Round, type TreeRead, treeWinner } from "@bearing/domain";
import { Link } from "@tanstack/react-router";
import { useRef, useState } from "react";
import type { Board } from "./board";
import { useWidth } from "./swiss";
import { Disc, Dots, Later, Ping, Tick, revealed } from "./ui";

interface Placed {
  match: Match;
  column: number;
  x: number;
  y: number;
}

/** A plate: a little room above, a row for each side, and a foot for how the series went. */
const PAD = 6;
const ROW = 30;
const FOOT = 18;
const TILE = PAD + 2 * ROW + FOOT;
const TILE_MIN = 132;
/** Nor wider than a full name and a score sit well in. */
const TILE_MAX = 264;
const GAP = 12;
const HEAD = 30;

/**
 * Single elimination, drawn as a tree. Each round is a column; a match sits level with the
 * middle of the two that feed it, and a line runs from each of those into the row its winner
 * takes. Point at a team and its way through the bracket is drawn out, the rest stepping back.
 */
export function Bracket({
  tree,
  rounds: listed,
  board,
  wide,
  columns,
  third,
  pointed: given,
  onPoint,
}: {
  /** Whose links and winners the rounds are read with. */
  tree: TreeRead;
  rounds: Round[];
  board: Board;
  wide: boolean;
  /** Lay the rounds out as if there were this many, so that two brackets share their columns. */
  columns?: number;
  /** The match for third place: it stands under the final, fed by the losers of the round before. */
  third?: string;
  /** The team pointed at, when two brackets trace the same team together. */
  pointed?: string;
  onPoint?: (id: string | undefined) => void;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const width = useWidth(frame);
  const [own, setOwn] = useState<string>();
  const pointed = onPoint ? given : own;
  const setPointed = onPoint ?? setOwn;
  const rounds = listed
    .map((round) => ({
      round,
      matches: round.matchIds.flatMap((id) => board.atlas.match(id) ?? []),
    }))
    .filter((r) => r.matches.length);
  if (!rounds.length) return <p className="bx-e-empty">The bracket has not been drawn yet.</p>;

  const gutter = wide ? 32 : 16;
  const count = Math.max(rounds.length, columns ?? 0);
  const next = (m: Match) => tree.links[m.id]?.winner;
  // A plate is never narrower than a short name, a score and a mark need. Where the rounds do
  // not fit side by side at that width, the bracket is wider than its frame and is moved
  // sideways; squeezed plates that say "F..." tell nobody anything.
  const tileW = Math.min(TILE_MAX, Math.max(TILE_MIN, (width - gutter * (count - 1)) / count));
  const canvas = count * tileW + gutter * (count - 1);
  // A full name needs room; a narrow column takes the short one.
  const roomy = tileW >= 150;
  const placed = new Map<string, Placed>();
  rounds.forEach((round, column) => {
    const at = column;
    const before = rounds[at - 1]?.matches ?? [];
    // A round is read in the order of the matches that feed it, so that no two lines cross.
    const fedBy = (m: Match) => {
      const from = before.findIndex((b) => next(b) === m.id);
      return from < 0 ? undefined : (placed.get(before[from]!.id)?.y ?? from);
    };
    if (round.matches.every((m) => fedBy(m) !== undefined))
      round.matches = [...round.matches].sort((x, y) => fedBy(x)! - fedBy(y)!);
    const { matches } = round;
    matches.forEach((match, i) => {
      const fed = before.flatMap((m) => {
        const p = placed.get(m.id);
        return p && next(m) === match.id ? [p] : [];
      });
      // Without links from the source, a match is fed by the two above it in order; or, in a
      // round as long as the one before (a lower bracket taking in those who dropped), by one.
      const guess =
        before.length === matches.length ? [before[i]] : [before[i * 2], before[i * 2 + 1]];
      const feeders = fed.length ? fed : guess.flatMap((m) => (m ? (placed.get(m.id) ?? []) : []));
      const wanted = feeders.length
        ? feeders.reduce((sum, p) => sum + p.y, 0) / feeders.length
        : HEAD + i * (TILE + GAP);
      // Never on top of the match above it in the same round.
      const above = matches[i - 1] ? placed.get(matches[i - 1]!.id) : undefined;
      const y = above ? Math.max(wanted, above.y + TILE + GAP) : wanted;
      placed.set(match.id, { match, column, x: column * (tileW + gutter), y });
    });
  });
  // The match for third place, under the final with room for its name between the two.
  const thirdMatch = third ? board.atlas.match(third) : undefined;
  const final = rounds.at(-1)?.matches.at(-1);
  const under = final ? placed.get(final.id) : undefined;
  if (thirdMatch && under)
    placed.set(thirdMatch.id, {
      match: thirdMatch,
      column: under.column,
      x: under.x,
      y: under.y + TILE + HEAD + 14,
    });
  const all = [...placed.values()];
  const height = Math.max(...all.map((p) => p.y + TILE), HEAD + TILE);

  const has = (m: Match, id: string) => m.sides.some((s) => s.competitorId === id);
  const lines = all.flatMap((p) => {
    const to = next(p.match);
    const ahead = to ? placed.get(to) : undefined;
    if (!ahead) return [];
    const w = p.match.status === "finished" ? treeWinner(tree, p.match) : undefined;
    const through = typeof w === "number" ? p.match.sides[w]?.competitorId : undefined;
    // The line ends at the row its winner takes: the upper feeder above, the lower one below.
    const row = p.y + TILE / 2 <= ahead.y + TILE / 2 ? 0 : 1;
    const x1 = p.x + tileW;
    const y1 = p.y + PAD + ROW;
    const x2 = ahead.x;
    const y2 = ahead.y + PAD + ROW / 2 + row * ROW;
    const mid = x1 + gutter / 2;
    const r = Math.min(8, Math.abs(y2 - y1) / 2, gutter / 2);
    const dir = y2 > y1 ? 1 : -1;
    const d =
      Math.abs(y2 - y1) < 1
        ? `M${x1},${y1}H${x2}`
        : `M${x1},${y1}H${mid - r}Q${mid},${y1} ${mid},${y1 + dir * r}V${y2 - dir * r}Q${mid},${y2} ${mid + r},${y2}H${x2}`;
    return [
      {
        key: p.match.id,
        d,
        // A result kept to watch later leaves the line as it stood before the match.
        done: p.match.status === "finished" && !p.match.veiled,
        on: !!pointed && through === pointed && has(ahead.match, pointed),
      },
    ];
  });

  // Who lost goes down to the match for third place: a dashed line from each semifinal, in a
  // lane of its own beside the one the winners take.
  const drops = all.flatMap((p) => {
    const to =
      thirdMatch && tree.links[p.match.id]?.loser === thirdMatch.id ? thirdMatch : undefined;
    const ahead = to ? placed.get(to.id) : undefined;
    if (!ahead || p.match.id === to?.id) return [];
    const w = p.match.status === "finished" ? treeWinner(tree, p.match) : undefined;
    const lost = typeof w === "number" ? p.match.sides[1 - w]?.competitorId : undefined;
    const row = p.y <= (under?.y ?? 0) ? 0 : 1;
    const x1 = p.x + tileW;
    const y1 = p.y + PAD + ROW + ROW / 2;
    const y2 = ahead.y + PAD + ROW / 2 + row * ROW;
    const lane = x1 + gutter / 4 + row * 3;
    const r = Math.min(6, gutter / 4);
    return [
      {
        key: `${p.match.id}-drop`,
        d: `M${x1},${y1}H${lane - r}Q${lane},${y1} ${lane},${y1 + r}V${y2 - r}Q${lane},${y2} ${lane + r},${y2}H${ahead.x}`,
        done: p.match.status === "finished" && !p.match.veiled,
        on: !!pointed && lost === pointed,
      },
    ];
  });

  return (
    <div ref={frame} className="bx-bk-frame" data-wider={canvas > width + 1 ? "" : undefined}>
      <div
        className="bx-bk"
        style={{ height: width ? height : 240, width: width ? canvas : undefined }}
        data-tracing={pointed ? "" : undefined}
        onPointerLeave={() => setPointed(undefined)}
      >
        {width ? (
          <>
            <svg width={canvas} height={height} aria-hidden>
              {lines.map((line) => (
                <path
                  key={line.key}
                  d={line.d}
                  data-done={line.done ? "" : undefined}
                  data-on={line.on ? "" : undefined}
                />
              ))}
              {drops.map((line) => (
                <path
                  key={line.key}
                  d={line.d}
                  data-k="drop"
                  data-done={line.done ? "" : undefined}
                  data-on={line.on ? "" : undefined}
                />
              ))}
            </svg>
            {rounds.map(({ round }, at) => (
              <h3
                key={round.id}
                className="bx-bk-round"
                style={{ left: at * (tileW + gutter), width: tileW }}
              >
                {roomy ? round.name : round.short}
              </h3>
            ))}
            {thirdMatch && under ? (
              <h3
                className="bx-bk-round"
                style={{ left: under.x, top: under.y + TILE + 14, width: tileW }}
              >
                {roomy ? "Third place" : "3rd"}
              </h3>
            ) : null}
            {all.map(({ match, x, y }) => {
              const view = board.view(match);
              const w = match.status === "finished" ? treeWinner(tree, match) : undefined;
              const score = view.headline.length === 2 ? view.headline : [];
              return (
                <Link
                  key={match.id}
                  to="/match/$matchId"
                  params={{ matchId: match.id }}
                  className="bx-bk-tie"
                  style={{ left: x, top: y, width: tileW }}
                  data-on={pointed && has(match, pointed) ? "" : undefined}
                >
                  {view.sides.map((side, i) => (
                    <span
                      key={i}
                      className="bx-bk-side"
                      data-lost={typeof w === "number" && w !== i ? "" : undefined}
                      data-open={side.id ? undefined : ""}
                      data-me={side.id && side.id === pointed ? "" : undefined}
                      onPointerEnter={(e) => {
                        if (e.pointerType === "mouse" && side.id) setPointed(side.id);
                      }}
                    >
                      <Disc side={side} size={20} />
                      <b>
                        {side.id
                          ? roomy
                            ? side.name
                            : side.short || side.name
                          : roomy
                            ? side.name
                            : "To come"}
                      </b>
                      {match.status === "scheduled" || view.veiled ? null : (
                        <span className="bx-num" {...revealed(match.id)}>
                          <Tick>{score[i] ?? ""}</Tick>
                        </span>
                      )}
                    </span>
                  ))}
                  <span className="bx-bk-foot">
                    {match.status === "scheduled" ? (
                      `${board.times.weekday(match.scheduledAt)} ${board.times.clock(match.scheduledAt)}`
                    ) : view.veiled ? (
                      <>
                        {view.live ? <Ping /> : null}
                        <Later size="s" />
                      </>
                    ) : (
                      <>
                        {view.live ? <Ping /> : null}
                        {/* A match of many games says how many; a dot each would not fit. */}
                        {view.series.length > 9 ? (
                          `${match.games.length} games`
                        ) : (
                          <Dots dots={view.series} sides={view.sides} size={7} gap={3} fix />
                        )}
                      </>
                    )}
                  </span>
                </Link>
              );
            })}
          </>
        ) : null}
      </div>
    </div>
  );
}

/**
 * A bracket whole: the main tree, beneath it the lower bracket where one defeat is not the end,
 * and the match for third place under the final. The parts share their columns, and pointing at
 * a team traces it through all of them.
 */
export function TreeDrawing({
  pool,
  tree,
  board,
  wide,
  focus,
}: {
  pool: Pool;
  tree: TreeRead;
  board: Board;
  wide: boolean;
  /** The competitor being followed through the event, traced while nothing is pointed at. */
  focus?: string;
}) {
  const [hovered, setPointed] = useState<string>();
  const pointed = hovered ?? focus;
  const columns = Math.max(tree.upper.length, tree.lower.length);
  const shared = { tree, board, wide, columns, pointed, onPoint: setPointed };
  const double = tree.lower.length > 0;
  // A group of four played as a bracket has an elimination match, not a bracket, below.
  const group = pool.kind === "Group";
  if (!tree.upper.length && !tree.lower.length)
    return <p className="bx-e-empty">The bracket has not been drawn yet.</p>;
  return (
    <div className="bx-bk-double">
      <section>
        {double && !group ? <h3 className="bx-bk-part">Upper bracket</h3> : null}
        <Bracket rounds={tree.upper} third={tree.third} {...shared} />
      </section>
      {double ? (
        <section>
          {group ? null : <h3 className="bx-bk-part">Lower bracket</h3>}
          <Bracket rounds={tree.lower} {...shared} />
        </section>
      ) : null}
    </div>
  );
}
