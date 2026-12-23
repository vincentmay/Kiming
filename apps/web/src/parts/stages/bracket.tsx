import {
  type Match,
  type Pool,
  type Round,
  type TreeRead,
  dateRange,
  treeWinner,
} from "@bearing/domain";
import { Link } from "@tanstack/react-router";
import { ArrowDownRight, ArrowRight } from "lucide-react";
import { scoreLine } from "~/view/live";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { Board } from "~/view/board";
import type { SideView } from "~/view/side";
import { type Feed, type Placed, decided, feedsOf, plainCode } from "./bracket-feeds";
import { useWidth } from "./swiss";
import { Disc } from "~/parts/marks/disc";
import { Later, revealed } from "~/parts/score/score";
import { Ping } from "~/ui/ping";
import { Tick } from "~/ui/tick";
import { FateMark } from "~/screens/event/way";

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

interface Part {
  rounds: { round: Round; matches: Match[] }[];
  placed: Placed[];
  height: number;
  /** The match for third place, which stands under the final with no lines to it. */
  third?: Placed;
}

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
  // The first round stands in the order its winners meet again, whatever order it was filed in:
  // walked back from the last match, each match after the ones that feed it.
  const every = rounds.flatMap((r) => r.matches);
  if (every.some(next)) {
    const met = new Set<string>();
    const seats: string[] = [];
    const visit = (m: Match) => {
      if (met.has(m.id)) return;
      met.add(m.id);
      for (const from of every) if (next(from) === m.id) visit(from);
      seats.push(m.id);
    };
    for (const r of [...rounds].reverse()) r.matches.forEach(visit);
    const seat = (m: Match) => seats.indexOf(m.id);
    rounds[0]!.matches = [...rounds[0]!.matches].sort((x, y) => seat(x) - seat(y));
  }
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
    // A lower bracket's first round is often filed as "Round" alone.
    if (!ids.size || deepest < 1)
      return [/^round$/i.test(r.round.name) ? { ...r, round: { ...r.round, name: "Round 1" } } : r];
    const bare = r.round.name.replace(/\s*\d+\s*$/, "");
    return Array.from({ length: deepest + 1 }, (_, d) => ({
      round: { ...r.round, id: `${r.round.id}:${d}`, name: `${bare} ${d + 1}` },
      matches: r.matches.filter((m) => depth.get(m.id) === d),
    }));
  };
}

/** The days a round was played on, by the viewer's clock: "12 Nov", "12 – 13 Nov". */
function days(matches: Match[], board: Board): string {
  const all = matches.map((m) => board.times.dayKey(m.scheduledAt)).sort();
  return dateRange(all[0]!, all.at(-1)!);
}

/**
 * Names every match for the marks that point to it: the round's short name, and its number
 * where the round has more than one. Rounds that share a short name ("LBR" for each lower
 * round) take the number in their name, or their place among those that share it.
 */
function nameAll(parts: Part[]): Map<string, string> {
  const named = new Map<string, string>();
  const rounds = parts.flatMap((p) => p.rounds.map((r) => ({ ...r, part: p })));
  const base = (r: Round) => plainCode(r.short) || r.name.slice(0, 3).toUpperCase();
  const count = new Map<string, number>();
  for (const r of rounds) count.set(base(r.round), (count.get(base(r.round)) ?? 0) + 1);
  const seen = new Map<string, number>();
  for (const r of rounds) {
    let code = base(r.round);
    // "R1·2" is the second match of round 1: a bare "R2" would be read as round 2.
    if ((count.get(code) ?? 0) > 1 || /\bR$/.test(code)) {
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
      // One of the "Semifinals" is "Semifinal 2".
      p.title = n ? `${r.round.name.replace(/finals$/i, "final")} ${n}` : r.round.name;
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

  // How many columns: a first laying out, at no width, counts the rounds as they are drawn.
  const count = Math.max(
    layOut(tree.upper, 0, tree, board, 0, 0).rounds.length,
    ...[tree.mid ?? [], tree.lower].map(
      (rounds) => layOut(rounds, 1, tree, board, 0, 0).rounds.length,
    ),
    1,
  );
  // Six rounds side by side stand closer, so that none of them is out of sight.
  const gutter = !wide ? 16 : count > 5 ? 20 : 32;
  // Every round side by side where they fit at a plate's least width. Where they do not, the
  // bracket moves sideways a round at a time, with as many whole rounds as fit at a good width
  // and the edge of the next one showing; squeezed plates that say "F..." tell nobody anything.
  // Plates still to be played say a day and a time, and need more room beside the names.
  const least = pool.matches.some((m) => m.status === "scheduled") ? TILE_WANT : TILE_MIN;
  const fits = count * least + gutter * (count - 1) <= width;
  // On a phone two rounds side by side leave no room for a name: there one round is shown whole,
  // with its teams' full names, and a good part of the next beside it.
  const shown = Math.floor((width - PEEK + gutter) / (TILE_WANT + gutter));
  const tileW = Math.min(
    TILE_MAX,
    fits
      ? (width - gutter * (count - 1)) / count
      : shown < 2
        ? Math.max(160, width * 0.64)
        : Math.max(TILE_MIN, (width - PEEK - gutter * (shown - 1)) / shown),
  );
  const canvas = count * tileW + gutter * (count - 1);
  const wider = !!width && canvas > width + 1;
  // A full name needs room; a narrow column takes the short one.
  const roomy = tileW >= 160;
  /** Letters a name has room for beside its mark, its figure and a sign. */
  const letters = Math.floor((tileW - 84) / 7.3);
  /** A day and a time take more of a plate than a score does. One such plate decides for the
      whole tree, so that a team goes by one name in all of it. */
  const timed = pool.matches.some((m) => m.status === "scheduled");
  const fitting = (side: SideView, taken: boolean) => {
    // Capitals are wider: "BNK FEARX" takes the room of eleven letters.
    const long = side.name.length + (side.name.match(/[A-Z]/g)?.length ?? 0) * 0.25;
    return roomy && long <= letters - (taken ? 3 : 0) ? side.name : side.short || side.label;
  };
  /** The match an open side waits for, in as many words as the plate has room for. */
  const waits = (feed: Feed) => {
    const word = feed.kind === "lost" ? "Loser" : "Winner";
    const { code } = feed.from;
    const full = /^(Mid|Lower) /.test(code) || !double ? code : `Upper ${code}`;
    const said = full.charAt(0).toLowerCase() + full.slice(1);
    return [
      `${word} of ${double ? said : code}`,
      `${word} ${double ? said : code}`,
      `${word} ${code}`,
    ].find((w) => w.length <= letters + 1);
  };
  // A side still open: the line into it says of which match, where the words have no room.
  const open = (words: string, spare = 3) =>
    words.length <= letters - spare ? words : (/^(Winner|Loser)\b/.exec(words)?.[0] ?? "TBD");
  // "Winner of Semifinal 2" as the lists of matches say it, where a plate has the room; else
  // always the same short form, "Winner SF2".
  const spelled = tileW >= 250;

  const double = tree.lower.length > 0;
  const parts = [layOut(tree.upper, 0, tree, board, tileW, gutter, tree.third)];
  if (tree.mid?.length) parts.push(layOut(tree.mid, 1, tree, board, tileW, gutter));
  if (double) parts.push(layOut(tree.lower, parts.length, tree, board, tileW, gutter));
  /** The part a defeat in ends it: the lower bracket, where there is one. */
  const bottom = double ? parts.length - 1 : -1;
  const codes = nameAll(parts);
  const all = parts.flatMap((p) => (p.third ? [...p.placed, p.third] : p.placed));
  const stage = all.map((p) => p.match);
  const closed = stage.every((m) => m.status === "finished");
  const starts = stage.map((m) => m.scheduledAt).sort()[0];
  const firstMonth = starts ? board.times.month(starts) : "";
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
  // Once it is over it is read from its first round on: the final alone would stand in a nearly
  // empty column, and who won is said over it already.
  const over = !Number.isFinite(current);
  const start = over ? 0 : current;
  // Whoever is followed through the event is brought into view: the round of their latest match.
  const followedAt = focus
    ? Math.max(
        -1,
        ...parts.flatMap((p) =>
          p.rounds.flatMap((r, column) =>
            r.matches.some((m) => m.sides.some((s) => s.competitorId === focus)) ? [column] : [],
          ),
        ),
      )
    : -1;
  const rest = followedAt >= 0 ? followedAt : start;
  const settled = useRef(false);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || !wider) return;
    const end = el.scrollWidth - el.clientWidth;
    const left = Math.min(rest * (tileW + gutter), over ? end : Number.MAX_VALUE);
    // At first the bracket simply stands there; a pick made later moves it for the eye to follow.
    const still = !settled.current || matchMedia("(prefers-reduced-motion: reduce)").matches;
    settled.current = true;
    el.scrollTo({ left, behavior: still ? "auto" : "smooth" });
  }, [wider, rest, tileW, gutter, over, canvas]);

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
  // Where both halves end in a "Final", which is which has to be said all the same.
  const upper = new Set(parts[0]?.rounds.map((r) => r.round.name));
  const group =
    pool.kind === "Group" &&
    !parts.slice(1).some((p) => p.rounds.some((r) => upper.has(r.round.name)));

  const has = (m: Match, id: string) => m.sides.some((s) => s.competitorId === id);

  const drawPart = (part: Part, at: number) => {
    const placed = part.third ? [...part.placed, part.third] : part.placed;
    const ways = placed.flatMap((to) =>
      (feeds.get(to.match.id) ?? []).flatMap((f) =>
        !f.drawn || f.row < 0
          ? []
          : [
              {
                f,
                to,
                x1: f.from.x + tileW,
                y1: f.from.y + PAD + ROW,
                x2: to.x,
                y2: to.y + PAD + ROW / 2 + rowOf(to.match, f.row) * ROW,
                lane: 0,
              },
            ],
      ),
    );
    // Two lines that would run down the same stretch between two rounds stand side by side, or
    // nobody could tell which winner went where. Whoever sets out furthest from where it leads
    // turns last, so that the lines do not cross.
    const between = new Map<number, typeof ways>();
    for (const way of ways) between.set(way.x1, [...(between.get(way.x1) ?? []), way]);
    const lanes = new Map<number, number>();
    for (const [x, all] of between) {
      const set: typeof ways = [];
      const down = (w: (typeof ways)[number]) => w.y2 > w.y1;
      const far = (w: (typeof ways)[number]) => (down(w) ? w.y1 : -w.y1);
      for (const way of [...all].sort((a, b) => far(a) - far(b))) {
        const meets = (o: (typeof ways)[number]) =>
          Math.max(Math.min(way.y1, way.y2), Math.min(o.y1, o.y2)) <
          Math.min(Math.max(way.y1, way.y2), Math.max(o.y1, o.y2));
        while (set.some((o) => o.lane === way.lane && meets(o))) way.lane += 1;
        set.push(way);
      }
      lanes.set(x, Math.max(0, ...all.map((w) => w.lane)) + 1);
    }
    const lines = ways.flatMap(({ f, to, x1, y1, x2, y2, lane }) => {
      const p = f.from;
      const n = lanes.get(x1) ?? 1;
      const mid = x1 + (gutter * (n - lane)) / (n + 1);
      const r = Math.min(8, Math.abs(y2 - y1) / 2, gutter / (n + 1));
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
    });
    return (
      <section key={at} className="bx-br-part">
        {double && !group ? (
          <h3 className="bx-br-name">
            {at === 0 ? "Upper bracket" : at < bottom ? "Middle bracket" : "Lower bracket"}
          </h3>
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
          {part.rounds.map(({ round, matches }, column) => (
            <h4
              key={round.id}
              className="bx-br-round"
              style={{ left: column * (tileW + gutter), width: tileW }}
            >
              {roomy ? round.name : (codes.get(round.id) ?? round.short)}
              {/* The days it was played, where the plates below no longer say them. */}
              {roomy && matches.length && matches.every((m) => m.status === "finished") ? (
                <small>{days(matches, board)}</small>
              ) : null}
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

  // A source may not link the losers of the first round to where they go on: that they do is
  // known all the same, and of which round they are.
  const opening = parts[0]?.rounds[0];
  const dropped =
    double && opening && opening.matches.every((m) => !tree.links[m.id]?.loser)
      ? opening.round.name
      : undefined;

  // What a plate is called where another says it waits for its winner or its loser.
  const awaited = new Set(
    [...feeds.values()].flat().flatMap((f) => (decided(f.from.match) ? [] : [f.from.match.id])),
  );

  const plate = ({ match, part, x, y, code }: Placed) => {
    const view = board.view(match);
    const w = decided(match) ? treeWinner(tree, match) : undefined;
    // The score on a plate is the series', as in the event's card and every list: maps or games
    // won. What the game being played stands at is said small beside it, with its name.
    const score = view.sides.length === 2 ? scoreLine(match).split("–") : [];
    const at = view.game ? match.games.indexOf(view.game) : -1;
    const inGame =
      view.live && !view.veiled && roomy && match.bestOf > 1 && at >= 0
        ? view.game?.scores
        : undefined;
    const unit = view.discipline.unit.one;
    // Out of the event with this defeat: no way on for the loser, and no place to play for. A
    // source may link winners alone, so a match of theirs after this one counts as a way on; and
    // whoever loses in the main bracket drops to the lower one, unless the stage is over without.
    const beaten = typeof w === "number" ? match.sides[1 - w]?.competitorId : undefined;
    const ends =
      !tree.links[match.id]?.loser &&
      match.id !== final?.id &&
      match.id !== tree.third &&
      (closed || part === bottom) &&
      !stage.some(
        (m) => m.scheduledAt > match.scheduledAt && m.sides.some((s) => s.competitorId === beaten),
      );
    // Through to the next stage with this win, though it is not the bracket's last match.
    const winner = typeof w === "number" ? match.sides[w]?.competitorId : undefined;
    const onward =
      !!winner &&
      match.id !== final?.id &&
      !tree.links[match.id]?.winner &&
      pool.fates[winner]?.state === "through" &&
      !stage.some(
        (m) => m.scheduledAt > match.scheduledAt && m.sides.some((s) => s.competitorId === winner),
      );
    const order = (m: Match) => (flipped.has(m.id) ? [1, 0] : [0, 1]).filter((i) => view.sides[i]);
    // Both who play for third place lost a semifinal: that needs no sign.
    const marks =
      match.id === tree.third
        ? []
        : (feeds.get(match.id) ?? []).filter((f) => !f.drawn && f.row >= 0);
    const markAt = (i: number) => marks.find((f) => f.row === i);
    // A side still to be filled by a line says whose winner it waits for in the line's own
    // short name ("Winner SF1"): the line shows the rest, and the words always fit.
    const lineFrom = (i: number) =>
      (feeds.get(match.id) ?? []).find((f) => f.drawn && f.row === i)?.from;
    // Of the same bracket, whose name stands over both.
    const lineAt = (i: number) => lineFrom(i)?.code.replace(/^(Mid|Lower) /, "");
    return (
      <Link
        key={match.id}
        to="/match/$matchId"
        params={{ matchId: match.id }}
        className="bx-br-tie"
        style={{ left: x, top: y, width: tileW }}
        data-on={pointed && has(match, pointed) ? "" : undefined}
        data-live={view.live ? "" : undefined}
        aria-label={`${view.sides.map((s) => s.name).join(" vs ")}, ${view.status}`}
      >
        {order(match).map((i) => {
          const side = view.sides[i]!;
          const mark = markAt(i);
          // An open side that no line leads to names the match it waits for. Once it is known who
          // came, the name says it: a sign beside a name tells only what became of it here.
          const from = side.id ? null : mark ? (
            <i
              className="bx-br-from"
              title={`${mark.kind === "lost" ? "Loser" : "Winner"} of ${mark.from.title}`}
              aria-label={`${mark.kind === "lost" ? "Loser" : "Winner"} of ${mark.from.title}`}
              data-k={mark.kind}
            >
              {waits(mark) ? (
                <span>{waits(mark)}</span>
              ) : (
                <>
                  {mark.kind === "lost" ? (
                    <ArrowDownRight size={13} strokeWidth={2.6} aria-hidden />
                  ) : (
                    <ArrowRight size={13} strokeWidth={2.6} aria-hidden />
                  )}
                  <span>{mark.from.code}</span>
                </>
              )}
            </i>
          ) : dropped && part === 1 && x === 0 && !lineAt(i) ? (
            <i
              className="bx-br-from"
              title={`A loser of ${dropped}`}
              aria-label={`A loser of ${dropped}`}
              data-k="lost"
            >
              <span>Loser of {dropped}</span>
            </i>
          ) : null;
          if (!side.id)
            return (
              <span key={i} className="bx-br-side" data-open="">
                <span className="bx-br-hole" aria-hidden />
                {from ?? (
                  <b title={side.name}>
                    {open(
                      // The match the line comes from, by the number the drawing gives it: the
                      // source may count its semifinals the other way round.
                      lineAt(i)
                        ? spelled
                          ? `Winner of ${lineFrom(i)!.title}`
                          : `Winner ${lineAt(i)}`
                        : side.name,
                      lineAt(i) ? 1 : 3,
                    )}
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
              <b>
                {fitting(
                  side,
                  timed || (double && typeof w === "number" && (w === i ? onward : ends)),
                )}
              </b>
              {/* A cup for the event's winner; whoever won a stage before the last goes through. */}
              {id && id === champ && match.id === final?.id ? (
                <FateMark
                  fate={{ state: pool.fates[id]?.state === "through" ? "through" : "won" }}
                />
              ) : null}
              {/* Where one defeat ends it, a loss says so; the mark tells the losses that end it
                  from those that lead to the lower bracket. */}
              {double && ends && typeof w === "number" && w !== i ? (
                <FateMark fate={{ state: "out" }} />
              ) : double && onward && w === i ? (
                <FateMark fate={{ state: "through" }} />
              ) : null}
            </span>
          );
        })}
        <span className="bx-br-open">
          {match.status === "scheduled" ? (
            <span className="bx-br-when">
              <b>
                {/* "Thu 14", and once the bracket has run into another month which one: "4 Feb". */}
                {board.times.month(match.scheduledAt) === firstMonth
                  ? `${board.times.weekday(match.scheduledAt)} ${board.times.dayOfMonth(match.scheduledAt)}`
                  : `${board.times.dayOfMonth(match.scheduledAt)} ${board.times.month(match.scheduledAt).slice(0, 3)}`}
              </b>
              {board.times.clock(match.scheduledAt)}
              {/* Its bracket's name stands over it. */}
              {code && awaited.has(match.id) ? <i>{code.replace(/^(Mid|Lower) /, "")}</i> : null}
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
          {inGame?.length === 2 ? (
            <small className="bx-br-game">
              <b>
                {unit.charAt(0).toUpperCase()}
                {unit.slice(1)} {at + 1}
              </b>{" "}
              {inGame.join("–")}
            </small>
          ) : view.live ? (
            <Ping />
          ) : null}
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
            {wider && over ? (
              <span className="bx-br-snap" data-end="" style={{ left: canvas - 1, width: 1 }} />
            ) : null}
            {parts.map(drawPart)}
          </div>
        ) : (
          <div style={{ height: 240 }} />
        )}
      </div>
    </div>
  );
}
