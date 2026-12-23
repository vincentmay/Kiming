import { type WorldPart, eventsSince, matchSpans, matchesSince } from "@bearing/domain/freshness";
import { SAMPLE_NOW } from "@bearing/domain/sample";
import type { FunctionReturnType } from "convex/server";
import { api, internal } from "../../_generated/api";
import type { ActionCtx } from "../../_generated/server";
import { boardless } from "../../world";
import { DAY, isoDay } from "@bearing/domain/days";

/**
 * The snapshot of the world that Cloudflare keeps at its edge for a few minutes and hands to
 * everyone who opens Kiming in that time (`functions/data/world.json.ts`, at /world.json in
 * `http.ts`): the frame (games, organisations, rankings, events, teams and players) and the
 * matches that are over or still to come, as `world.frame` and `world.settled` would give them.
 *
 * Put together whole it reads every event and match of the last weeks, so that is done once a
 * day. Every five minutes in between, the store is asked only for what changed since
 * (`worldChanges`), and the edge adds the answer to the end of the snapshot (`changes`).
 *
 * The whole is read in parts (`frameBase`, `frameEvents`, `framePeople`, `matchSpan`), one after
 * another at slightly different moments; a match moved from one day to another in between is read
 * twice or not at all. Twice is taken care of here; not at all lasts until the next part, which
 * has every change since the reading began.
 */
export type WorldSnapshot = {
  /** When it was put together, by the store's clock. */
  generatedAt: number;
  frame: FunctionReturnType<typeof api.world.frame>;
  settled: FunctionReturnType<typeof api.world.settled>;
  /**
   * What changed since, a part after the other. None yet when the store hands it over. It comes
   * last, so that the edge can add to it at the end without reading what comes before.
   */
  changes: WorldPart[];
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
    return frame.ready ? { generatedAt: now, frame, settled, changes: [] } : null;
  }

  const since = eventsSince(now);
  const today = isoDay(Math.floor(now / DAY) * DAY);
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
    settled: once(spans.flat()).map((m) => boardless(m, now)),
    changes: [],
  };
}

/** What changed since `since`, or null where only the whole snapshot will do. */
export async function worldChanges(
  ctx: ActionCtx,
  since: number,
  now: number,
): Promise<WorldPart | null> {
  let found: FunctionReturnType<typeof internal.changes.since>;
  try {
    found = await ctx.runQuery(internal.changes.since, { since, now });
  } catch (error) {
    // More than one query may read at once: the whole is read in parts.
    console.warn(`The changes since ${new Date(since).toISOString()} could not be read:`, error);
    return null;
  }
  if (!found) return null;
  const { base, ...part } = found;
  if (!base) return { at: now, ...part };
  const small = await ctx.runQuery(internal.world.frameBase, {});
  if (!small) return null;
  const { sample: _, ...tables } = small;
  return { at: now, ...part, base: tables };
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
