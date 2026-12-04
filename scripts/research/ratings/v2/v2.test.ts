/**
 * Tests of the v2 harness's own maths (no data needed): `node --test scripts/research/ratings/v2/`.
 * Built-in `node:test`, so the research scripts stay free of dependencies.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Res2 } from "./common.ts";
import { Phi, filterModel } from "./filters.ts";
import { platt } from "./scale.ts";
import { minimize, probs } from "./chess-v2.ts";
import { rng } from "../metrics.ts";

const res = (key: string, day: number, a: string, b: string, score: [number, number]): Res2 => ({
  key,
  game: "cs2",
  at: day * 864e5,
  day,
  a,
  b,
  winner: score[0] > score[1] ? 0 : 1,
  score,
  tier: "c",
  bestOf: 3,
  names: [a, b],
});

test("Phi is the normal CDF", () => {
  assert.ok(Math.abs(Phi(0) - 0.5) < 1e-7);
  assert.ok(Math.abs(Phi(1.959964) - 0.975) < 1e-6);
  assert.ok(Math.abs(Phi(-1) + Phi(1) - 1) < 1e-7);
});

for (const kind of ["trueskill", "wenglin", "kalman"] as const) {
  test(`${kind}: symmetric before play, the winner rises, chances stay in (0, 1)`, () => {
    const m = filterModel({
      name: kind,
      kind,
      mu0: kind === "kalman" ? 0 : 25,
      sigma0: kind === "kalman" ? 1 : 25 / 3,
      beta: 25 / 6,
      tau2PerDay: 0.01,
    });
    const r = res("x", 10, "A", "B", [2, 0]);
    assert.ok(Math.abs(m.predict(r).p - 0.5) < 1e-9);
    m.add([r]);
    const next = res("y", 11, "A", "B", [2, 1]);
    const p = m.predict(next).p;
    assert.ok(p > 0.5 && p < 1, `p = ${p}`);
    const flipped = m.predict(res("z", 11, "B", "A", [1, 2])).p;
    assert.ok(Math.abs(p + flipped - 1) < 1e-9);
  });
}

test("a filter learns a strong team: many wins make a big favourite", () => {
  const m = filterModel({ name: "k", kind: "kalman", sigma0: 1, beta: 0, tau2PerDay: 0.001 });
  for (let d = 0; d < 40; d++) m.add([res(`g${d}`, d, "A", "B", [2, 0])]);
  assert.ok(m.predict(res("t", 41, "A", "B", [2, 0])).p > 0.9);
});

test("platt recovers a known stretch", () => {
  const rnd = rng(1);
  const rows: { p: number; y: number }[] = [];
  for (let i = 0; i < 20000; i++) {
    const z = (rnd() - 0.5) * 6;
    const truth = 1 / (1 + Math.exp(-0.6 * z));
    rows.push({ p: 1 / (1 + Math.exp(-z)), y: rnd() < truth ? 1 : 0 });
  }
  const [a, b] = platt(rows);
  assert.ok(Math.abs(b - 0.6) < 0.05, `b = ${b}`);
  assert.ok(Math.abs(a) < 0.05);
});

test("Davidson: three chances sum to 1; White's edge favours White; draws grow with level", () => {
  const t = [35, 400, Math.log(0.3), 0.15, -0.2, -0.4];
  const row = (d: number, L: number) => ({
    i: 0,
    d,
    L,
    speed: "s" as const,
    s: 1,
    ev: "e",
    day: 0,
  });
  const [w, d, l] = probs(row(0, 2000), t);
  assert.ok(Math.abs(w + d + l - 1) < 1e-12);
  assert.ok(w > l);
  assert.ok(probs(row(0, 2700), t)[1] > probs(row(0, 1700), t)[1]);
});

test("Nelder–Mead finds the minimum of a bowl", () => {
  const x = minimize((v) => (v[0]! - 3) ** 2 + 2 * (v[1]! + 1) ** 2, [0, 0], [1, 1], 300);
  assert.ok(Math.abs(x[0]! - 3) < 1e-3 && Math.abs(x[1]! + 1) < 1e-3);
});
