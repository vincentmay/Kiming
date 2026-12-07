import { DAY, eventsSince, matchSpans, matchesSince } from "@bearing/domain/freshness";
import { SAMPLE_NOW } from "@bearing/domain/sample";
import type { FunctionReturnType } from "convex/server";
import { api, internal } from "./_generated/api";
import type { ActionCtx } from "./_generated/server";

/**
 * The snapshot of the world that Cloudflare keeps at its edge for a few minutes and hands to
 * everyone who opens Kiming in that time (`functions/data/world.json.ts`, at /world.json in
 * `http.ts`): the frame (games, organisations, rankings, events, teams and players) and the
 * matches that are over or still to come, as `world.frame` and `world.settled` would give them.
 *
 * It is put together from parts (`frameBase`, `frameEvents`, `framePeople`, `matchSpan`). The
 * store keeps the answer of each and reads a part afresh only when something in it has changed;
 * a match ending today has the store read today's matches again, and not six weeks of them.
 * The parts are read one after another at slightly different moments; a match moved from one
 * day to another in between is read twice or not at all, until the next snapshot. Twice is
 * taken care of here; not at all lasts a few minutes, while the live part has it anyway.
 */
export type WorldSnapshot = {
  /** When it was put together, by the store's clock. */
  generatedAt: number;
  frame: FunctionReturnType<typeof api.world.frame>;
  settled: FunctionReturnType<typeof api.world.settled>;
};

/** In how many shares the people are read, so that a change to one reads only a share again. */
const SHARES = 4;

/** Null while the store is being loaded, and there is nothing to show yet. */
export async function worldSnapshot(ctx: ActionCtx, now: number): Promise<WorldSnapshot | null> {
  const base = await ctx.runQuery(internal.world.frameBase, {});
  if (!base) return null;

  // The sample is small and read whole, at the time of its own clock.
  if (base.sample) {
    const at = Date.parse(SAMPLE_NOW) + (now - base.sample.loadedAt);
    const [frame, settled] = await Promise.all([
      ctx.runQuery(api.world.frame, {}),
      ctx.runQuery(api.world.settled, { since: matchesSince(at) }),
    ]);
    return frame.ready ? { generatedAt: now, frame, settled } : null;
  }

  const since = eventsSince(now);
  const today = new Date(Math.floor(now / DAY) * DAY).toISOString().slice(0, 10);
  const [events, spans] = await Promise.all([
    Promise.all([
      ctx.runQuery(internal.world.frameEvents, { since, today, open: false }),
      ctx.runQuery(internal.world.frameEvents, { since, today, open: true }),
    ]),
    Promise.all(
      matchSpans(matchesSince(now), now).map((span) =>
        ctx.runQuery(internal.world.matchSpan, span),
      ),
    ),
  ]);
  const tournaments = events.flat();
  const shares = shareOut(tournaments.flatMap((t) => t.participantIds));
  const people = await Promise.all(
    shares.map((keys) => ctx.runQuery(internal.world.framePeople, { keys })),
  );
  return {
    generatedAt: now,
    frame: {
      ready: true,
      clock: null,
      disciplines: base.disciplines,
      known: base.known,
      organizations: base.organizations,
      rankings: base.rankings,
      tournaments,
      competitors: once(people.flatMap((p) => p.competitors)),
      stints: once(people.flatMap((p) => p.stints)),
    },
    settled: boardless(once(spans.flat()), tournaments, now),
  };
}

/** What `boardless` reads of a match (typed apart from the store's API, which includes this file). */
type Boarded = {
  tournamentId: string;
  status: string;
  scheduledAt: string;
  stream?: unknown;
  games: { chess?: unknown }[];
};

/** How long a game of chess that is over keeps its last position and its board's broadcast. */
const BOARD_KEPT = 2 * DAY;

/**
 * The games of chess that ended days ago, without their last position and their board's own
 * broadcast: thousands of boards a month, most of the snapshot's weight, and wanted only by the
 * page of the game, which reads the whole match (`world.detail`). A list shows such a game by
 * its result and opening; the event's broadcast is still on its newer boards.
 */
export function boardless<M extends Boarded>(
  matches: M[],
  tournaments: { id: string; discipline: string }[],
  now: number,
): M[] {
  const chess = new Set(tournaments.filter((t) => t.discipline === "chess").map((t) => t.id));
  return matches.map((m) => {
    if (!chess.has(m.tournamentId) || m.status !== "finished") return m;
    if (!(Date.parse(m.scheduledAt) < now - BOARD_KEPT)) return m;
    const { stream: _, ...rest } = m;
    return { ...rest, games: m.games.map(({ chess: __, ...g }) => g) } as M;
  });
}

/**
 * The keys in shares that stay the same from one snapshot to the next while the events do: each
 * key always goes to the same share, and each share is in order. The store then answers a share
 * from what it kept, unless one of its people has changed.
 */
export function shareOut(keys: string[]): string[][] {
  const shares: string[][] = Array.from({ length: SHARES }, () => []);
  for (const key of [...new Set(keys)].sort()) shares[hash(key) % SHARES]!.push(key);
  return shares.filter((share) => share.length > 0);
}

/** A small, stable hash of a string (FNV-1a). */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/** Each by its id once, the first copy kept. */
function once<T extends { id: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}
