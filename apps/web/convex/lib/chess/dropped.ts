import type { Infer } from "convex/values";
import type { Doc } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import { rowOf } from "../rows";
import { deleteShown, patchShown } from "../store/changes";
import { tournament } from "../validators";

type StoredTournament = Infer<typeof tournament>;

/**
 * The games an earlier read listed in a round of the event and this read does not: in a
 * round read now (its list is the one Lichess gives today), or in a round the event no longer
 * has. A round not read now keeps its list, so it drops nothing; neither does a read that
 * finds the event without any round, which is a fault of the answer, not of the event.
 * Matches of a broadcast played as matches only ever gather games, so they drop nothing here.
 */
export function droppedGames(
  before: StoredTournament | undefined,
  after: StoredTournament,
  read: StoredTournament,
): string[] {
  if (!before) return [];
  const now = new Map(after.stages.map((stage) => [stage.id, stage] as const));
  const fresh = new Map(
    read.stages.flatMap((stage) => stage.rounds.map((round) => [round.id, round] as const)),
  );
  const listed = new Set(after.stages.flatMap((stage) => stage.rounds.flatMap((r) => r.matchIds)));
  const out = new Set<string>();
  for (const stage of before.stages) {
    if (stage.id !== "rounds") continue;
    const kept = now.get(stage.id);
    if (!kept?.rounds.length) continue;
    const rounds = new Set(kept.rounds.map((round) => round.id));
    for (const round of stage.rounds) {
      const gone = !rounds.has(round.id);
      const reread = !!fresh.get(round.id)?.matchIds.length;
      if (!gone && !reread) continue;
      for (const id of round.matchIds) if (!listed.has(id)) out.add(id);
    }
  }
  return [...out];
}

/**
 * Games an organiser took out of an event. A game of the same two players in the event, under
 * another name, took its place: it is deleted, and the event's page and every list show the
 * new one (who sat at which board goes with the players). A game nobody took the place of is
 * kept, as withdrawn: neither live nor over, so no screen calls it under way or gives it a
 * result. A game that was over before it was taken out is left as it was: it was played.
 */
export async function settleDropped(ctx: MutationCtx, tournamentId: string, ids: string[]) {
  if (!ids.length) return;
  const event = await rowOf(ctx, "tournaments", tournamentId);
  const listed = new Set(
    (event?.doc.stages ?? []).flatMap((stage) => stage.rounds.flatMap((r) => r.matchIds)),
  );
  for (const id of ids.slice(0, ORPHANS_AT_ONCE)) {
    if (listed.has(id)) continue;
    const row = await rowOf(ctx, "matches", id);
    if (!row || row.doc.tournamentId !== tournamentId) continue;
    let replaced = false;
    for (const sides of [row.doc.sides, [...row.doc.sides].reverse()]) {
      const same = await ctx.db
        .query("matches")
        .withIndex("by_doc_sides_and_at", (q) => q.eq("doc.sides", sides))
        .take(50);
      if (
        same.some((m) => m.key !== id && m.doc.tournamentId === tournamentId && listed.has(m.key))
      )
        replaced = true;
      if (replaced) break;
    }
    if (replaced) {
      await deleteShown(ctx, "matches", row);
      continue;
    }
    if (row.doc.status !== "finished" && !row.doc.withdrawn) await withdraw(ctx, row);
  }
}

/** A game that was never played: neither live nor over. */
export async function withdraw(ctx: MutationCtx, row: Doc<"matches">) {
  await patchShown(ctx, "matches", row, {
    live: false,
    doc: {
      ...row.doc,
      status: "scheduled",
      withdrawn: true,
      games: row.doc.games.map((g) =>
        g.status === "live" ? { ...g, status: "scheduled" as const } : g,
      ),
    },
  });
}

/** Games settled in one transaction; the rest at the next read or the hourly look. */
const ORPHANS_AT_ONCE = 200;
