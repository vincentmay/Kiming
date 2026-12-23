import { keepsBack } from "@bearing/domain/veil";
import type { Doc } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import { rowOf } from "../rows";
import { markOf, marksOf } from "../store/marks";
import { defaultsOf, groupOf, type Switches } from "./switches";

/** A match to choose by, in short, and whole for the words of an alert. */
export type Fixture = Doc<"fixtures">;

/** One match asked for on its page: as it begins, and once it is over. */
const ASKED: Switches = { soon: false, live: true, result: true };

/** A ceiling on the followers of one thing, read when an alert is due. */
const FOLLOWERS = 1000;

/** The devices one account can switch on; the oldest goes when another is added. */
export const DEVICES = 10;

// ---------------------------------------------------------------------------------------------
// Who hears about a match

/** What one account hears about one match: its switches put together, and the players it follows there. */
interface Listener {
  switches: Switches;
  players: Set<string>;
}

/**
 * The reads of one run of the job, each made once: the followers of a thing, a team or an
 * event, a team's players, an account's defaults and devices.
 */
export class Reader {
  private memo = new Map<string, Promise<unknown>>();
  constructor(private ctx: MutationCtx) {}

  private once<T>(key: string, read: () => Promise<T>): Promise<T> {
    if (!this.memo.has(key)) this.memo.set(key, read());
    return this.memo.get(key) as Promise<T>;
  }

  followers(kind: Doc<"follows">["kind"], target: string) {
    return this.once(`f:${kind}:${target}`, () =>
      this.ctx.db
        .query("follows")
        .withIndex("by_kind_and_target", (q) => q.eq("kind", kind).eq("target", target))
        .take(FOLLOWERS),
    );
  }

  competitor(id: string) {
    return this.once(`c:${id}`, async () => {
      const row = await rowOf(this.ctx, "competitors", id);
      return row?.doc ?? null;
    });
  }

  tournament(id: string) {
    return this.once(`t:${id}`, async () => {
      const row = await rowOf(this.ctx, "tournaments", id);
      return row?.doc ?? null;
    });
  }

  /** The players on a team now. */
  roster(teamId: string) {
    return this.once(`r:${teamId}`, async () => {
      const stints = await this.ctx.db
        .query("stints")
        .withIndex("by_doc_teamId", (q) => q.eq("doc.teamId", teamId))
        .take(60);
      return stints.filter((s) => !s.doc.to).map((s) => s.doc.playerId);
    });
  }

  /** The games' names, by id: five rows. */
  disciplines() {
    return this.once("d", async () => {
      const rows = await this.ctx.db.query("disciplines").take(20);
      return new Map(rows.map((r) => [r.doc.id as string, r.doc.name]));
    });
  }

  defaults(user: string) {
    return this.once(`a:${user}`, () => defaultsOf(this.ctx, user));
  }

  /** The accounts that asked for this one match. */
  asked(key: string) {
    return this.once(`n:${key}`, () =>
      this.ctx.db
        .query("matchNotify")
        .withIndex("by_key", (q) => q.eq("key", key))
        .take(FOLLOWERS),
    );
  }

  devices(user: string) {
    return this.once(`v:${user}`, () =>
      this.ctx.db
        .query("devices")
        .withIndex("by_user", (q) => q.eq("user", user))
        .take(DEVICES),
    );
  }

  /** What an account keeps to watch later. */
  marks(user: string) {
    return this.once(`w:${user}`, async () => (await marksOf(this.ctx, user)).map(markOf));
  }

  /**
   * Whether an account keeps this match's result to watch later: the match is marked, or its
   * team, player or event. Asked only of a result about to be sent, and one read of the
   * account's few marks answers it for the whole run.
   */
  async keeps(user: string, row: Fixture): Promise<boolean> {
    return keepsBack(await this.marks(user), { ...row, id: row.key });
  }

  /**
   * Every account with a device that follows what a match touches, the way the app reads a
   * follow (`Atlas.touches`): a side, the organisation of a team, a player on a team, the
   * event; and every account that asked for this match. Not a game: that is interest only.
   */
  async listeners(row: Fixture): Promise<Map<string, Listener>> {
    const reached: { user: string; switches: () => Promise<Switches>; player?: string }[] = [];
    const add = (rows: Doc<"follows">[], player?: string) => {
      for (const f of rows) {
        const group = groupOf(f.kind);
        if (!group) continue;
        reached.push({
          user: f.user,
          switches: async () => f.alerts ?? (await this.defaults(f.user))[group],
          player,
        });
      }
    };
    for (const side of row.sides) {
      const id = side.competitorId;
      if (!id) continue;
      const c = await this.competitor(id);
      if (c?.kind !== "team") add(await this.followers("player", id), id);
      if (c?.kind === "player") continue;
      add(await this.followers("team", id));
      if (c?.orgId) add(await this.followers("organization", c.orgId));
      for (const player of await this.roster(id)) add(await this.followers("player", player));
    }
    add(await this.followers("tournament", row.tournamentId));
    for (const r of await this.asked(row.key))
      reached.push({ user: r.user, switches: async () => ASKED });

    const out = new Map<string, Listener>();
    for (const { user, switches, player } of reached) {
      if (!(await this.devices(user)).length) continue;
      const s = await switches();
      const was = out.get(user);
      const l: Listener = was ?? {
        switches: { soon: false, live: false, result: false },
        players: new Set(),
      };
      l.switches = {
        soon: l.switches.soon || s.soon,
        live: l.switches.live || s.live,
        result: l.switches.result || s.result,
      };
      if (player) l.players.add(player);
      out.set(user, l);
    }
    // An account that hides scores hears no result, whatever asked for one; nor one whose
    // choice is not known yet.
    for (const [user, l] of out)
      if (l.switches.result && (await this.defaults(user)).hide !== false)
        l.switches.result = false;
    return out;
  }
}
