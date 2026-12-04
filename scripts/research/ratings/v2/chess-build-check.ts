/**
 * RATINGS-V2.md §12, phase 5's gate: §8.2's live rating reproduced from the app's own code.
 *
 * The broadcast archive (`chess-load.ts`) is walked round by round with the domain's `LiveBook`
 * (`packages/domain/src/predict/chess-live.ts`): every game of a round is forecast before any of
 * them is counted, as in `chess-v2.ts`. Two walks:
 *
 * - **studied**: every game fed, and the rapid/blitz mix applied to both players of a game only
 *   where both have a classical list, as `chess-v2.ts` did. Compared rating by rating with the
 *   research's own `ratingsOf` (`blend+live`), then scored: this is §8.2's row.
 * - **built**: what the app does: online events (by name, §8.6) forecast but never counted, and
 *   each player's rating their own (`liveRating`), whatever the opponent has.
 *
 * Each gets its Davidson numbers fitted on 2024, as in §8.2, and is scored on 2025-01 to
 * 2026-11 against FIDE's lists (the games' own ratings, "header"), on §8.2's common sample.
 * Last, the app's rounded constants (`CHESS_LIVE_MODEL`) through the app's own `chessOutcome`.
 *
 *   RATINGS_DATA=… node scripts/research/ratings/v2/chess-build-check.ts
 */
import { type Speed, chessOutcome } from "../../../../packages/domain/src/predict/chess.ts";
import {
  CHESS_LIVE_MODEL,
  LIVE,
  LiveBook,
  liveParts,
} from "../../../../packages/domain/src/predict/chess-live.ts";
import { type ChessGame, loadBroadcast } from "./chess-load.ts";
import { type Row, meanLoss, minimize, pairedEvents, ratingsOf } from "./chess-v2.ts";

const DAY = 24 * 60 * 60 * 1000;
const DAY0 = (iso: string) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / 86400000);
const TUNE = [DAY0("2024-01-01"), DAY0("2025-01-01")] as const;
const TEST = [DAY0("2025-01-01"), DAY0("2026-12-01")] as const;
const SPEED: Record<ChessGame["speed"], Speed> = { s: "standard", r: "rapid", b: "blitz" };
const SPEEDS = ["s", "r", "b"] as const;

type Rating = { rw: number; rb: number } | undefined;

/** The domain's walk: each game's two ratings before its round is counted. */
function walk(games: ChessGame[], mode: "studied" | "built"): Rating[] {
  const book = new LiveBook();
  const out: Rating[] = Array.from({ length: games.length });
  let i = 0;
  while (i < games.length) {
    let j = i;
    while (
      j < games.length &&
      games[j]!.day === games[i]!.day &&
      games[j]!.round === games[i]!.round
    )
      j++;
    for (let k = i; k < j; k++) {
      const g = games[k]!;
      if (g.we === undefined || g.be === undefined) continue;
      const sp = SPEED[g.speed];
      if (mode === "built") {
        out[k] = { rw: book.rating(g.w, sp, g.we)!, rb: book.rating(g.b, sp, g.be)! };
        continue;
      }
      const pw = liveParts(book.of(g.w), sp, g.we)!;
      const pb = liveParts(book.of(g.b), sp, g.be)!;
      const mix = sp !== "standard" && pw.classical !== undefined && pb.classical !== undefined;
      const one = (p: typeof pw) =>
        (mix ? LIVE.own * p.base + (1 - LIVE.own) * p.classical! : p.base) + p.delta;
      out[k] = { rw: one(pw), rb: one(pb) };
    }
    for (let k = i; k < j; k++) {
      const g = games[k]!;
      if (mode === "built" && g.online) continue;
      book.add({
        white: g.w,
        black: g.b,
        whiteRating: g.we,
        blackRating: g.be,
        speed: SPEED[g.speed],
        score: g.s,
        at: g.day * DAY,
      });
    }
    i = j;
  }
  return out;
}

/** Which games §8.2 scored: both ratings in the game, both players seen in an earlier round. */
function sample(games: ChessGame[]): { tune: number[]; test: number[] } {
  const seen = new Set<string>();
  const tune: number[] = [];
  const test: number[] = [];
  let i = 0;
  while (i < games.length) {
    let j = i;
    while (
      j < games.length &&
      games[j]!.day === games[i]!.day &&
      games[j]!.round === games[i]!.round
    )
      j++;
    for (let k = i; k < j; k++) {
      const g = games[k]!;
      if (!g.we || !g.be) continue;
      if (g.day >= TUNE[0] && g.day < TUNE[1]) tune.push(k);
      if (g.day >= TEST[0] && g.day < TEST[1] && seen.has(g.w) && seen.has(g.b)) test.push(k);
    }
    for (let k = i; k < j; k++) {
      seen.add(games[k]!.w);
      seen.add(games[k]!.b);
    }
    i = j;
  }
  return { tune, test };
}

function rowsOf(games: ChessGame[], rs: Rating[], idx: number[]): Row[] {
  return idx.map((k) => {
    const g = games[k]!;
    const r = rs[k]!;
    return {
      i: k,
      d: r.rw - r.rb,
      L: (r.rw + r.rb) / 2,
      speed: g.speed,
      s: g.s,
      ev: g.event,
      day: g.day,
    };
  });
}

const T0 = [35, 400, Math.log(0.3), 0.15, -0.2, -0.4];
const STEP = [20, 60, 0.3, 0.05, 0.2, 0.2];
const sg = (x: number) => (x >= 0 ? "+" : "−") + Math.abs(x).toFixed(4);
const ci = (d: { mean: number; lo: number; hi: number }) =>
  `${sg(d.mean)} [${sg(d.lo)}, ${sg(d.hi)}]`;

const games = loadBroadcast();
const { tune, test } = sample(games);
console.error(`${games.length} games; tuning ${tune.length}, test ${test.length}`);

const header: Rating[] = games.map((g) =>
  g.we !== undefined && g.be !== undefined ? { rw: g.we, rb: g.be } : undefined,
);
const studied = walk(games, "studied");
const built = walk(games, "built");

// The studied walk against the research's own code, rating by rating.
const research = ratingsOf(games, { blend: { r: 0.5, b: 0.5 }, k: 45 });
let worst = 0;
let differ = 0;
for (const k of [...tune, ...test]) {
  const a = studied[k]!;
  const b = research[k]!;
  const gap = Math.max(Math.abs(a.rw - b.rw), Math.abs(a.rb - b.rb));
  if (gap > 1e-9) differ++;
  worst = Math.max(worst, gap);
}
console.log(
  `Studied walk vs research's blend+live: ${differ} of ${tune.length + test.length} games differ, largest gap ${worst.toFixed(4)} points.\n`,
);

const models: [string, Rating[]][] = [
  ["header (FIDE's lists)", header],
  ["live, studied", studied],
  ["live, built", built],
];
const fitted = models.map(([name, rs]) => {
  const t = minimize((x) => meanLoss(rowsOf(games, rs, tune), x), T0, STEP, 400);
  return { name, rs, t, rows: rowsOf(games, rs, test) };
});
const base = fitted[0]!;
console.log(
  `Test window 2025-01 to 2026-11, ${test.length} games (both PGN ratings, both players seen before).\n`,
);
console.log(
  "| Model | θ (tuned on 2024) | 3-way log-loss | Δ vs header [95% CI] | Classical Δ | Rapid Δ | Blitz Δ |",
);
console.log("|---|---|--:|---|---|---|---|");
for (const f of fitted) {
  const per = SPEEDS.map((sp) => {
    const a = base.rows.filter((r) => r.speed === sp);
    if (f === base) return `– (${a.length.toLocaleString("en")})`;
    return ci(
      pairedEvents(
        a,
        base.t,
        f.rows.filter((r) => r.speed === sp),
        f.t,
      ),
    );
  });
  console.log(
    `| ${f.name} | ${f.t.map((x) => x.toFixed(2)).join("/")} | ${meanLoss(f.rows, f.t).toFixed(4)} | ${f === base ? "–" : ci(pairedEvents(base.rows, base.t, f.rows, f.t))} | ${per.join(" | ")} |`,
  );
}

// The app's constants, through the app's own chessOutcome.
const appLoss = (k: number) => {
  const g = games[k]!;
  const r = built[k]!;
  const o = chessOutcome(r.rw, r.rb, SPEED[g.speed], CHESS_LIVE_MODEL);
  return -Math.log(Math.max(1e-12, g.s === 1 ? o.win : g.s === 0 ? o.loss : o.draw));
};
const app = test.reduce((s, k) => s + appLoss(k), 0) / test.length;
const t = fitted[2]!.t;
console.log(
  `\nBuilt walk's fit in the app's terms: white ${t[0]!.toFixed(1)}, scale ${t[1]!.toFixed(1)}, drawBase (at 2300) ${(t[2]! + 3 * t[3]!).toFixed(3)}, drawPerHundred ${t[3]!.toFixed(3)}, rapid ${t[4]!.toFixed(3)}, blitz ${t[5]!.toFixed(3)}.`,
);
console.log(
  `App constants (CHESS_LIVE_MODEL) through chessOutcome, built walk: test log-loss ${app.toFixed(4)} (fitted ${meanLoss(fitted[2]!.rows, t).toFixed(4)}).`,
);

// The last months of the window alone: does the gain hold on the most recent games?
const recent = DAY0("2026-06-01");
const late = (rows: Row[]) => rows.filter((r) => r.day >= recent);
console.log(
  `2026-06 to 2026-11 alone (${late(base.rows).length} games), built vs header: ${ci(pairedEvents(late(base.rows), base.t, late(fitted[2]!.rows), t))}; per control: ${SPEEDS.map(
    (sp) =>
      `${SPEED[sp]} ${ci(
        pairedEvents(
          late(base.rows).filter((r) => r.speed === sp),
          base.t,
          late(fitted[2]!.rows).filter((r) => r.speed === sp),
          t,
        ),
      )}`,
  ).join("; ")}.`,
);
