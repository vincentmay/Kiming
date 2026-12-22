import { keepsBack } from "@bearing/domain/veil";
import { ConvexError, type Infer, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import {
  type MutationCtx,
  type QueryCtx,
  internalAction,
  internalMutation,
  mutation,
  query,
} from "./_generated/server";
import { caller, signedIn } from "./follows";
import { fingerprint } from "./ingest";
import { alertSwitches, follow } from "./validators";
import { markOf, marksOf } from "./watchLater";
import { type VapidKeys, pushRequest } from "./webpush";

/**
 * Alerts: a push message to the devices of whoever follows a match's team, player or event, or
 * asked for that one match on its page, when the match is about to begin, as it begins, and once
 * it is over. Each follow has its own switches; without them the account's defaults for its
 * kind count (`PEOPLE`, `EVENTS`). A game followed is interest, not news: it sends nothing. A
 * result is never sent while the account hides scores, nor one it keeps to watch later
 * (`watchLater.ts`).
 *
 * Once a minute `tick` looks at the matches about to begin or just begun, by the time they are
 * scheduled, and at the few that someone is waiting on. It asks who follows a match only once
 * per kind of alert, sends one alert per account per match per kind, and makes one of all the
 * boards of a round of chess, which begin together. Without KIMING_VAPID_* nothing at all is
 * done, and the screens do not offer the switch.
 */

type Switches = Infer<typeof alertSwitches>;
type Kind = keyof Switches;
/** A match to choose by, in short, and whole for the words of an alert. */
type Fixture = Doc<"fixtures">;
type MatchRow = Doc<"matches">;

/**
 * What following a team, a player or an organisation sends until the account says otherwise:
 * everything about them, one alert as each match begins, its result, and who joins or leaves.
 * "Starts soon" would be a second alert for the same match, so it is asked for.
 */
export const PEOPLE: Switches = { soon: false, live: true, result: true, moves: true };
/** An event has many matches: each is said as it begins, and nothing more unless asked for. */
export const EVENTS: Switches = { soon: false, live: true, result: false, moves: false };
/** One match asked for on its page: as it begins, and once it is over. */
const ASKED: Switches = { soon: false, live: true, result: true };
/** The shape of `alertDefaults` rows this code writes; older rows are read as the defaults. */
const VERSION = 2;
/** The matches one account can ask for at a time, beside what it follows. */
const ASK_LIMIT = 100;

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** How long before its time a match is announced. */
const SOON = 15 * MINUTE;
/**
 * How long after its time a match is still looked at by its time: a round of chess whose
 * pairings come out only as it begins is found here, and so is a match that begins late.
 */
const LATE = 10 * MINUTE;
/** More matches than begin in any quarter of an hour. */
const WINDOW_LIMIT = 600;
/** A match someone waits on to begin or to end, for at most this long after its time. */
const GIVE_UP = 12 * 60 * MINUTE;
/** A match under way whose result someone waits for is looked at this often. */
const RESULT_EVERY = 5 * MINUTE;
const WAITING_LIMIT = 100;
/** A ceiling on the followers of one thing, read when an alert is due. */
const FOLLOWERS = 1000;
/** The devices one account can switch on; the oldest goes when another is added. */
const DEVICES = 10;
/** No account hears more than this many alerts in one minute; the rest are left out. */
const PER_MINUTE = 3;
/** How long sent alerts are remembered, so that none is sent twice. */
const KEEP_SENT = 3 * DAY;
const KEEP_MARKS = 2 * DAY;
/** How long a push service keeps an alert for a device that is off: no use once it is stale. */
const TTL: Record<Kind, number> = {
  soon: 15 * 60,
  live: 60 * 60,
  result: 6 * 60 * 60,
  moves: 12 * 60 * 60,
};

/** The keys from the deployment's environment, or null when alerts are not set up. */
function vapidKeys(): VapidKeys | null {
  const publicKey = process.env.KIMING_VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.KIMING_VAPID_PRIVATE_KEY?.trim();
  if (!publicKey || !privateKey) return null;
  // Apple wants a way to reach whoever sends; the site's address is one.
  const subject = process.env.KIMING_VAPID_SUBJECT?.trim() || "https://kiming.vincentmay.com";
  return { publicKey, privateKey, subject };
}

/**
 * An account's defaults: for teams, players and organisations; for events; and whether it hides
 * scores. `hide` is null until one of its devices has said: Hide scores is chosen on a device,
 * and a result is held back until the account's choice is known.
 */
interface Defaults {
  people: Switches;
  events: Switches;
  hide: boolean | null;
}

const switchesOf = (s: Switches): Switches => ({
  soon: s.soon,
  live: s.live,
  result: s.result,
  moves: s.moves ?? false,
});

async function defaultsRow(ctx: QueryCtx | MutationCtx, user: string) {
  return ctx.db
    .query("alertDefaults")
    .withIndex("by_user", (q) => q.eq("user", user))
    .first();
}

async function defaultsOf(ctx: QueryCtx | MutationCtx, user: string): Promise<Defaults> {
  const row = await defaultsRow(ctx, user);
  if (!row) return { people: PEOPLE, events: EVENTS, hide: null };
  if (row.v !== VERSION) {
    // Saved before teams and events had defaults of their own: one set for every follow. Its
    // "starts soon" and "live" were chosen and still hold; result and moves are the new ones.
    const kept = { soon: row.soon, live: row.live };
    return { people: { ...PEOPLE, ...kept }, events: { ...EVENTS, ...kept }, hide: null };
  }
  return {
    people: switchesOf(row),
    events: row.events ? { ...switchesOf(row.events), moves: false } : EVENTS,
    hide: row.hide ?? null,
  };
}

/** Which defaults a follow of this kind takes; none for a game, which sends nothing. */
function groupOf(kind: Doc<"follows">["kind"]): "people" | "events" | null {
  return kind === "discipline" ? null : kind === "tournament" ? "events" : "people";
}

async function saveDefaults(ctx: MutationCtx, user: string, d: Defaults): Promise<void> {
  const fields = {
    ...switchesOf(d.people),
    events: switchesOf(d.events),
    hide: d.hide ?? undefined,
    v: VERSION,
  };
  const row = await defaultsRow(ctx, user);
  if (row) await ctx.db.patch("alertDefaults", row._id, fields);
  else await ctx.db.insert("alertDefaults", { user, ...fields });
}

// ---------------------------------------------------------------------------------------------
// The account's side

const own = v.object({ kind: follow.fields.kind, id: v.string(), ...alertSwitches.fields });

/**
 * Whether this deployment sends alerts at all: for the screens of someone not signed in, which
 * show what an account would unlock only where it would.
 */
export const offered = query({
  args: {},
  returns: v.boolean(),
  handler: async () => vapidKeys() !== null,
});

/**
 * What the screens need: the key a device subscribes with, the account's defaults, the follows
 * that have switches of their own, and the matches asked for one by one. Null when alerts are
 * not set up or nobody is signed in.
 */
export const setup = query({
  args: {},
  returns: v.union(
    v.null(),
    v.object({
      publicKey: v.string(),
      defaults: v.object({
        people: alertSwitches,
        events: alertSwitches,
        hide: v.union(v.boolean(), v.null()),
      }),
      follows: v.array(own),
      matches: v.array(v.string()),
    }),
  ),
  handler: async (ctx) => {
    const keys = vapidKeys();
    const user = await caller(ctx);
    if (!keys || !user) return null;
    const rows = await ctx.db
      .query("follows")
      .withIndex("by_user", (q) => q.eq("user", user))
      .take(500);
    const asked = await ctx.db
      .query("matchNotify")
      .withIndex("by_user", (q) => q.eq("user", user))
      .take(ASK_LIMIT);
    return {
      publicKey: keys.publicKey,
      defaults: await defaultsOf(ctx, user),
      follows: rows.flatMap((r) =>
        r.alerts && groupOf(r.kind) ? [{ kind: r.kind, id: r.target, ...r.alerts }] : [],
      ),
      matches: asked.map((r) => r.key),
    };
  },
});

/**
 * Whether this device, by its endpoint, gets the caller's alerts. A browser may still hold a
 * subscription that the server has forgotten, or that another account made here.
 */
export const device = query({
  args: { endpoint: v.string() },
  returns: v.boolean(),
  handler: async (ctx, { endpoint }) => {
    const user = await caller(ctx);
    if (!user) return false;
    const row = await ctx.db
      .query("devices")
      .withIndex("by_endpoint", (q) => q.eq("endpoint", endpoint))
      .first();
    return row?.user === user;
  },
});

const ENDPOINT = /^https:\/\/[^\s/]+\/\S{1,2000}$/;
const KEY = /^[A-Za-z0-9_-]{16,200}$/;

/** This device gets the caller's alerts from now on. A device belongs to one account at a time. */
export const subscribe = mutation({
  args: { endpoint: v.string(), p256dh: v.string(), auth: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const user = await signedIn(ctx);
    if (!ENDPOINT.test(args.endpoint) || !KEY.test(args.p256dh) || !KEY.test(args.auth))
      throw new ConvexError("This device cannot take alerts.");
    const same = await ctx.db
      .query("devices")
      .withIndex("by_endpoint", (q) => q.eq("endpoint", args.endpoint))
      .take(10);
    for (const row of same) await ctx.db.delete("devices", row._id);
    // The index keeps them in the order they were made: the oldest go first.
    const mine = await ctx.db
      .query("devices")
      .withIndex("by_user", (q) => q.eq("user", user))
      .take(DEVICES + 5);
    for (const row of mine.slice(0, Math.max(0, mine.length - DEVICES + 1)))
      await ctx.db.delete("devices", row._id);
    await ctx.db.insert("devices", { user, ...args, createdAt: Date.now() });
    return null;
  },
});

/** This device gets no more of the caller's alerts. */
export const unsubscribe = mutation({
  args: { endpoint: v.string() },
  returns: v.null(),
  handler: async (ctx, { endpoint }) => {
    const user = await signedIn(ctx);
    const rows = await ctx.db
      .query("devices")
      .withIndex("by_endpoint", (q) => q.eq("endpoint", endpoint))
      .take(10);
    for (const row of rows) if (row.user === user) await ctx.db.delete("devices", row._id);
    return null;
  },
});

/**
 * The switches of every follow of one kind that has none of its own: teams, players and
 * organisations (`people`), or events.
 */
export const setDefaults = mutation({
  args: { group: v.union(v.literal("people"), v.literal("events")), switches: alertSwitches },
  returns: v.null(),
  handler: async (ctx, { group, switches }) => {
    const user = await signedIn(ctx);
    const d = await defaultsOf(ctx, user);
    await saveDefaults(ctx, user, { ...d, [group]: switches });
    return null;
  },
});

/** Whether the account hides scores: then no result is sent, whatever the switches say. */
export const setHide = mutation({
  args: { hide: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { hide }) => {
    const user = await signedIn(ctx);
    const d = await defaultsOf(ctx, user);
    if (d.hide !== hide) await saveDefaults(ctx, user, { ...d, hide });
    return null;
  },
});

/**
 * One match to hear about, or no longer: "Notify me" on its page, for a match of a game the
 * account only takes an interest in. Said as it begins, and its result.
 */
export const setNotify = mutation({
  args: { match: v.string(), on: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { match, on }) => {
    const user = await signedIn(ctx);
    const mine = await ctx.db
      .query("matchNotify")
      .withIndex("by_user", (q) => q.eq("user", user))
      .take(ASK_LIMIT + 5);
    const had = mine.filter((r) => r.key === match);
    if (!on) {
      for (const r of had) await ctx.db.delete("matchNotify", r._id);
      return null;
    }
    if (had.length) return null;
    const row = await ctx.db
      .query("matches")
      .withIndex("by_key", (q) => q.eq("key", match))
      .first();
    if (!row) throw new ConvexError("This match could not be found.");
    if (row.doc.status === "finished") throw new ConvexError("This match is over.");
    const now = Date.now();
    // Too many: the asks for matches whose time has passed go first, then the oldest asks
    // (the index keeps them in the order they were made).
    const order = [...mine].sort((a, b) => Number(a.at >= now) - Number(b.at >= now));
    for (const r of order.slice(0, Math.max(0, mine.length - ASK_LIMIT + 1)))
      await ctx.db.delete("matchNotify", r._id);
    await ctx.db.insert("matchNotify", { user, key: match, at: row.at });
    // A match already under way, or late, is outside the job's window: it is looked at again
    // from now on, for what is still to come. One that has not begun is found by its time.
    const mark = await ctx.db
      .query("alertMatches")
      .withIndex("by_key", (q) => q.eq("key", match))
      .first();
    if (mark) {
      if (mark.next === undefined && !mark.result)
        await ctx.db.patch("alertMatches", mark._id, { next: now });
    } else if (row.doc.status === "live" || row.at < now) {
      const live = row.doc.status === "live";
      // Asked on its page while it is live: that it is live is known; its result is to come.
      await ctx.db.insert("alertMatches", {
        key: match,
        at: row.at,
        soon: true,
        live,
        result: false,
        next: now,
      });
    }
    return null;
  },
});

/** The switches of one follow. */
export const setFollow = mutation({
  args: { follow, switches: alertSwitches },
  returns: v.null(),
  handler: async (ctx, args) => {
    const user = await signedIn(ctx);
    const row = await ctx.db
      .query("follows")
      .withIndex("by_user_and_kind_and_target", (q) =>
        q.eq("user", user).eq("kind", args.follow.kind).eq("target", args.follow.id),
      )
      .first();
    if (!row) throw new ConvexError("Follow it first, then choose its alerts.");
    if (!groupOf(row.kind)) throw new ConvexError("A game sends no alerts.");
    await ctx.db.patch("follows", row._id, { alerts: args.switches });
    return null;
  },
});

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
class Reader {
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
      const row = await this.ctx.db
        .query("competitors")
        .withIndex("by_key", (q) => q.eq("key", id))
        .first();
      return row?.doc ?? null;
    });
  }

  tournament(id: string) {
    return this.once(`t:${id}`, async () => {
      const row = await this.ctx.db
        .query("tournaments")
        .withIndex("by_key", (q) => q.eq("key", id))
        .first();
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

// ---------------------------------------------------------------------------------------------
// The words

type Event = Doc<"tournaments">["doc"];

/** A game of chess between two players: its round is announced as one, and white is named first. */
function isBoard(row: MatchRow, event: Event | null): boolean {
  return event?.discipline === "chess" && row.doc.sides.length === 2 && row.doc.games.length <= 1;
}

function roundName(row: MatchRow, event: Event | null): string | undefined {
  const stage = event?.stages.find((s) => s.id === row.doc.stageId);
  return stage?.rounds.find((r) => r.id === row.doc.roundId)?.name;
}

/** Points as chess writes them: ½ for a half. */
function points(n: number): string {
  const whole = Math.floor(n);
  return n === whole ? String(n) : whole ? `${whole}½` : "½";
}

/** Series score per side: games won, or points where a game gives them, ½ each for a draw. */
function scoreOf(row: MatchRow): number[] {
  const score = row.doc.sides.map(() => 0);
  for (const g of row.doc.games) {
    if (g.status !== "finished" || g.winner === undefined) continue;
    if (g.points) for (let i = 0; i < score.length; i++) score[i]! += g.points[i] ?? 0;
    else if (g.winner === "draw") for (let i = 0; i < score.length; i++) score[i]! += 0.5;
    else score[g.winner]! += 1;
  }
  return score;
}

interface Item {
  row: MatchRow;
  players: Set<string>;
}

/** The line under the title, for one account: one match, or several of one round at once. */
async function bodyOf(reader: Reader, kind: Kind, items: Item[], now: number): Promise<string> {
  const first = items[0]!.row;
  const event = await reader.tournament(first.doc.tournamentId);
  const name = async (row: MatchRow, i: number) => {
    const side = row.doc.sides[i];
    const c = side?.competitorId ? await reader.competitor(side.competitorId) : null;
    return c ? (c.kind === "team" ? c.name : c.handle) : (side?.placeholder ?? "To be decided");
  };
  const minutes = Math.max(1, Math.ceil((first.at - now) / MINUTE));
  const round = roundName(first, event);

  if (isBoard(first, event)) {
    const one = async (row: MatchRow) => {
      const white = row.doc.games[0]?.firstSide ?? 0;
      const w = await name(row, white);
      const b = await name(row, 1 - white);
      const r = roundName(row, event) ?? "The round";
      if (kind === "soon") return `${r} starts in ${minutes} min: ${w} has white against ${b}`;
      if (kind === "live") return `${r} is live: ${w} has white against ${b}`;
      const won = row.doc.games[0]?.winner;
      const said = won === "draw" ? "½–½" : won === white ? "1–0" : won === undefined ? "" : "0–1";
      return said ? `${r} is over: ${w} ${said} ${b}` : `${r} is over: ${w} against ${b}`;
    };
    // The boards of players the account follows say more than the rest of the round.
    const theirs = items.filter((i) => i.players.size);
    if (theirs.length === 1) return one(theirs[0]!.row);
    if (items.length === 1) return one(first);
    const r = round ?? "The round";
    const count = theirs.length ? `${theirs.length} players you follow` : `${items.length} games`;
    if (kind === "soon") return `${r} starts in ${minutes} min · ${count}`;
    if (kind === "live") return `${r} is live · ${count}`;
    return `${r} · ${theirs.length || items.length} games are over`;
  }

  const one = async (row: MatchRow) => {
    if (row.doc.sides.length !== 2) {
      const what = roundName(row, event) ?? "A match";
      return kind === "soon"
        ? `${what} starts in ${minutes} min`
        : kind === "live"
          ? `${what} is live`
          : `${what} is over`;
    }
    const pair = `${await name(row, 0)} vs ${await name(row, 1)}`;
    if (kind === "soon") return `${pair} starts in ${minutes} min`;
    if (kind === "live") return `${pair} is live`;
    const [a = 0, b = 0] = scoreOf(row);
    return `${pair} ended ${points(a)}–${points(b)}`;
  };
  const head = await one(first);
  if (items.length === 1) return head;
  const more = items.length - 1;
  if (kind === "result") return `${head} · ${more} more ${more === 1 ? "result" : "results"}`;
  // "A vs B starts in 15 min" becomes "A vs B and 2 more start in 15 min".
  return head
    .replace(/ starts in /, ` and ${more} more start in `)
    .replace(/ is live$/, ` and ${more} more are live`);
}

// ---------------------------------------------------------------------------------------------
// The job

const message = v.object({
  devices: v.array(
    v.object({ id: v.id("devices"), endpoint: v.string(), p256dh: v.string(), auth: v.string() }),
  ),
  title: v.string(),
  body: v.string(),
  path: v.string(),
  tag: v.string(),
  ttl: v.number(),
});
type Message = Infer<typeof message>;

/** One alert due to one account: a kind, and the matches it is about. */
interface Due {
  user: string;
  kind: Kind;
  row: MatchRow;
  players: Set<string>;
}

/**
 * Once a minute, by hand or as part of `ingest.tick`, which runs it every minute so that no
 * cron of its own has to.
 */
export const tick = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => check(ctx),
});

/**
 * Whether an alert waits on a match beginning or ending, for which the live sources keep their
 * quick pace (`ingest.tick`). Only while alerts can be sent at all, and only for a mark that
 * `check` could still act on: one left behind once alerts were switched off (no device, no keys),
 * which nothing tends any more, would otherwise keep the sources quick for good.
 */
export async function alertAwaited(ctx: MutationCtx, now: number): Promise<boolean> {
  if (!vapidKeys()) return false;
  if (!(await ctx.db.query("devices").first())) return false;
  const mark = await ctx.db
    .query("alertMatches")
    .withIndex("by_next", (q) => q.gte("next", now - GIVE_UP - SOON))
    .first();
  return mark !== null;
}

const fixtureByKey = (ctx: QueryCtx, key: string) =>
  ctx.db
    .query("fixtures")
    .withIndex("by_key", (q) => q.eq("key", key))
    .first();

const matchByKey = (ctx: QueryCtx, key: string) =>
  ctx.db
    .query("matches")
    .withIndex("by_key", (q) => q.eq("key", key))
    .first();

/**
 * Which matches are about to begin, have begun or are over, and who wants to hear it. When no
 * device has alerts switched on this is one read of one row; when nothing is about to begin and
 * nobody waits on anything, a few empty ranges of indexes more.
 */
export async function check(ctx: MutationCtx): Promise<null> {
  if (!vapidKeys()) return null;
  if (!(await ctx.db.query("devices").first())) return null;
  const source = await ctx.db.query("source").first();
  // The sample's matches keep a clock of their own; alerts are for real ones.
  if (source?.kind !== "live" || source.loading) return null;
  const now = Date.now();
  const from = now - LATE;
  const to = now + SOON;

  // The matches of the next quarter of an hour, and those of the last ten minutes, begun or
  // not: apart, so that a large round of chess just begun leaves room for what comes next.
  const found = new Map<string, Fixture>();
  for (const [after, until] of [
    [now, to],
    [from, now],
  ] as const) {
    const rows = await ctx.db
      .query("fixtures")
      .withIndex("by_at", (q) => q.gte("at", after).lte("at", until))
      .take(WINDOW_LIMIT);
    for (const row of rows) found.set(row.key, row);
  }
  const marks = new Map<string, Doc<"alertMatches">>();
  const near = await ctx.db
    .query("alertMatches")
    .withIndex("by_at", (q) => q.gte("at", from).lte("at", to))
    .take(WINDOW_LIMIT);
  for (const mark of near) marks.set(mark.key, mark);
  // And the ones someone waits on, which may have been due long ago and begun late.
  const waiting = await ctx.db
    .query("alertMatches")
    .withIndex("by_next", (q) => q.gte("next", 0).lte("next", now))
    .take(WAITING_LIMIT);
  for (const mark of waiting) {
    marks.set(mark.key, mark);
    if (found.has(mark.key)) continue;
    const row = await fixtureByKey(ctx, mark.key);
    if (row) found.set(row.key, row);
    else await ctx.db.delete("alertMatches", mark._id);
  }

  const reader = new Reader(ctx);
  const dues: Due[] = [];
  for (const row of found.values()) {
    const mark =
      marks.get(row.key) ??
      (await ctx.db
        .query("alertMatches")
        .withIndex("by_key", (q) => q.eq("key", row.key))
        .first());
    const status = row.status;
    const over = now > row.at + GIVE_UP;
    const kinds: Kind[] = [];
    if (status === "scheduled" && row.at > now && !mark?.soon) kinds.push("soon");
    if (status === "live" && !mark?.live) kinds.push("live");
    if (status === "finished" && !mark?.result) kinds.push("result");
    if (mark && !kinds.length) {
      // Nothing new. A match under way whose result is awaited is looked at again later.
      if (mark.next === undefined || mark.next > now) continue;
      if (over) await ctx.db.patch("alertMatches", mark._id, { next: undefined });
      else if (status === "live") {
        await ctx.db.patch("alertMatches", mark._id, { next: now + RESULT_EVERY });
      }
      continue;
    }
    // First seen, or something new: who hears it, and what is still to be waited for.
    const listeners = await reader.listeners(row);
    const match = listeners.size && kinds.length ? await matchByKey(ctx, row.key) : null;
    for (const kind of match ? kinds : [])
      for (const [user, l] of listeners) {
        if (!l.switches[kind]) continue;
        // A result the account keeps to watch later is not sent.
        if (kind === "result" && (await reader.keeps(user, row))) continue;
        dues.push({ user, kind, row: match!, players: l.players });
      }
    const all = [...listeners.values()];
    const begun = status !== "scheduled";
    const next =
      status === "finished" || over
        ? undefined
        : !begun && all.some((l) => l.switches.live || l.switches.result)
          ? now
          : all.some((l) => l.switches.result)
            ? now + RESULT_EVERY
            : undefined;
    const fields = { at: row.at, soon: true, live: begun, result: status === "finished", next };
    if (mark) await ctx.db.patch("alertMatches", mark._id, fields);
    else await ctx.db.insert("alertMatches", { key: row.key, ...fields });
  }

  const messages = dues.length ? await compose(ctx, reader, dues, now) : [];
  if (messages.length) await ctx.scheduler.runAfter(0, internal.alerts.deliver, { messages });

  // What is old enough to be forgotten, a little at a time.
  for (const row of await ctx.db
    .query("alerts")
    .withIndex("by_at", (q) => q.lt("at", now - KEEP_SENT))
    .take(100))
    await ctx.db.delete("alerts", row._id);
  for (const row of await ctx.db
    .query("alertMatches")
    .withIndex("by_at", (q) => q.lt("at", now - KEEP_MARKS))
    .take(100))
    await ctx.db.delete("alertMatches", row._id);
  // An ask is forgotten once its match is over or gone; a match put back keeps its ask.
  for (const row of await ctx.db
    .query("matchNotify")
    .withIndex("by_at", (q) => q.lt("at", now - KEEP_MARKS))
    .take(100)) {
    const match = await fixtureByKey(ctx, row.key);
    if (match && match.status !== "finished" && match.at >= now - KEEP_MARKS)
      await ctx.db.patch("matchNotify", row._id, { at: match.at });
    else await ctx.db.delete("matchNotify", row._id);
  }
  return null;
}

/**
 * The alerts due, as messages: per account, the matches of one round and one kind make one
 * message, and none goes out that went out before.
 */
async function compose(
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
      if (!checked.has(key)) {
        const sent = await ctx.db
          .query("alerts")
          .withIndex("by_user_and_key", (q) => q.eq("user", user).eq("key", key))
          .first();
        checked.set(key, !sent);
        if (!sent) await ctx.db.insert("alerts", { user, key, at: now });
      }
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
    // "starts in 15 min" there. The tag is also the push service's topic, which allows only
    // letters, digits, - and _.
    const unit = fresh.length > 1 || board ? unitOf(lead) : lead.key;
    messages.push({
      devices: devices.map((d) => ({
        id: d._id,
        endpoint: d.endpoint,
        p256dh: d.p256dh,
        auth: d.auth,
      })),
      title: [game, event?.short].filter(Boolean).join(" · ") || "Kiming",
      body: await bodyOf(reader, kind, fresh, now),
      path: `/match/${encodeURIComponent(lead.key)}`,
      tag: `k${fingerprint(fresh.length > 1 ? round : unit).replace(/\./g, "")}`,
      ttl: TTL[kind],
    });
  }
  return messages;
}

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
      const sent = await ctx.db
        .query("alerts")
        .withIndex("by_user_and_key", (q) => q.eq("user", user).eq("key", key))
        .first();
      if (sent) continue;
      await ctx.db.insert("alerts", { user, key, at: now });
      messages.push({
        devices: devices.map((d) => ({
          id: d._id,
          endpoint: d.endpoint,
          p256dh: d.p256dh,
          auth: d.auth,
        })),
        title: [game, team.name].filter(Boolean).join(" · "),
        body: `${player.handle} ${move.kind === "join" ? "joined" : "left"} ${team.name}`,
        path: `/team/${encodeURIComponent(team.id)}`,
        tag: `k${fingerprint(key).replace(/\./g, "")}`,
        ttl: TTL.moves,
      });
    }
  }
  if (messages.length) await ctx.scheduler.runAfter(0, internal.alerts.deliver, { messages });
}

/** Devices whose push service no longer knows them: the browser was reset, or the app removed. */
export const forget = internalMutation({
  args: { ids: v.array(v.id("devices")) },
  returns: v.null(),
  handler: async (ctx, { ids }) => {
    for (const id of ids) if (await ctx.db.get("devices", id)) await ctx.db.delete("devices", id);
    return null;
  },
});

/**
 * Encrypts and sends each message to each of its devices. A device that the push service says
 * is gone (404, 410) is forgotten. Failures are counted, never written with their endpoint,
 * which is as good as a password to the device.
 */
export const deliver = internalAction({
  args: { messages: v.array(message) },
  returns: v.object({ sent: v.number(), gone: v.number(), failed: v.number() }),
  handler: async (ctx, { messages }) => {
    const keys = vapidKeys();
    if (!keys) return { sent: 0, gone: 0, failed: 0 };
    const gone: Message["devices"][number]["id"][] = [];
    const reasons: string[] = [];
    let sent = 0;
    await Promise.all(
      messages.flatMap(({ devices, title, body, path, tag, ttl }) => {
        const payload = JSON.stringify({ title, body, path, tag });
        return devices.map(async (device) => {
          try {
            const { url, init } = await pushRequest(device, payload, keys, {
              ttlSeconds: ttl,
              topic: tag,
            });
            const response = await fetch(url, init);
            if (response.status === 404 || response.status === 410) gone.push(device.id);
            else if (response.ok) sent++;
            else reasons.push(`HTTP ${response.status}`);
          } catch (error) {
            reasons.push(error instanceof Error ? error.name : "unknown");
          }
        });
      }),
    );
    if (gone.length) await ctx.runMutation(internal.alerts.forget, { ids: gone });
    if (reasons.length) console.warn(`alerts: ${reasons.length} not sent (${reasons.join(", ")})`);
    return { sent, gone: gone.length, failed: reasons.length };
  },
});
