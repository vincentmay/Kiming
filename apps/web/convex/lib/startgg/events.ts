import { isMinor } from "@bearing/domain";
import { DAY, HOUR, isoDay } from "@bearing/domain/days";
import {
  begun,
  ENTRANTS_QUERY,
  eventId,
  type KnownMatch,
  knownTeam,
  type KnownTeam,
  mapEvent,
  pairSets,
  phasesWithout,
  type Picked,
  resultsOf,
  type RosterTeam,
  sameEvent,
  scoresOf,
  SETS_QUERY,
  type SggEntrant,
  type SggEvent,
  type SggSet,
  type SggTournament,
  sideKeyOf,
  threeAside,
  type Watch,
} from "@bearing/domain/startgg";
import { internal } from "../../_generated/api";
import type { ActionCtx } from "../../_generated/server";
import { Budget } from "./requests";
import { plain } from "../compare";
import { fingerprint, readDigests } from "../digests";
import { ask } from "./requests";

/** Pages of sets read for one event: thirty sets a page. */
const PAGES = 30;

export const WATCH = "sgg-watch:";

/** The RLCS events `history` has looked at, one key each. */
export const HISTORY = "sgg-history:";

/** Pages of entrants read for one event: fifty entrants a page. */
const ENTRANT_PAGES = 20;

/** Results written at once. */
const RESULTS_AT_ONCE = 200;

/** How far back a player's stretch in a team may have ended and still say who the team is. */
const ROSTER_REACH = 180 * DAY;

/** Every page of an event's sets, or of those changed since a moment. Null where start.gg failed. */
export async function readSets(
  key: string,
  budget: Budget,
  id: number,
  since?: number,
): Promise<{ event: SggEvent; sets: SggSet[] } | null> {
  const sets: SggSet[] = [];
  let event: SggEvent | undefined;
  // Sets still waiting for their teams are wanted too: they are the rest of the bracket.
  const filters = since ? { hideEmpty: false, updatedAfter: since } : { hideEmpty: false };
  for (let page = 1; page <= PAGES; page++) {
    const data = await ask<{ event: SggEvent | null }>(key, budget, SETS_QUERY, {
      id,
      page,
      filters,
    });
    if (!data?.event) return null;
    event = data.event;
    sets.push(...(data.event.sets?.nodes ?? []));
    if (page >= (data.event.sets?.pageInfo?.totalPages ?? 1)) break;
  }
  return event ? { event, sets } : null;
}

/** Hand an event made from start.gg to the store, each piece only if it changed. */
async function make(ctx: ActionCtx, mapped: NonNullable<ReturnType<typeof mapEvent>>) {
  const scope = mapped.tournament.id;
  const minor = isMinor(mapped.tournament.tier);
  const known: Record<string, string> = await readDigests(ctx, scope);
  const pieces = <T>(kind: string, all: T[], size: number) =>
    Array.from({ length: Math.ceil(all.length / size) }, (_, i) => {
      const piece = all.slice(i * size, (i + 1) * size);
      return { piece, digest: { key: `${scope}:${kind}:${i}`, hash: fingerprint(piece) } };
    }).filter(({ digest }) => known[digest.key] !== digest.hash);
  let written = 0;
  for (const { piece, digest } of pieces("competitors", mapped.competitors, 60)) {
    await ctx.runMutation(internal.ingest.put, { competitors: piece, digest });
    written++;
  }
  for (const { piece, digest } of pieces("matches", mapped.matches, 30)) {
    await ctx.runMutation(internal.ingest.put, { matches: piece, minor, digest });
    written++;
  }
  // The event itself: its checking time alone is no reason to write (`ingest.put`).
  const { provenance: _, ...rest } = mapped.tournament;
  const digest = { key: `${scope}:event`, hash: fingerprint(rest) };
  if (known[digest.key] !== digest.hash) {
    await ctx.runMutation(internal.ingest.put, { tournament: mapped.tournament, digest });
    written++;
  }
  return written;
}

/**
 * One event read whole and handed over: its goals into Kiming's own matches where Kiming has
 * the event, the event itself where it does not. Returns the event's watch as it now stands,
 * or null where start.gg did not answer.
 */
export async function follow(
  ctx: ActionCtx,
  key: string,
  budget: Budget,
  picked: Pick<Picked, "rlcs"> & { id: number },
  held: Record<string, string>,
  knownOf: (from: string, to: string, keys?: string[]) => Promise<Known>,
  before?: Watch,
): Promise<Watch | null> {
  const now = Date.now();
  const read = await readSets(key, budget, picked.id);
  if (!read) return null;
  const { event, sets } = read;
  const tournament = event.tournament as SggTournament | null | undefined;
  const startMs = (tournament?.startAt ?? event.startAt ?? now / 1000) * 1000;
  const endMs = Math.max((tournament?.endAt ?? 0) * 1000, startMs + DAY);
  const watch: Watch = {
    id: event.id,
    from: startMs - HOUR,
    until: endMs + 6 * HOUR,
    mode: "wait",
    rlcs: picked.rlcs,
  };
  if (!begun(event, now)) return watch;

  const span = { name: tournament?.name ?? event.name, start: isoDay(startMs), end: isoDay(endMs) };
  const known = await knownOf(isoDay(startMs - DAY), isoDay(endMs + DAY));
  const pairs = pairSets(sets, known.matches);
  const ours = known.events.filter((e) => !e.key.startsWith("sgg-"));
  const named = ours.filter((e) => sameEvent(span, e));
  const id = eventId(event.id);

  if (pairs.length || named.length) {
    // Kiming has this event: start.gg adds the goals of each game, and any copy of its own steps aside.
    const fills = pairs.flatMap(({ set, match, flip }) => scoresOf(set, match, flip) ?? []);
    const digest = { key: `sgg:${event.id}:fill`, hash: fingerprint(fills) };
    if (held[digest.key] !== digest.hash)
      await ctx.runMutation(internal.startgg.scores, { fills, digest });
    const retired = known.events.some((e) => e.key === id) || before?.mode === "make";
    if (retired) while ((await ctx.runMutation(internal.startgg.retire, { key: id })) > 0);
    // Only where it is known which phases PandaScore has: those with a set found among its matches.
    if (event.state === "COMPLETED" && pairs.length)
      await rate(ctx, key, budget, event, sets, picked, retired ? {} : held, {
        phases: phasesWithout(
          event,
          pairs.map((p) => p.set),
        ),
      });
    const keys = [
      ...new Set([...pairs.map((p) => p.match.tournamentId), ...named.map((e) => e.key)]),
    ];
    return { ...watch, mode: "fill", keys, done: event.state === "COMPLETED" };
  }

  const mapped = mapEvent(event, sets, picked, known.teams, now);
  if (!mapped) return watch;
  await make(ctx, plain(mapped));
  if (event.state === "COMPLETED") await rate(ctx, key, budget, event, sets, picked, held);
  const links: Record<string, string> = {};
  for (const set of sets)
    for (const slot of set.slots ?? []) {
      const name = slot.entrant?.name;
      const team = name ? knownTeam(name, known.teams) : undefined;
      if (name && team) links[name] = team.id;
    }
  return { ...watch, mode: "make", links, done: event.state === "COMPLETED" };
}

/** Every page of an event's entrants with their players. Null where start.gg failed. */
async function readEntrants(key: string, budget: Budget, id: number): Promise<SggEntrant[] | null> {
  const out: SggEntrant[] = [];
  for (let page = 1; page <= ENTRANT_PAGES; page++) {
    const data = await ask<{
      event: {
        entrants?: { pageInfo?: { totalPages?: number }; nodes?: SggEntrant[] } | null;
      } | null;
    }>(key, budget, ENTRANTS_QUERY, { id, page });
    if (!data?.event?.entrants) return null;
    out.push(...(data.event.entrants.nodes ?? []));
    if (page >= (data.event.entrants.pageInfo?.totalPages ?? 1)) break;
  }
  return out;
}

/**
 * An event that is over, into `results` for the ratings, once (`sgg:<id>:results`): its entrants'
 * players are read, each entrant is matched to Kiming's teams of those days or keyed by its
 * players, and its finished sets written (`resultsOf`), only those of `phases` where given. An
 * event not played three against three gives nothing and costs no request.
 */
export async function rate(
  ctx: ActionCtx,
  key: string,
  budget: Budget,
  event: SggEvent,
  sets: SggSet[],
  picked: Pick<Picked, "rlcs">,
  held: Record<string, string>,
  { phases }: { phases?: Set<number> } = {},
) {
  const done = `sgg:${event.id}:results`;
  if (held[done] !== undefined) return;
  const tournament = event.tournament;
  let results: ReturnType<typeof resultsOf> = [];
  if (tournament && threeAside(tournament, event) && (!phases || phases.size)) {
    const entrants = await readEntrants(key, budget, event.id);
    // No answer: tried again the next time the event is read.
    if (!entrants) return;
    const startMs = (tournament.startAt ?? event.startAt ?? 0) * 1000;
    const endMs = Math.max((tournament.endAt ?? 0) * 1000, startMs);
    const teams: RosterTeam[] = await ctx.runQuery(internal.startgg.rosters, {
      from: isoDay(startMs - ROSTER_REACH),
      to: isoDay(endMs),
    });
    const sides = new Map<number, string>();
    for (const entrant of entrants) {
      const side = sideKeyOf(entrant, teams);
      if (side) sides.set(entrant.id, side);
    }
    results = resultsOf(event, sets, picked, sides, phases);
  }
  const digest = { key: done, hash: fingerprint(results) };
  for (let i = 0; i < results.length; i += RESULTS_AT_ONCE)
    await ctx.runMutation(internal.startgg.putResults, {
      results: results.slice(i, i + RESULTS_AT_ONCE),
    });
  await ctx.runMutation(internal.startgg.putResults, { results: [], digest });
}

interface Known {
  events: { key: string; name: string; start: string; end: string }[];
  matches: KnownMatch[];
  teams: KnownTeam[];
}

/** Kiming's events of some days, read at most once a run for the same days. */
export function knownReader(ctx: ActionCtx) {
  const asked = new Map<string, Promise<Known>>();
  return (from: string, to: string, keys?: string[]) => {
    const name = `${from}|${to}|${keys?.join(",") ?? ""}`;
    let answer = asked.get(name);
    if (!answer) {
      answer = ctx.runQuery(internal.startgg.known, { from, to, keys });
      asked.set(name, answer);
    }
    return answer;
  };
}

export async function noteWatch(ctx: ActionCtx, held: Record<string, string>, watch: Watch) {
  const hash = JSON.stringify(watch);
  if (held[`${WATCH}${watch.id}`] !== hash)
    await ctx.runMutation(internal.startgg.watch, { id: watch.id, hash });
}
