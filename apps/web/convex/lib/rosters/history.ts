import {
  type Current,
  type Dated,
  isDated,
  mergeTenures,
  type Move,
  type Played,
  type Tenure,
} from "@bearing/domain";
import { DAY, isoDay } from "@bearing/domain/days";
import { nameKey } from "@bearing/domain/leaguepedia";
import type { Doc } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import { sameShape } from "../compare";
import { setDigest } from "../digests";
import { competitorOf } from "../rows";
import { PAGE } from "./careers";

/** A join or leave this recent is news, and may be sent as an alert. */
const FRESH_DAYS = 7;

/** A stretch as the screens get it: without the database's own fields. */
export function bare(row: Doc<"tenures">): Tenure {
  const { _id: _, _creationTime: __, ...t } = row;
  return t;
}

/**
 * Who a line-up's names are, by their id. Valve and Leaguepedia name players ("@…"); they are
 * matched to the team's players by name, and to any player of the game by that name where the
 * team has none.
 */
async function playersNamed(
  ctx: MutationCtx,
  rows: Doc<"lineups">[],
  roster: { playerId: string }[],
  game: string,
): Promise<(who: string) => string | undefined> {
  const named = new Set<string>();
  const ids = new Set<string>(roster.map((s) => s.playerId));
  for (const row of rows) {
    for (const p of row.played ?? [])
      for (const w of p.who) (w.startsWith("@") ? named : ids).add(w);
    for (const d of row.dated ?? []) (d.who.startsWith("@") ? named : ids).add(d.who);
  }
  const byName = new Map<string, string>();
  if (named.size) {
    for (const id of [...ids].slice(0, 300)) {
      const c = await competitorOf(ctx, id);
      if (c?.kind === "player") byName.set(nameKey(c.handle), id);
    }
    const missing = [...named].filter((w) => !byName.has(nameKey(w.slice(1)))).slice(0, 20);
    for (const w of missing) {
      const found = await ctx.db
        .query("competitors")
        .withSearchIndex("search_doc_handle", (q) => q.search("doc.handle", w.slice(1)))
        .take(5);
      const hit = found.find(
        (r) =>
          r.doc.kind === "player" &&
          r.doc.discipline === game &&
          nameKey(r.doc.handle) === nameKey(w.slice(1)),
      );
      if (hit) byName.set(nameKey(w.slice(1)), hit.key);
    }
  }
  return (who) => (who.startsWith("@") ? byName.get(nameKey(who.slice(1))) : who);
}

/**
 * One team's history worked out afresh from its line-ups, its roster now and the names the
 * sources write; only the stretches that changed are written. Returns the moves that are new
 * and recent: a join, however it is known, and a leave a source dates. A leave worked out from
 * playing is known only once the player has stopped, so it is never news.
 */
export async function rebuild(ctx: MutationCtx, team: string, today: string): Promise<Move[]> {
  const rows = await ctx.db
    .query("lineups")
    .withIndex("by_team", (q) => q.eq("team", team))
    .take(2000);
  const doc = await competitorOf(ctx, team);
  const game = rows[0]?.game ?? doc?.discipline;
  if (!game) return [];
  const roster = (
    await ctx.db
      .query("stints")
      .withIndex("by_doc_teamId", (q) => q.eq("doc.teamId", team))
      .take(150)
  )
    .map((r) => r.doc)
    .filter((s) => !s.to);

  const resolve = await playersNamed(ctx, rows, roster, game);
  const played: Played[] = [];
  const dated: Dated[] = [];
  const pages = new Map<string, string>();
  for (const row of rows) {
    if (row.src !== "leaguepedia")
      for (const p of row.played ?? []) {
        const pairs = p.who.flatMap((w, i) => {
          const id = resolve(w);
          return id ? [[id, p.roles?.[i] ?? ""] as const] : [];
        });
        if (!pairs.length) continue;
        played.push({
          from: p.from,
          to: p.to,
          who: pairs.map(([id]) => id),
          roles: pairs.map(([, role]) => role),
          src: row.src,
          ...(row.minor && { minor: true }),
        });
      }
    for (const d of row.dated ?? []) {
      const player = resolve(d.who);
      if (!player) continue;
      const { page, ...rest } = d;
      dated.push({ ...rest, player, src: "leaguepedia" });
      if (page) pages.set(player, page);
    }
  }
  // The wiki's page of each player it names, for their career (`careers`).
  for (const [player, page] of pages) await setDigest(ctx, `${PAGE}${player}`, page);
  // Since when a player is in the team, where an earlier job dated it: a join by the wiki for
  // League, a first day played in Valve's files for Counter-Strike. Rows written before
  // `fromBy` are told apart by their game.
  const legacy = game === "lol" ? "leaguepedia" : game === "cs2" ? "valve" : undefined;
  const current: Current[] = roster.map((s) => {
    const by = s.fromBy ?? legacy;
    return { player: s.playerId, role: s.role, ...(s.from && by && { since: s.from, by }) };
  });

  const fresh = mergeTenures({ team, game, played, dated, current, today });
  const before = await ctx.db
    .query("tenures")
    .withIndex("by_team_and_from", (q) => q.eq("team", team))
    .take(2000);
  const old = new Map(before.map((r) => [r.id, r]));
  const keep = new Set(fresh.map((t) => t.id));
  const recent = isoDay(Date.parse(`${today}T00:00:00Z`) - FRESH_DAYS * DAY);
  const news: Move[] = [];
  for (const t of fresh) {
    const was = old.get(t.id);
    if (!was) await ctx.db.insert("tenures", t);
    else if (!sameShape(bare(was), t)) await ctx.db.replace("tenures", was._id, t);
    const base = { team, player: t.player, game, role: t.role };
    // A join a source dates, or a first day played that is not merely the first line-up Kiming
    // has of the team. Stretches written before `first` kept the first day played in `from`.
    const join =
      t.from && t.fromBy
        ? { date: t.from, by: t.fromBy, was: was?.from }
        : t.first && t.firstBy && !t.firstEdge
          ? { date: t.first, by: t.firstBy, was: was?.first ?? was?.from }
          : undefined;
    if (join && join.date >= recent && join.date <= today && join.was !== join.date)
      news.push({ id: `${t.id}|join`, kind: "join", date: join.date, by: join.by, ...base });
    if (t.to && isDated(t.toBy) && t.to >= recent && t.to <= today && !was?.to)
      news.push({ id: `${t.id}|leave`, kind: "leave", date: t.to, by: t.toBy!, ...base });
  }
  for (const row of before) if (!keep.has(row.id)) await ctx.db.delete("tenures", row._id);
  return news;
}
