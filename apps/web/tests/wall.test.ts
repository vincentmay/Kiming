import { describe, expect, test } from "vite-plus/test";
import { acrossOf, fit } from "../src/screens/watch/wall.js";

/** The room a wide window leaves the multi-view under its heading, and its gap. */
const WIDTH = 1377;
const HEIGHT = 574;
const GAP = 12;

/** How tall a row of tiles of this width is, for boards and for matches. */
const boardHeight = (w: number) => w + 76;
const matchHeight = (w: number) => (w * 9) / 16 + 46;

describe("the multi-view's wall", () => {
  test("a few boards are all in sight, as large as they can be", () => {
    const { cols, size } = fit(4, WIDTH, HEIGHT, acrossOf(4, 0), 172, GAP);
    expect(cols).toBe(4);
    expect(boardHeight(size)).toBeLessThanOrEqual(HEIGHT);
  });

  test("boards and matches together: a row is as tall as a board, and still in sight", () => {
    const across = acrossOf(2, 2);
    const { cols, size } = fit(4, WIDTH, HEIGHT, across, 240, GAP);
    const rows = Math.ceil(4 / cols);
    expect(rows * boardHeight(size) + (rows - 1) * GAP).toBeLessThanOrEqual(HEIGHT + 1);
    expect(matchHeight(size)).toBeLessThan(boardHeight(size));
  });

  test("too many to keep in sight: the wall takes the whole width", () => {
    // The sample's twelve games: four boards and eight matches. Sized as if all were matches,
    // they took four columns of 244 pixels and left a third of a wide screen empty.
    const { cols, size } = fit(12, WIDTH, HEIGHT, acrossOf(4, 8), 240, GAP);
    expect(cols * size + (cols - 1) * GAP).toBeCloseTo(WIDTH);
    expect(size).toBeGreaterThanOrEqual(240);
  });

  test("one game fills the room", () => {
    const { cols, size } = fit(1, WIDTH, HEIGHT, acrossOf(0, 1), 240, GAP);
    expect(cols).toBe(1);
    expect(matchHeight(size)).toBeCloseTo(HEIGHT);
  });
});
