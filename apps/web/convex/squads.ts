import { type Squad, type SquadMember, type SquadMove } from "@bearing/domain";
import { nameKey } from "@bearing/domain/leaguepedia";
import {
  type LpContract,
  type LpNow,
  type LpNowChange,
  SQUAD_TEAMS,
  changesUrl,
  contractsUrl,
  nowUrl,
  readSquad,
  squadSince,
} from "@bearing/domain/leaguepedia-roster";
import { type Infer, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import {
  type ActionCtx,
  type MutationCtx,
  type QueryCtx,
  internalMutation,
  internalQuery,
} from "./_generated/server";
import { sameShape } from "./ingest";
import { ask } from "./leaguepedia";
import { squad, squadMember, squadMove } from "./validators";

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

const DAY = 86_400_000;
const BREATH = 3000;
/** Batches of `SQUAD_TEAMS` teams asked in one run. */
const BATCHES = 3;
/** A team the wiki's changes have not touched is asked again after a week. */
const STALE_DAYS = 7;
/** The day each team was last asked, by Kiming's id. */
const ASKED = "lpsquad:";

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

const teamRef = v.object({ id: v.string(), name: v.string(), short: v.string(), wiki: v.string() });
type TeamRef = Infer<typeof teamRef>;

async function digestOf(ctx: QueryCtx | MutationCtx, key: string) {
  return ctx.db
    .query("digests")
    .withIndex("by_key", (q) => q.eq("key", key))
    .first();
}

async function competitorOf(ctx: QueryCtx | MutationCtx, key: string) {
  const row = await ctx.db
    .query("competitors")
    .withIndex("by_key", (q) => q.eq("key", key))
    .first();
  return row?.doc ?? null;
}

/**
 * The League teams to ask about, `count` at most: those the wiki's latest changes touched
 * (`touched`, already matched to Kiming's teams), then the teams of the League events followed
 * lately never asked, then those asked more than a week ago, the longest ago first.
 */
export const squadState = internalQuery({
  args: { touched: v.array(teamRef), count: v.number(), today: v.string() },
  returns: v.array(teamRef),
  handler: async (ctx, { touched, count, today }) => {
    const asked = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.gte("key", ASKED).lt("key", `${ASKED}￿`))
      .take(4000);
    const when = new Map(asked.map((r) => [r.key.slice(ASKED.length), r.hash]));
    const out: TeamRef[] = [];
    const seen = new Set<string>();
    const add = (t: TeamRef) => {
      if (seen.has(t.id) || out.length >= count) return;
      seen.add(t.id);
      out.push(t);
    };
    // Touched today already asked today are not asked again.
    for (const t of touched) if (when.get(t.id) !== today) add(t);
    // League events of the top tiers followed lately (`pandascore.store`), the latest first.
    const named = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.gte("key", "league:").lt("key", "league:￿"))
      .take(4000);
    const events = named.sort((a, b) => b.hash.localeCompare(a.hash)).slice(0, 40);
    const stale = dayOf(Date.parse(`${today}T00:00:00Z`) - STALE_DAYS * DAY);
    const waiting: { t: TeamRef; day: string }[] = [];
    for (const { key } of events) {
      const event = await ctx.db
        .query("tournaments")
        .withIndex("by_key", (q) => q.eq("key", key.slice("league:".length)))
        .first();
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

/** Kiming's ids for the people a squad names: the team's own players first, then by name. */
async function withIds(ctx: MutationCtx, s: Squad): Promise<Squad> {
  const stints = await ctx.db
    .query("stints")
    .withIndex("by_doc_teamId", (q) => q.eq("doc.teamId", s.team))
    .take(150);
  const byName = new Map<string, string>();
  for (const id of new Set(stints.map((r) => r.doc.playerId))) {
    const c = await competitorOf(ctx, id);
    if (c?.kind === "player") byName.set(nameKey(c.handle), id);
  }
  const names = [...new Set([...s.members, ...s.moves].map((x) => nameKey(x.name)))];
  for (const name of names.filter((n) => !byName.has(n)).slice(0, 30)) {
    const found = await ctx.db
      .query("competitors")
      .withSearchIndex("search_doc_handle", (q) => q.search("doc.handle", name))
      .take(8);
    // Another League player of the same name would make it a guess: only one will do.
    const hits = found.filter(
      (r) =>
        r.doc.kind === "player" && r.doc.discipline === "lol" && nameKey(r.doc.handle) === name,
    );
    if (hits.length === 1) byName.set(name, hits[0]!.key);
  }
  const id = <T extends SquadMember | SquadMove>(x: T): T => {
    const player = byName.get(nameKey(x.name));
    return player ? { ...x, player } : x;
  };
  return { ...s, members: s.members.map(id), moves: s.moves.map(id) };
}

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
      const row = await digestOf(ctx, key);
      if (!row) await ctx.db.insert("digests", { key, hash: today });
      else if (row.hash !== today) await ctx.db.patch("digests", row._id, { hash: today });
    }
    return null;
  },
});

/** Every row of a question, reading on past 500 rows, three answers at most; null if the wiki failed. */
async function askAll<T>(address: (offset: number) => string): Promise<T[] | null> {
  const out: T[] = [];
  for (let page = 0; page < 3; page++) {
    if (page) await pause(BREATH);
    const rows = await ask<T>(address(page * 500));
    if (!rows) return null;
    out.push(...rows);
    if (rows.length < 500) return out;
  }
  return out;
}

/**
 * The squads of up to three batches of League teams, those the wiki's changes touched first
 * (`touched`). A batch whose three answers did not all come is left for another day.
 */
export async function squadsFromWiki(ctx: ActionCtx, touched: TeamRef[]): Promise<void> {
  const today = dayOf(Date.now());
  const since = squadSince(today);
  const queue: TeamRef[] = await ctx.runQuery(internal.squads.squadState, {
    touched,
    count: BATCHES * SQUAD_TEAMS,
    today,
  });
  for (let i = 0; i < queue.length; i += SQUAD_TEAMS) {
    const batch = queue.slice(i, i + SQUAD_TEAMS);
    const names = [...new Set(batch.map((t) => t.wiki))];
    await pause(BREATH);
    const now = await askAll<LpNow>(() => nowUrl(names, since));
    if (!now) return;
    await pause(BREATH);
    const contracts = await askAll<LpContract>((offset) => contractsUrl(names, offset));
    if (!contracts) return;
    await pause(BREATH);
    const changes = await askAll<LpNowChange>(() => changesUrl(names, since));
    if (!changes) return;
    await ctx.runMutation(internal.squads.putSquads, {
      squads: batch.map((t) => readSquad(t, { now, contracts, changes }, since)),
      asked: batch.map((t) => t.id),
      today,
    });
  }
}

// ---------------------------------------------------------------------------------------------
// What the screens read

/** A team's squad as the screens get it, or null where the wiki has none. */
export const squadView = v.union(v.null(), squad);

/** The squad of one team, without the database's own fields. */
export async function squadOf(ctx: QueryCtx, team: string): Promise<Squad | null> {
  const row = await ctx.db
    .query("squads")
    .withIndex("by_team", (q) => q.eq("team", team))
    .first();
  if (!row) return null;
  return { team: row.team, page: row.page, members: row.members, moves: row.moves };
}

/** One person's place in squads: where they are now, and what was announced of them. */
export const squadPlace = v.object({
  team: v.string(),
  page: v.string(),
  member: v.optional(squadMember),
  moves: v.array(squadMove),
});

/** Where a player stands in the squads of these teams, as the wiki has it. */
export async function placesOf(
  ctx: QueryCtx,
  player: string,
  teams: string[],
): Promise<Infer<typeof squadPlace>[]> {
  const out: Infer<typeof squadPlace>[] = [];
  for (const team of teams.slice(0, 8)) {
    const s: Doc<"squads"> | null = await ctx.db
      .query("squads")
      .withIndex("by_team", (q) => q.eq("team", team))
      .first();
    if (!s) continue;
    const member = s.members.find((m) => m.player === player);
    const moves = s.moves.filter((m) => m.player === player);
    if (member || moves.length) out.push({ team, page: s.page, ...(member && { member }), moves });
  }
  return out;
}
