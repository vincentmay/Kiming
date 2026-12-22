import { disagreements } from "@bearing/domain/grid";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { type QueryCtx, internalAction, internalQuery } from "./_generated/server";

/**
 * What the store says that cannot be right, found by rules that hold for every game: a match
 * still waiting long after its time, one "being played" for longer than any match lasts, an
 * event under way that no source has looked at for hours, a round that lists a match the store
 * does not have, two sources that disagree about a match. Each finding names the thing, so it
 * can be looked at.
 *
 *     npx convex run health:report
 *
 * Once a day it is also written to the deployment's log, where a finding stands out as a
 * warning. Some findings mend themselves: the chess backfill reads again what a round lacks.
 */

const HOUR = 60 * 60_000;

const finding = v.object({ rule: v.string(), what: v.string(), id: v.string() });

const matchByKey = (ctx: QueryCtx, key: string) =>
  ctx.db
    .query("matches")
    .withIndex("by_key", (q) => q.eq("key", key))
    .first();

export const report = internalQuery({
  args: {},
  returns: v.object({ checkedAt: v.string(), findings: v.array(finding) }),
  handler: async (ctx) => {
    const now = Date.now();
    const findings: { rule: string; what: string; id: string }[] = [];
    const source = await ctx.db.query("source").first();
    if (source?.kind !== "live") return { checkedAt: new Date(now).toISOString(), findings };

    // Being played for longer than any match lasts: the source has moved on without us.
    const live = await ctx.db
      .query("fixtures")
      .withIndex("by_status_and_at", (q) => q.eq("status", "live").lt("at", now - 12 * HOUR))
      .take(200);
    for (const { key } of live) {
      const doc = (await matchByKey(ctx, key))?.doc;
      if (!doc) continue;
      // A chess match of several games is played over days, and stands "under way" between
      // them; what counts there is that its latest game began within the last two days.
      const began = Math.max(
        Date.parse(doc.scheduledAt),
        ...doc.games.map((g) => (g.startedAt ? Date.parse(g.startedAt) : 0)),
      );
      const days = doc.bestOf > 1 && key.startsWith("lichess-");
      if (now - began > (days ? 48 : 12) * HOUR)
        findings.push({ rule: "live for too long", what: doc.scheduledAt, id: key });
    }

    // Still waiting six hours after its time, in the last three days.
    const late = await ctx.db
      .query("fixtures")
      .withIndex("by_status_and_at", (q) =>
        q
          .eq("status", "scheduled")
          .gte("at", now - 72 * HOUR)
          .lt("at", now - 6 * HOUR),
      )
      .take(3000);
    for (const { key, scheduledAt, withdrawn } of late)
      // One its organiser took out of the event stays "scheduled" for good.
      if (!withdrawn)
        findings.push({
          rule: "still scheduled 6 hours after its time",
          what: scheduledAt,
          id: key,
        });

    // Events under way: looked at lately, and every match they list is in the store.
    const today = new Date(now).toISOString().slice(0, 10);
    const events = await ctx.db
      .query("tournaments")
      .withIndex("by_minor_and_end", (q) => q.eq("minor", undefined).gte("end", today))
      .take(500);
    for (const { key, doc, minor } of events) {
      // Tiers C and D are read every few hours, in turn (`pandascore.sync`).
      if (doc.start > today || minor) continue;
      const age = (now - Date.parse(doc.provenance.checkedAt)) / HOUR;
      // The time of checking is written every six hours when nothing else changes.
      if (age > 8)
        findings.push({ rule: "under way, not checked for 8 hours", what: doc.name, id: key });
      let lost = 0;
      for (const id of doc.stages
        .flatMap((s) => s.rounds.flatMap((r) => r.matchIds))
        .slice(0, 600)) {
        // Its short row says that it is there; only a match of weeks ago has none.
        const row = await ctx.db
          .query("fixtures")
          .withIndex("by_key", (q) => q.eq("key", id))
          .first();
        if (!row && !(await matchByKey(ctx, id))) lost++;
      }
      if (lost)
        findings.push({
          rule: "lists matches the store lacks",
          what: `${doc.name}: ${lost}`,
          id: key,
        });
    }
    // Sources that disagree: GRID's official record of a League series against the store's
    // match from PandaScore, over the last three days and the next one (`disagreements`). The
    // pages about the match show GRID's; the lists and calendars show the store's.
    const official = await ctx.db
      .query("official")
      .withIndex("by_at", (q) => q.gte("at", now - 72 * HOUR).lte("at", now + 24 * HOUR))
      .take(400);
    for (const row of official) {
      const match = await matchByKey(ctx, row.key);
      if (!match) continue;
      for (const what of disagreements(match.doc, row))
        findings.push({ rule: "sources disagree", what: `GRID: ${what}`, id: row.key });
    }
    return { checkedAt: new Date(now).toISOString(), findings };
  },
});

/** Once a day, into the log: a summary, and each finding as a warning. */
export const log = internalAction({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const { findings } = await ctx.runQuery(internal.health.report, {});
    const count: Record<string, number> = {};
    for (const f of findings) count[f.rule] = (count[f.rule] ?? 0) + 1;
    console.log(`health: ${findings.length} findings ${JSON.stringify(count)}`);
    for (const f of findings.slice(0, 50)) console.warn(`health: ${f.rule}: ${f.what} (${f.id})`);
    return null;
  },
});
