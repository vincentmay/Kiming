import { type Infer, v } from "convex/values";
import type { Doc } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import { fingerprint } from "../digests";
import { Reader } from "./reader";
import type { Kind } from "./switches";
import { bodyOf, isBoard, type Item, type MatchRow } from "./words";

/** No account hears more than this many alerts in one minute; the rest are left out. */
const PER_MINUTE = 3;

/** How long a push service keeps an alert for a device that is off: no use once it is stale. */
export const TTL: Record<Kind, number> = {
  soon: 15 * 60,
  live: 60 * 60,
  result: 6 * 60 * 60,
  moves: 12 * 60 * 60,
};

const device = v.object({
  id: v.id("devices"),
  endpoint: v.string(),
  p256dh: v.string(),
  auth: v.string(),
});

export const message = v.object({
  devices: v.array(device),
  title: v.string(),
  body: v.string(),
  path: v.string(),
  tag: v.string(),
  ttl: v.number(),
});

export type Message = Infer<typeof message>;

/** A device as the push service is told of it. */
export const deviceOf = (row: Doc<"devices">): Infer<typeof device> => ({
  id: row._id,
  endpoint: row.endpoint,
  p256dh: row.p256dh,
  auth: row.auth,
});

/**
 * What a notification replaces on the phone: the one with the same tag. It is also the push
 * service's topic, which allows only letters, digits, - and _.
 */
export const tagOf = (unit: string) => `k${fingerprint(unit).replace(/\./g, "")}`;

/** Marks an alert as sent to an account; false where it already was, so that none goes out twice. */
export async function firstTime(ctx: MutationCtx, user: string, key: string, now: number) {
  const sent = await ctx.db
    .query("alerts")
    .withIndex("by_user_and_key", (q) => q.eq("user", user).eq("key", key))
    .first();
  if (!sent) await ctx.db.insert("alerts", { user, key, at: now });
  return !sent;
}

/** One alert due to one account: a kind, and the matches it is about. */
export interface Due {
  user: string;
  kind: Kind;
  row: MatchRow;
  players: Set<string>;
}

/**
 * The alerts due, as messages: per account, the matches of one round and one kind make one
 * message, and none goes out that went out before.
 */
export async function compose(
  ctx: MutationCtx,
  reader: Reader,
  dues: Due[],
  now: number,
): Promise<Message[]> {
  const groups = new Map<string, { user: string; kind: Kind; items: Item[]; board: boolean }>();
  for (const due of dues) {
    const { doc } = due.row;
    const event = await reader.tournament(doc.tournamentId);
    const board = isBoard(due.row, event);
    const key = `${due.user}\n${due.kind}\n${doc.tournamentId}\n${doc.roundId || doc.stageId}`;
    const group = groups.get(key) ?? { user: due.user, kind: due.kind, items: [], board };
    group.items.push({ row: due.row, players: due.players });
    groups.set(key, group);
  }

  const messages: Message[] = [];
  const count = new Map<string, number>();
  // Boards of followed players first, so that they are the ones named.
  const ordered = [...groups.values()].sort(
    (a, b) =>
      Number(b.items.some((i) => i.players.size)) - Number(a.items.some((i) => i.players.size)),
  );
  for (const { user, kind, items, board } of ordered) {
    const { tournamentId, stageId, roundId } = items[0]!.row.doc;
    // A round of chess is announced once; any other match, and any result, once each.
    const round = `${tournamentId}/${roundId || stageId}`;
    const unitOf = (row: MatchRow) => (board && kind !== "result" ? round : row.key);
    const fresh: Item[] = [];
    const checked = new Map<string, boolean>();
    for (const item of items) {
      const key = `${unitOf(item.row)}:${kind}`;
      if (!checked.has(key)) checked.set(key, await firstTime(ctx, user, key, now));
      if (checked.get(key)) fresh.push(item);
    }
    if (!fresh.length) continue;
    // Left out past the ceiling: marked as sent all the same, so that it does not come later.
    const n = (count.get(user) ?? 0) + 1;
    count.set(user, n);
    if (n > PER_MINUTE) continue;
    fresh.sort((a, b) => b.players.size - a.players.size || a.row.at - b.row.at);
    const lead = fresh[0]!.row;
    const event = await reader.tournament(tournamentId);
    const game = event ? ((await reader.disciplines()).get(event.discipline) ?? "") : "";
    const devices = await reader.devices(user);
    // One match, or one round, keeps one notification on the phone: "is live" replaces
    // "starts in 15 min" there.
    const unit = fresh.length > 1 || board ? unitOf(lead) : lead.key;
    messages.push({
      devices: devices.map(deviceOf),
      title: [game, event?.short].filter(Boolean).join(" · ") || "Kiming",
      body: await bodyOf(reader, kind, fresh, now),
      path: `/match/${encodeURIComponent(lead.key)}`,
      tag: tagOf(fresh.length > 1 ? round : unit),
      ttl: TTL[kind],
    });
  }
  return messages;
}
