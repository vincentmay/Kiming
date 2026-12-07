import { type Match, type Pool, type Round, type TreeRead, treeWinner } from "@bearing/domain";
import { Link } from "@tanstack/react-router";
import { ArrowDownRight, ArrowRight } from "lucide-react";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { Board } from "./board";
import { useWidth } from "./swiss";
import { Disc, Later, Ping, Tick, revealed } from "./ui";
import "./pages-bracket.css";

/**
 * A plate: a row for each side, with the same little room above the first as below the second.
 * A row is tall enough to be pressed: with that room and half the gap to the next plate, each
 * side's press reaches 44 points.
 */
const PAD = 6;
const ROW = 34;
const TILE = 2 * PAD + 2 * ROW;
const TILE_MIN = 132;
/** Nor wider than a full name and a score sit well in. */
const TILE_MAX = 264;
/** How wide a plate wants to be when the rounds are moved sideways and two are shown at once. */
const TILE_WANT = 176;
const GAP = 10;
const HEAD = 30;
/** How much of the next round shows at the edge, so that it is plain there is more that way. */
const PEEK = 36;

/** Where a match is drawn, and how it is called where another match points to it. */
interface Placed {
  match: Match;
  part: number;
  column: number;
  x: number;
  y: number;
  /** Short, for a mark: "SF1", "LBR2·1". */
  code: string;
  /** In words, for a reader: "Semifinals 1". */
  title: string;
}

/** How a side got into a match: from which match, as its winner or its loser. */
interface Feed {
  from: Placed;
  kind: "won" | "lost";
  /** The side's row in the match it went to; -1 while that is not known. */
  row: number;
  /** Who came this way, once the match it came from is decided. */
  team?: string;
  /** Drawn as a line from the match before; else said with a mark at the side. */
  drawn: boolean;
}

interface Part {
  rounds: { round: Round; matches: Match[] }[];
  placed: Placed[];
  height: number;
  /** The match for third place, which stands under the final with no lines to it. */
  third?: Placed;
}

const decided = (m: Match) => m.status === "finished" && !m.veiled;

/**
 * Lays one part of a bracket out. Each round is a column; a match sits level with the middle of
 * the two that feed it. Only a winner's way into the next column is a line; every other way in
 * (a loser dropping to the lower bracket or to the match for third place, a winner crossing from
 * the lower bracket, a team that skipped a round) is a mark at the side it fills.
 */
function layOut(
  listed: Round[],
  part: number,
  tree: TreeRead,
  board: Board,
  tileW: number,
  gutter: number,
  third?: string,
): Part {
  const next = (m: Match) => tree.links[m.id]?.winner;
  const rounds = listed
    .map((round) => ({
      round,
      matches: round.matchIds.flatMap((id) => board.atlas.match(id) ?? []),
    }))
    .filter((r) => r.matches.length)
    .flatMap(apart(next));
  const placed = new Map<string, Placed>();
  rounds.forEach((round, column) => {
    const before = rounds[column - 1]?.matches ?? [];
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
      placed.set(match.id, {
        match,
        part,
        column,
        x: column * (tileW + gutter),
        y,
        code: "",
        title: "",
      });
    });
  });
  const all = [...placed.values()];
  let height = Math.max(...all.map((p) => p.y + TILE), HEAD + TILE);
  // The match for third place goes under the final, with room for its name and air above it:
  // level with the bottom of the bracket where there is room, never pressed against the final.
  const thirdMatch = third ? board.atlas.match(third) : undefined;
  const final = rounds.at(-1)?.matches.at(-1);
  const under = final ? placed.get(final.id) : undefined;
  let thirdAt: Placed | undefined;
  if (thirdMatch && under && !placed.has(thirdMatch.id)) {
    const y = Math.max(under.y + TILE + HEAD + 26, height - TILE);
    thirdAt = { match: thirdMatch, part, column: under.column, x: under.x, y, code: "", title: "" };
    height = Math.max(height, y + TILE);
  }
  return { rounds, placed: all, height, third: thirdAt };
}

/**
 * A source may file two rounds as one (a lower bracket's first two under "Round"), though the
 * winner of one match of it plays in another. Such a round comes apart into the rounds it is:
 * each match one column after the last match of the same round that leads into it.
 */
function apart(next: (m: Match) => string | undefined) {
  return (r: { round: Round; matches: Match[] }): { round: Round; matches: Match[] }[] => {
    const ids = new Set(r.matches.map((m) => m.id));
    const depth = new Map<string, number>();
    const depthOf = (m: Match, seen = new Set<string>()): number => {
      const known = depth.get(m.id);
      if (known !== undefined) return known;
      if (seen.has(m.id)) return 0;
      seen.add(m.id);
      const before = r.matches.filter((b) => b.id !== m.id && next(b) === m.id);
      const d = before.length ? Math.max(...before.map((b) => depthOf(b, seen))) + 1 : 0;
      depth.set(m.id, d);
      return d;
    };
    const deepest = Math.max(...r.matches.map((m) => depthOf(m)));
    if (!ids.size || deepest < 1) return [r];
    const bare = r.round.name.replace(/\s*\d+\s*$/, "");
    return Array.from({ length: deepest + 1 }, (_, d) => ({
      round: { ...r.round, id: `${r.round.id}:${d}`, name: `${bare} ${d + 1}` },
      matches: r.matches.filter((m) => depth.get(m.id) === d),
    }));
  };
}

/**
 * Names every match for the marks that point to it: the round's short name, and its number
 * where the round has more than one. Rounds that share a short name ("LBR" for each lower
 * round) take the number in their name, or their place among those that share it.
 */
function nameAll(parts: Part[]): Map<string, string> {
  const named = new Map<string, string>();
  const rounds = parts.flatMap((p) => p.rounds.map((r) => ({ ...r, part: p })));
  const base = (r: Round) => r.short || r.name.slice(0, 3).toUpperCase();
  const count = new Map<string, number>();
  for (const r of rounds) count.set(base(r.round), (count.get(base(r.round)) ?? 0) + 1);
  const seen = new Map<string, number>();
  for (const r of rounds) {
    let code = base(r.round);
    if ((count.get(code) ?? 0) > 1) {
      const nth = (seen.get(code) ?? 0) + 1;
      seen.set(code, nth);
      code += /(\d+)\s*$/.exec(r.round.name)?.[1] ?? String(nth);
    }
    named.set(r.round.id, code);
    const many = r.matches.length > 1;
    r.matches.forEach((m, i) => {
      const p = r.part.placed.find((q) => q.match.id === m.id);
      if (!p) return;
      const n = many ? String(i + 1) : "";
      p.code = n ? `${code}${/\d$/.test(code) ? "·" : ""}${n}` : code;
      p.title = n ? `${r.round.name} ${n}` : r.round.name;
    });
  }
  for (const p of parts)
    if (p.third) {
      p.third.code = "3rd";
      p.third.title = "Third place";
    }
  return named;
}

/**
 * Every way into every match, and the row each fills. A side whose team is known takes the way
 * that team came; a side still to be filled takes, in order, what is left. A line keeps the row
 * on its own side of the plate: from above to the upper row, from below to the lower.
 */
function feedsOf(all: Placed[], tree: TreeRead, thirdId: string | undefined) {
  const at = new Map(all.map((p) => [p.match.id, p]));
  const into = new Map<string, Feed[]>();
  const flipped = new Set<string>();
  for (const from of all) {
    const link = tree.links[from.match.id];
    if (!link) continue;
    for (const kind of ["won", "lost"] as const) {
      const to = at.get((kind === "won" ? link.winner : link.loser) ?? "");
      if (!to || to === from) continue;
      const w = decided(from.match) ? treeWinner(tree, from.match) : undefined;
      const team =
        typeof w === "number"
          ? from.match.sides[kind === "won" ? w : 1 - w]?.competitorId
          : undefined;
      const drawn =
        kind === "won" &&
        to.part === from.part &&
        to.column === from.column + 1 &&
        to.match.id !== thirdId;
      const list = into.get(to.match.id) ?? [];
      list.push({ from, kind, row: -1, team: team ?? undefined, drawn });
      into.set(to.match.id, list);
    }
  }
  for (const [id, feeds] of into) {
    const to = at.get(id)!;
    const sides = to.match.sides;
    const taken = new Set<number>();
    const claim = (f: Feed, row: number) => {
      if (row < 0 || row > 1 || taken.has(row)) return;
      f.row = row;
      taken.add(row);
    };
    for (const f of feeds) {
      const byTeam = f.team ? sides.findIndex((s) => s.competitorId === f.team) : -1;
      const played = sides.findIndex(
        (s) =>
          !!s.competitorId && f.from.match.sides.some((o) => o.competitorId === s.competitorId),
      );
      claim(f, byTeam >= 0 ? byTeam : played);
    }
    // A row can be filled from a match only while it is open, or holds one who played there: a
    // team already set (seeded past the round) did not come that way.
    const fits = (f: Feed, row: number) => {
      const c = sides[row]?.competitorId;
      return !taken.has(row) && (!c || f.from.match.sides.some((o) => o.competitorId === c));
    };
    const above = (f: Feed) => (f.from.y + TILE / 2 <= to.y + TILE / 2 ? 0 : 1);
    for (const f of feeds)
      if (f.row < 0 && f.drawn) {
        const want = above(f);
        claim(f, fits(f, want) ? want : fits(f, 1 - want) ? 1 - want : -1);
      }
    for (const f of feeds) if (f.row < 0) claim(f, fits(f, 0) ? 0 : fits(f, 1) ? 1 : -1);
    // Where the source is unclear about who came which way, the rows still left are shared out.
    for (const f of feeds) if (f.row < 0) claim(f, taken.has(0) ? 1 : 0);
    // Lines never cross: of two lines in, the one from above is drawn in the upper row. Where
    // the source lists the two the other way round, the plate shows them turned over. A single
    // line crosses nothing, so it goes to its own row and the plate keeps the source's order.
    const lines = feeds.filter((f) => f.drawn && f.row >= 0);
    const line = lines[0];
    if (lines.length > 1 && line && line.row !== above(line)) flipped.add(id);
  }
  return { into, flipped };
}

/**
 * Elimination, drawn as a tree: the main bracket, beneath it the lower bracket where one defeat
 * is not the end, and the match for third place under the final. The parts share their columns
 * and move sideways together. A line is a winner's way into the next round; whoever arrives any
 * other way (from a defeat, from the other bracket) carries a mark naming the match they came
 * from. A plate opens its match, whole; point at a team and its way through is drawn out, as it
 * is for the one picked on the page to be followed through the whole event.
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
  const box = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const width = useWidth(box);
  const [hovered, setHovered] = useState<string>();
  const pointed = hovered ?? focus;

  const gutter = wide ? 32 : 16;
  // How many columns: a first laying out, at no width, counts the rounds as they are drawn.
  const count = Math.max(
    layOut(tree.upper, 0, tree, board, 0, 0).rounds.length,
    layOut(tree.lower, 1, tree, board, 0, 0).rounds.length,
    1,
  );
  // Every round side by side where they fit at a plate's least width. Where they do not, the
  // bracket moves sideways a round at a time, with as many whole rounds as fit at a good width
  // and the edge of the next one showing; squeezed plates that say "F..." tell nobody anything.
  const fits = count * TILE_MIN + gutter * (count - 1) <= width;
  const shown = Math.max(2, Math.floor((width - PEEK + gutter) / (TILE_WANT + gutter)));
  const tileW = Math.min(
    TILE_MAX,
    fits
      ? (width - gutter * (count - 1)) / count
      : Math.max(TILE_MIN, (width - PEEK - gutter * (shown - 1)) / shown),
  );
  const canvas = count * tileW + gutter * (count - 1);
  const wider = !!width && canvas > width + 1;
  // A full name needs room; a narrow column takes the short one. A side that came from another
  // match names that match beside its own name only where both fit; else the arrow says it.
  const roomy = tileW >= 160;
  const named = tileW >= 232;

  const double = tree.lower.length > 0;
  const parts = [layOut(tree.upper, 0, tree, board, tileW, gutter, tree.third)];
  if (double) parts.push(layOut(tree.lower, 1, tree, board, tileW, gutter));
  const codes = nameAll(parts);
  const all = parts.flatMap((p) => (p.third ? [...p.placed, p.third] : p.placed));
  const { into: feeds, flipped } = feedsOf(all, tree, tree.third);
  /** The row a side is drawn in: its own, or the other where the plate is turned over. */
  const rowOf = (m: Match, side: number) => (flipped.has(m.id) ? 1 - side : side);

  // The champion: whoever won the last match of the main bracket, which leads nowhere further.
  const final = parts[0]?.rounds.at(-1)?.matches.at(-1);
  const finalW =
    final && decided(final) && !tree.links[final.id]?.winner ? treeWinner(tree, final) : undefined;
  const champ = typeof finalW === "number" ? final?.sides[finalW]?.competitorId : undefined;

  // The round being played: on a narrow screen the bracket starts there.
  const current = Math.max(
    0,
    Math.min(
      ...parts.map((p) => {
        const at = p.rounds.findIndex((r) => r.matches.some((m) => m.status !== "finished"));
        return at < 0 ? Infinity : at;
      }),
    ),
  );
  const start = Number.isFinite(current) ? current : 0;
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || !wider || start < 1) return;
    el.scrollLeft = start * (tileW + gutter);
  }, [wider, start, tileW, gutter]);

  // The edges fade only where there is more to see that way.
  const [edges, setEdges] = useState("end");
  const look = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    const left = el.scrollLeft > 2;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
    setEdges(left && right ? "both" : left ? "start" : right ? "end" : "");
  }, []);
  useLayoutEffect(look, [look, width, canvas]);

  if (!tree.upper.length && !tree.lower.length)
    return <p className="bx-e-empty">The bracket has not been drawn yet.</p>;
  // A group of four played as a bracket has an elimination match, not a bracket, below.
  const group = pool.kind === "Group";

  const has = (m: Match, id: string) => m.sides.some((s) => s.competitorId === id);

  const drawPart = (part: Part, at: number) => {
    const placed = part.third ? [...part.placed, part.third] : part.placed;
    const lines = placed.flatMap((to) =>
      (feeds.get(to.match.id) ?? []).flatMap((f) => {
        if (!f.drawn || f.row < 0) return [];
        const p = f.from;
        const x1 = p.x + tileW;
        const y1 = p.y + PAD + ROW;
        const x2 = to.x;
        const y2 = to.y + PAD + ROW / 2 + rowOf(to.match, f.row) * ROW;
        const mid = x1 + gutter / 2;
        const r = Math.min(8, Math.abs(y2 - y1) / 2, gutter / 2);
        const dir = y2 > y1 ? 1 : -1;
        const d =
          Math.abs(y2 - y1) < 1
            ? `M${x1},${y1}H${x2}`
            : `M${x1},${y1}H${mid - r}Q${mid},${y1} ${mid},${y1 + dir * r}V${y2 - dir * r}Q${mid},${y2} ${mid + r},${y2}H${x2}`;
        return [
          {
            key: `${p.match.id}-${to.match.id}`,
            d,
            // A result kept to watch later leaves the line as it stood before the match.
            done: decided(p.match),
            on: !!pointed && f.team === pointed && has(to.match, pointed),
            champ: !!champ && f.team === champ,
          },
        ];
      }),
    );
    return (
      <section key={at} className="bx-br-part">
        {double && !group ? (
          <h3 className="bx-br-name">{at === 0 ? "Upper bracket" : "Lower bracket"}</h3>
        ) : null}
        <div
          className="bx-br-canvas"
          style={{ width: canvas, height: part.height }}
          data-tracing={pointed ? "" : undefined}
        >
          <svg width={canvas} height={part.height} aria-hidden>
            {/* The champion's way last, so that it lies over the others where they meet. */}
            {[...lines]
              .sort((a, b) => Number(a.champ || a.on) - Number(b.champ || b.on))
              .map((line) => (
                <path
                  key={line.key}
                  d={line.d}
                  data-done={line.done ? "" : undefined}
                  data-on={line.on ? "" : undefined}
                  data-champ={line.champ ? "" : undefined}
                />
              ))}
          </svg>
          {part.rounds.map(({ round }, column) => (
            <h4
              key={round.id}
              className="bx-br-round"
              style={{ left: column * (tileW + gutter), width: tileW }}
            >
              {roomy ? round.name : (codes.get(round.id) ?? round.short)}
            </h4>
          ))}
          {part.third ? (
            <h4
              className="bx-br-round"
              data-k="third"
              style={{ left: part.third.x, top: part.third.y - HEAD, width: tileW }}
            >
              Third place
            </h4>
          ) : null}
          {placed.map((p) => plate(p))}
        </div>
      </section>
    );
  };

  const plate = ({ match, x, y }: Placed) => {
    const view = board.view(match);
    const w = decided(match) ? treeWinner(tree, match) : undefined;
    const score = view.headline.length === 2 ? view.headline : [];
    const order = (m: Match) => (flipped.has(m.id) ? [1, 0] : [0, 1]).filter((i) => view.sides[i]);
    const marks = (feeds.get(match.id) ?? []).filter((f) => !f.drawn && f.row >= 0);
    const markAt = (i: number) => marks.find((f) => f.row === i);
    // A side still to be filled by a line says whose winner it waits for in the line's own
    // short name ("Winner SF1"): the line shows the rest, and the words always fit.
    const lineAt = (i: number) =>
      (feeds.get(match.id) ?? []).find((f) => f.drawn && f.row === i)?.from.code;
    return (
      <Link
        key={match.id}
        to="/match/$matchId"
        params={{ matchId: match.id }}
        className="bx-br-tie"
        style={{ left: x, top: y, width: tileW }}
        data-on={pointed && has(match, pointed) ? "" : undefined}
        data-live={view.live ? "" : undefined}
        aria-label={`${view.sides.map((s) => s.name).join(" v ")}, ${view.status}`}
      >
        {order(match).map((i) => {
          const side = view.sides[i]!;
          const mark = markAt(i);
          const from = mark ? (
            <i
              className="bx-br-from"
              title={`${mark.kind === "lost" ? "Lost" : "Won"}: ${mark.from.title}`}
              aria-label={`${mark.kind === "lost" ? "Lost" : "Won"} ${mark.from.title}`}
              data-k={mark.kind}
            >
              {mark.kind === "lost" ? (
                <ArrowDownRight size={13} strokeWidth={2.6} aria-hidden />
              ) : (
                <ArrowRight size={13} strokeWidth={2.6} aria-hidden />
              )}
              {side.id && (!named || side.name.length > 14) ? null : <span>{mark.from.code}</span>}
            </i>
          ) : null;
          if (!side.id)
            return (
              <span key={i} className="bx-br-side" data-open="">
                <span className="bx-br-hole" aria-hidden />
                {from ?? (
                  <b>
                    {lineAt(i)
                      ? roomy
                        ? `Winner ${lineAt(i)}`
                        : lineAt(i)
                      : roomy
                        ? side.name
                        : "TBD"}
                  </b>
                )}
              </span>
            );
          const id = side.id;
          return (
            <span
              key={i}
              className="bx-br-side"
              data-lost={typeof w === "number" && w !== i ? "" : undefined}
              data-me={id === pointed ? "" : undefined}
              onPointerEnter={(e) => {
                if (e.pointerType === "mouse") setHovered(id);
              }}
            >
              <Disc side={side} size={20} />
              <b>{roomy ? side.name : side.short || side.name}</b>
              {from}
            </span>
          );
        })}
        <span className="bx-br-open">
          {match.status === "scheduled" ? (
            <span className="bx-br-when">
              <b>{board.times.weekday(match.scheduledAt)}</b>
              {board.times.clock(match.scheduledAt)}
            </span>
          ) : view.veiled ? (
            <Later size="s" />
          ) : (
            order(match).map((i) => (
              <span
                key={i}
                className="bx-num bx-br-num"
                data-lost={typeof w === "number" && w !== i ? "" : undefined}
                {...revealed(match.id)}
              >
                <Tick>{score[i] ?? ""}</Tick>
              </span>
            ))
          )}
          {view.live ? <Ping /> : null}
        </span>
      </Link>
    );
  };

  return (
    <div ref={box} className="bx-br" onPointerLeave={() => setHovered(undefined)}>
      <div
        ref={scroller}
        className="bx-br-frame"
        data-wider={wider ? "" : undefined}
        data-edges={wider ? edges : undefined}
        onScroll={wider ? look : undefined}
      >
        {width ? (
          <div className="bx-br-all" style={{ width: canvas }}>
            {/* Where the bracket comes to rest when it is moved sideways: at a round's edge. */}
            {wider
              ? Array.from({ length: count }, (_, i) => (
                  <span
                    key={i}
                    className="bx-br-snap"
                    style={{ left: i * (tileW + gutter), width: tileW }}
                  />
                ))
              : null}
            {parts.map(drawPart)}
          </div>
        ) : (
          <div style={{ height: 240 }} />
        )}
      </div>
    </div>
  );
}
