import { v } from "convex/values";
import { DAY, isoDay } from "@bearing/domain/days";
import { internalMutation, internalQuery } from "./_generated/server";
import { sameShape } from "./lib/compare";
import { digestsUnder, setDigest } from "./lib/digests";
import { ASKED, STALE_DAYS, withIds } from "./lib/rosters/squads";
import { competitorOf, rowOf } from "./lib/rows";
import { squad } from "./lib/validators";
import { type WikiTeam, wikiTeam } from "./lib/rosters/wiki";

/**
 * A League team's roster as it stands now, from Leaguepedia: who is in it, in what role and
 * standing, how long their contracts run, and the changes announced in the last six months
 * (`sources/leaguepedia-roster.ts` reads the wiki's answers, `squad.ts` in the domain says how
 * a contract stands and how a page groups it all).
 *
 * Asked once a day by the roster job (`rosters.daily`), after it has read the wiki's changes
 * since its last run: first the teams those changes touched, then the League teams of the
 * events followed lately that were never asked, then those asked longest ago, once a week at
 * most. A contract running out needs no question: how it stands is worked out on the day it is
 * shown. A team's row is written only when the wiki's answer changed; the day it was asked is
 * kept in `digests` (`lpsquad:<team>`).
 *
 * What it costs a day, on the free plans:
 *
 *     Leaguepedia   at most 9 requests, 3 s apart: three questions (stretches now, contracts,
 *                   changes) for each of three batches of six teams
 *     Convex        one query, and one mutation per batch, which writes only teams that changed
 */

/**
 * The League teams to ask about, `count` at most: those the wiki's latest changes touched
 * (`touched`, already matched to Kiming's teams), then the teams of the League events followed
 * lately never asked, then those asked more than a week ago, the longest ago first.
 */
export const squadState = internalQuery({
  args: { touched: v.array(wikiTeam), count: v.number(), today: v.string() },
  returns: v.array(wikiTeam),
  handler: async (ctx, { touched, count, today }) => {
    const asked = await digestsUnder(ctx, ASKED, 4000);
    const when = new Map(asked.map((r) => [r.key.slice(ASKED.length), r.hash]));
    const out: WikiTeam[] = [];
    const seen = new Set<string>();
    const add = (t: WikiTeam) => {
      if (seen.has(t.id) || out.length >= count) return;
      seen.add(t.id);
      out.push(t);
    };
    // Touched today already asked today are not asked again.
    for (const t of touched) if (when.get(t.id) !== today) add(t);
    // League events of the top tiers followed lately (`pandascore.store`), the latest first.
    const named = await digestsUnder(ctx, "league:", 4000);
    const events = named.sort((a, b) => b.hash.localeCompare(a.hash)).slice(0, 40);
    const stale = isoDay(Date.parse(`${today}T00:00:00Z`) - STALE_DAYS * DAY);
    const waiting: { t: WikiTeam; day: string }[] = [];
    for (const { key } of events) {
      const event = await rowOf(ctx, "tournaments", key.slice("league:".length));
      for (const id of event?.doc.participantIds ?? []) {
        if (seen.has(id) || waiting.some((w) => w.t.id === id)) continue;
        const day = when.get(id) ?? "";
        if (day && day >= stale) continue;
        const team = await competitorOf(ctx, id);
        if (team?.kind !== "team" || team.discipline !== "lol") continue;
        waiting.push({ t: { id, name: team.name, short: team.short, wiki: team.name }, day });
        if (waiting.length >= count * 2) break;
      }
      if (waiting.length >= count * 2) break;
    }
    for (const w of waiting.sort((a, b) => a.day.localeCompare(b.day))) add(w.t);
    return out;
  },
});

/** The squads of a batch of teams: each written where it changed, each marked as asked today. */
export const putSquads = internalMutation({
  args: { squads: v.array(squad), asked: v.array(v.string()), today: v.string() },
  returns: v.null(),
  handler: async (ctx, { squads, asked, today }) => {
    for (const fresh of squads) {
      // The wiki knows nothing of the team under that name: nothing is written, nothing removed.
      if (!fresh.members.length && !fresh.moves.length) continue;
      const s = await withIds(ctx, fresh);
      const doc = {
        team: s.team,
        game: "lol" as const,
        src: "leaguepedia" as const,
        page: s.page,
        members: s.members,
        moves: s.moves,
      };
      const row = await ctx.db
        .query("squads")
        .withIndex("by_team", (q) => q.eq("team", s.team))
        .first();
      if (!row) await ctx.db.insert("squads", doc);
      else {
        const { _id, _creationTime, ...held } = row;
        if (!sameShape(held, doc)) await ctx.db.replace("squads", _id, doc);
      }
    }
    for (const team of asked) {
      const key = `${ASKED}${team}`;
      await setDigest(ctx, key, today);
    }
    return null;
  },
});
