import { internal } from "../../_generated/api";
import type { MutationCtx } from "../../_generated/server";
import { deviceOf, firstTime, type Message, tagOf, TTL } from "./messages";
import { vapidKeys } from "./push";
import { Reader } from "./reader";

/**
 * Roster moves, from the daily roster job (`rosters.derive`), never from the job of the minute:
 * "Faker joined T1" to whoever follows the team, its organisation or the player, with roster
 * alerts on (they are, unless switched off). One alert per account per move.
 */
export async function alertMoves(
  ctx: MutationCtx,
  moves: { id: string; kind: "join" | "leave"; team: string; player: string }[],
): Promise<void> {
  if (!vapidKeys()) return;
  if (!(await ctx.db.query("devices").first())) return;
  const reader = new Reader(ctx);
  const messages: Message[] = [];
  const now = Date.now();
  for (const move of moves.slice(0, 100)) {
    const team = await reader.competitor(move.team);
    const player = await reader.competitor(move.player);
    if (team?.kind !== "team" || player?.kind !== "player") continue;
    const reached = [
      ...(await reader.followers("team", team.id)),
      ...(await reader.followers("player", player.id)),
      ...(team.orgId ? await reader.followers("organization", team.orgId) : []),
    ];
    const users = new Set<string>();
    for (const f of reached) {
      const switches = f.alerts ?? (await reader.defaults(f.user)).people;
      if (switches.moves) users.add(f.user);
    }
    const game = (await reader.disciplines()).get(team.discipline) ?? "";
    for (const user of users) {
      const devices = await reader.devices(user);
      if (!devices.length) continue;
      const key = `move:${move.id}`;
      if (!(await firstTime(ctx, user, key, now))) continue;
      messages.push({
        devices: devices.map(deviceOf),
        title: [game, team.name].filter(Boolean).join(" · "),
        body: `${player.handle} ${move.kind === "join" ? "joined" : "left"} ${team.name}`,
        path: `/team/${encodeURIComponent(team.id)}`,
        tag: tagOf(key),
        ttl: TTL.moves,
      });
    }
  }
  if (messages.length) await ctx.scheduler.runAfter(0, internal.alerts.deliver, { messages });
}
