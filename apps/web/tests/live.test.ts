import { Atlas, type Match, type World } from "@bearing/domain";
import { buildSampleWorld } from "@bearing/domain/sample";
import { describe, expect, test } from "vite-plus/test";
import { forYou, liveNow, liveTiles } from "../src/view/live.js";

/** The sample with nothing followed and nothing live, then the given matches begun just now. */
function withLive(world: World, ids: string[]): Atlas {
  const live = new Set(ids);
  return new Atlas({
    ...world,
    follows: [],
    matches: world.matches.map((m): Match =>
      live.has(m.id)
        ? { ...m, status: "live", scheduledAt: world.now }
        : m.status === "live"
          ? { ...m, status: "finished" }
          : m,
    ),
  });
}

/** A round of the sample with at least `n` one-against-one games (chess boards). */
function boardsOf(world: World, n: number): Match[] {
  const plain = new Atlas(world);
  const rounds = new Map<string, Match[]>();
  for (const m of world.matches) {
    if (plain.discipline(plain.tournamentOf(m).discipline).competitor === "team") continue;
    if (m.sides.length !== 2) continue;
    const key = `${m.tournamentId}|${m.roundId}`;
    rounds.set(key, [...(rounds.get(key) ?? []), m]);
  }
  const round = [...rounds.values()].find((r) => r.length >= n);
  if (!round) throw new Error(`no round of ${n} boards in the sample`);
  return round;
}

describe("Live's tiles", () => {
  const world = buildSampleWorld();

  test("a round of many boards is one tile, by its top board", () => {
    const round = boardsOf(world, 3);
    const atlas = withLive(
      world,
      round.map((m) => m.id),
    );
    const ones = liveNow(atlas);
    expect(ones).toHaveLength(1);
    expect(ones[0]!.more).toBe(round.length - 1);
  });

  test("the page's own board has a tile even where its round is folded", () => {
    const round = boardsOf(world, 3);
    const atlas = withLive(
      world,
      round.map((m) => m.id),
    );
    const top = liveNow(atlas)[0]!.match;
    const own = atlas.match(round.find((m) => m.id !== top.id)!.id)!;
    const tiles = liveTiles(atlas, own);
    expect(tiles).toHaveLength(1);
    expect(tiles[0]!.match.id).toBe(own.id);
  });

  test("the page's own match still to come goes first; one that is over gets none", () => {
    const atlas = withLive(
      world,
      boardsOf(world, 3).map((m) => m.id),
    );
    const next = atlas.world.matches.find((m) => m.status === "scheduled")!;
    expect(liveTiles(atlas, next)[0]!.match.id).toBe(next.id);
    const over = atlas.world.matches.find((m) => m.status === "finished")!;
    expect(liveTiles(atlas, over).some((o) => o.match.id === over.id)).toBe(false);
  });

  test("with nothing followed every match is the viewer's; with a game followed, only its", () => {
    const atlas = withLive(world, []);
    const match = atlas.world.matches[0]!;
    expect(forYou(atlas, match)).toBe(true);
    const game = atlas.tournamentOf(match).discipline;
    const other = atlas.world.disciplines.find((d) => d.id !== game)!.id;
    const theirs = new Atlas({ ...atlas.world, follows: [{ kind: "discipline", id: other }] });
    expect(forYou(theirs, match)).toBe(false);
  });
});
