import { type Infer, v } from "convex/values";
import { isMinor, searchTerms, type Tournament } from "@bearing/domain";
import { DAY, HOUR, isoDay } from "@bearing/domain/days";
import type {
  LichessBroadcast,
  LichessGame,
  LichessRound,
  LichessTour,
} from "@bearing/domain/lichess";
import { hostsPart } from "@bearing/domain/organizers";
import type { LiveGame } from "@bearing/domain/predict";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import {
  type ActionCtx,
  internalAction,
  internalMutation,
  internalQuery,
  type QueryCtx,
} from "./_generated/server";
import { droppedGames, settleDropped, withdraw } from "./lib/chess/dropped";
import { faceDue } from "./lib/chess/faces";
import { hand, noteNext, writtenGame } from "./lib/chess/hand";
import {
  fetchBroadcast,
  get,
  inTurn,
  keptOf,
  politely,
  Refused,
  standingsOf,
} from "./lib/chess/lichess";
import { fedOf, noteLive, ratingsOf } from "./lib/chess/live";
import { LONG, looked, toursToLook } from "./lib/chess/looks";
import {
  breadthPicks,
  type Listing,
  minorNext,
  minorPicks,
  minorRounds,
  TOURS,
} from "./lib/chess/picks";
import { gameIdOf, timeControlKept } from "./lib/chess/store";
import { BUSY, QUIET, takeTurn } from "./lib/chess/turn";
import { same, sameShape } from "./lib/compare";
import { digestOf, digestsUnder, readDigests, setDigest } from "./lib/digests";
import { noteMatch } from "./lib/ratings/forecasts";
import { rowOf } from "./lib/rows";
import { deleteShown, insertShown, patchShown } from "./lib/store/changes";
import { CHECKED_EVERY } from "./lib/store/events";
import { underWay } from "./lib/store/fixtures";
import { putHosted } from "./lib/store/hosted";
import { dueLooks } from "./lib/store/looks";
import { keepPicture, putTerms, unread, withPicture } from "./lib/store/players";
import { seasonPart } from "./lib/store/seasons";
import { competitor, match, tournament } from "./lib/validators";
import { pause } from "./lib/wait";

/**
 * The first real source: chess broadcasts from Lichess, which are open and free to use.
 *
 * It runs only when the deployment has been switched to live data (`sample:useLive`). Schedules
 * are refreshed every hour by a cron job. While a round is being played, `ingest.tick` has the
 * rounds in progress fetched again every thirty seconds: three requests, where it used to be
 * nine, which Lichess answered by turning Bearing away for minutes at a time.
 *
 * Lichess asks two things of whoever uses its API: one request at a time, and a full minute's
 * wait after a "too many requests". Both are kept for all of Bearing's chess jobs together by
 * `politely`: only one of them runs at any moment, and a refusal quiets them all.
 *
 * The store is what lists and scores are read from. A page showing a game that is being
 * played does not wait for it: the browser listens to Lichess's own stream of the round
 * (`src/data/chess-live.ts`), which carries each move as it is made.
 */

/** Take the turn to ask Lichess, unless it asked for quiet or another job has the turn. */
export const begin = internalMutation({
  args: { span: v.number() },
  returns: v.boolean(),
  handler: async (ctx, { span }) => await takeTurn(ctx, span),
});

/** How a match stands: from its short row, or, over for longer than those reach, from itself. */
async function statusOf(ctx: QueryCtx, id: string) {
  const row = await rowOf(ctx, "fixtures", id);
  if (row) return row.status;
  const match = await rowOf(ctx, "matches", id);
  return match?.doc.status;
}

/** Give the turn back; after a refusal nothing is asked for a little over a minute. */
export const end = internalMutation({
  args: { refused: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { refused }) => {
    await setDigest(ctx, BUSY, "0");
    if (!refused) return null;
    // Turned away again soon after the last pause: Lichess is still counting, so the pause
    // doubles, up to five minutes. Otherwise a little over the minute it asks for.
    const now = Date.now();
    const [until = 0, span = 0] = ((await digestOf(ctx, QUIET)) ?? "0").split(":").map(Number);
    // At most five minutes: games being played are what the pause holds back.
    const next = now - until < 5 * 60_000 && span ? Math.min(span * 2, 5 * 60_000) : 70_000;
    await setDigest(ctx, QUIET, `${now + next}:${next}`);
    return null;
  },
});

interface Top {
  active?: { tour: LichessTour }[];
  upcoming?: { tour: LichessTour }[];
}

/** Writes the records of games that are over, those that are new or say something else. */
export const keepRecords = internalMutation({
  args: { records: v.array(writtenGame) },
  returns: v.null(),
  handler: async (ctx, { records }) => {
    for (const record of records) {
      const row = await rowOf(ctx, "records", record.key);
      if (!row) await ctx.db.insert("records", record);
      else if (
        !same([row.moves, row.evals, row.clocks], [record.moves, record.evals, record.clocks])
      )
        await ctx.db.replace("records", row._id, record);
    }
    return null;
  },
});

/** Every hour: the leading broadcasts, their rounds and the games of the rounds that matter now. */
export const sync = internalAction({
  args: {},
  handler: async (ctx) => {
    await politely(
      ctx,
      async () => {
        if (!(await ctx.runQuery(internal.ingest.enabled, {}))) return;
        const top = await get<Top>("/top?page=1");
        const tours = [...(top?.active ?? []), ...(top?.upcoming ?? [])]
          .map((entry) => entry.tour)
          .filter((tour) => (tour.tier ?? 0) >= 4)
          // The top of the game first; the tier below it only fills what room is left.
          .sort((a, b) => (b.tier ?? 0) - (a.tier ?? 0))
          .slice(0, TOURS);
        const parts = new Map<string, string>();
        const looks: { key: string; from: number }[] = await ctx.runQuery(internal.looks.list, {
          prefix: "lichess-",
        });
        const due = new Map(looks.map((row) => [row.key, row.from]));
        const gathered: Record<string, string> = await readDigests(ctx, "series");
        for (const tour of tours) {
          const broadcast = await fetchBroadcast(tour.id, false, (rounds) => keptOf(ctx, rounds));
          if (!broadcast) continue;
          const { play, turned } = await hand(ctx, broadcast);
          await noteNext(ctx, broadcast, due.get(`lichess-${tour.id}`));
          // Found to be played as matches: its earlier rounds, read before that was known,
          // are read once more, so that every match has all its games. Found to be played in
          // rounds after all (a round that began on the names of the round before): its rounds
          // are read once more, each as its own round again.
          const gather = gathered[`series:${tour.id}`];
          if (turned || gather === "due" || (play !== "games" && !gather)) {
            const all = await fetchBroadcast(tour.id, true);
            if (all) {
              // Every match handed over again: one laid out anew (rounds to matches, or back) lost
              // the matches of the old layout, which the notes still count as handed over.
              await hand(ctx, all, true);
              await ctx.runMutation(internal.ingest.put, {
                digest: { key: `series:${tour.id}`, hash: "whole" },
              });
            }
          }
          if (broadcast.over.length)
            await ctx.runMutation(internal.lichess.noteRounds, { ids: broadcast.over });
          for (const part of broadcast.group?.tours ?? []) parts.set(part.id, tour.id);
        }
        // An event is often several broadcasts: its group stage, its semifinals, its final. The
        // parts that are not among the leading broadcasts are read whole, a few a run, and one
        // that is over is read once.
        const chosen = new Set(tours.map((tour) => tour.id));
        const known: Record<string, string> = await readDigests(ctx, "tour");
        let read = 0;
        for (const id of parts.keys()) {
          if (chosen.has(id) || known[`tour:${id}`] === "whole" || read >= PARTS_PER_RUN) continue;
          read++;
          const broadcast = await fetchBroadcast(id, true);
          if (!broadcast) continue;
          // A part stands as high as the event it is part of: the screens show it with the rest.
          const lead = tours.find((tour) => tour.id === parts.get(id))?.tier ?? 0;
          broadcast.tour = { ...broadcast.tour, tier: Math.max(broadcast.tour.tier ?? 0, lead) };
          await hand(ctx, broadcast);
          if (broadcast.rounds.length && broadcast.rounds.every((round) => round.finished))
            await ctx.runMutation(internal.ingest.put, {
              digest: { key: `tour:${id}`, hash: "whole" },
            });
        }
        // Games still said to be played that their event no longer lists: no request.
        await ctx.runMutation(internal.lichess.orphans, {});
        await finishLeft(ctx);
      },
      240_000,
    );
  },
});

/** Events with such games asked about in one hourly run. */
const LEFT_EVENTS = 3;

/**
 * Games the store has as being played that were not seen to end: begun half a day ago or more, in
 * an event with no round due. Three events' an hour, each event in its turn, with the rounds to
 * read once more; `refs` are the unfinished games of its matches of several games.
 */
export const left = internalQuery({
  args: { now: v.number() },
  returns: v.array(
    v.object({
      tour: v.string(),
      /** The event's tier as the store has it: a part of a larger event stands with its lead. */
      tier: v.optional(tournament.fields.tier),
      rounds: v.array(v.string()),
      refs: v.array(v.object({ key: v.string(), ref: v.string() })),
    }),
  ),
  handler: async (ctx, { now }) => {
    const due = new Set((await dueLooks(ctx, now)).map((row) => row.key));
    const events = new Map<string, Doc<"fixtures">[]>();
    for (const minor of [undefined, true] as const)
      for (const row of await underWay(ctx, "lichess-", minor).take(500))
        if (row.at < now - LONG && !due.has(row.tournamentId))
          events.set(row.tournamentId, [...(events.get(row.tournamentId) ?? []), row]);
    const ids = [...events.keys()].sort();
    const first = ids.length && (Math.floor(now / HOUR) * LEFT_EVENTS) % ids.length;
    const out = [];
    for (const id of [...ids.slice(first), ...ids.slice(0, first)].slice(0, LEFT_EVENTS)) {
      const rounds = new Set<string>();
      const refs = [];
      for (const { key, stageId, roundId } of events.get(id)!) {
        if (stageId !== "matches") {
          rounds.add(roundId.slice("lichess-".length));
          continue;
        }
        const row = await rowOf(ctx, "matches", key);
        const games = row?.doc.games ?? [];
        const open = games.filter((game) => game.status !== "finished");
        for (const { ref } of open) if (ref) refs.push({ key, ref });
        for (const { ref } of open.length ? open : games.slice(-1))
          if (ref) rounds.add(ref.split("/")[0]!);
      }
      const event = await rowOf(ctx, "tournaments", id);
      out.push({
        tour: id.slice("lichess-".length),
        tier: event?.doc.tier,
        rounds: [...rounds],
        refs,
      });
    }
    return out;
  },
});

/**
 * The games `left` over: the rounds they are in are read once more, two an event, and written
 * whatever was handed over before. A game a round that is over does not have, or whose round the
 * event no longer has, was set up anew under another name and is taken out (`drop`).
 */
async function finishLeft(ctx: ActionCtx) {
  const events: {
    tour: string;
    tier?: Tournament["tier"];
    rounds: string[];
    refs: { key: string; ref: string }[];
  }[] = await ctx.runQuery(internal.lichess.left, { now: Date.now() });
  for (const { tour, tier, rounds, refs } of events) {
    const broadcast = await fetchBroadcast(
      tour,
      false,
      undefined,
      rounds,
      [],
      !(tier && isMinor(tier)),
    );
    // An event without any round is a fault of the answer, not of the event.
    if (!broadcast?.rounds.length) continue;
    await hand(ctx, broadcast, true, tier);
    const known = new Set(broadcast.rounds.map((round) => round.id));
    const games = refs.filter(({ ref }) => {
      const [round, id] = ref.split("/") as [string, string];
      if (!known.has(round)) return true;
      const listed = broadcast.over.includes(round) ? broadcast.games[round]! : [];
      return listed.length > 0 && !listed.some((game) => game.id === id);
    });
    if (games.length) await ctx.runMutation(internal.lichess.drop, { games });
  }
}

/** Takes games out of the matches they were in; a match with none left was never played. */
export const drop = internalMutation({
  args: { games: v.array(v.object({ key: v.string(), ref: v.string() })) },
  returns: v.null(),
  handler: async (ctx, args) => {
    for (const key of new Set(args.games.map((game) => game.key))) {
      const row = await rowOf(ctx, "matches", key);
      if (!row) continue;
      const gone = new Set(args.games.filter((game) => game.key === key).map((game) => game.ref));
      const games = row.doc.games.filter((game) => !game.ref || !gone.has(game.ref));
      if (!games.length) {
        await withdraw(ctx, row);
        continue;
      }
      const status = games.every((game) => game.status === "finished")
        ? "finished"
        : games.some((game) => game.status === "live")
          ? "live"
          : "scheduled";
      const next = games.find((game) => game.status !== "finished")?.startedAt;
      const scheduledAt = (status === "scheduled" && next) || row.doc.scheduledAt;
      await patchShown(ctx, "matches", row, {
        live: status === "live",
        at: Date.parse(scheduledAt),
        doc: { ...row.doc, games, status, scheduledAt },
      });
    }
    return null;
  },
});

/** Events looked at by one run of the backfill, and rounds read for each. */
const BACKFILL_EVENTS = 4;

const BACKFILL_ROUNDS = 8;

/** Organisers' tables read in one run, for events with nothing missing. */
const BACKFILL_TABLES = 8;

/** How many matches the backfill may read from the store to find what is missing. */
const BACKFILL_READS = 4000;

/**
 * The chess events whose rounds the store may lack: those under way or over since `since`, and
 * not yet found whole. The lower tiers are the breadth's to read, a round once it is over
 * (`breadth`). For each round, whether the store has it whole: listed games, every one
 * of them in the store, and none still waiting to be played.
 */
export const gaps = internalQuery({
  args: { since: v.string() },
  returns: v.array(
    v.object({
      tour: v.string(),
      end: v.string(),
      asMatches: v.boolean(),
      rounds: v.array(v.object({ id: v.string(), whole: v.boolean() })),
    }),
  ),
  handler: async (ctx, { since }) => {
    const filled = await digestsUnder(ctx, "filled:", 2000);
    const done = new Set(filled.map((row) => row.key.slice("filled:".length)));
    const events = await ctx.db
      .query("tournaments")
      .withIndex("by_minor_and_end", (q) => q.eq("minor", undefined).gte("end", since))
      .take(500);
    const out = [];
    let reads = 0;
    for (const { key, doc } of events) {
      if (!key.startsWith("lichess-") || done.has(key) || reads > BACKFILL_READS) continue;
      const rounds = [];
      for (const stage of doc.stages)
        for (const round of stage.rounds) {
          let whole = round.matchIds.length > 0;
          for (const id of round.matchIds) {
            if (!whole) break;
            reads++;
            const status = await statusOf(ctx, id);
            whole = !!status && status !== "scheduled";
          }
          rounds.push({ id: round.id, whole });
        }
      out.push({
        tour: key.slice("lichess-".length),
        end: doc.end,
        asMatches: doc.stages.some((stage) => stage.id === "matches"),
        rounds,
      });
    }
    return out;
  },
});

/**
 * Every six hours: what the store should have of each chess event and does not. A round that
 * was over before the hourly look reached its event, games that were set up anew under other
 * names, matches lost from the store: each is read again from Lichess, whatever was handed over
 * before. An event found whole after it has ended is not looked at again.
 *
 * `days` reaches further back, for a repair by hand: `npx convex run lichess:backfill '{"days":30}'`.
 */
export const backfill = internalAction({
  args: { days: v.optional(v.number()) },
  returns: v.null(),
  handler: async (ctx, { days }) => {
    await politely(
      ctx,
      async () => {
        if (!(await ctx.runQuery(internal.ingest.enabled, {}))) return;
        const since = isoDay(Date.now() - (days ?? 3) * DAY);
        const events: {
          tour: string;
          end: string;
          asMatches: boolean;
          rounds: { id: string; whole: boolean }[];
        }[] = await ctx.runQuery(internal.lichess.gaps, { since });
        const tabled: Record<string, string> = await readDigests(ctx, "table");
        const today = isoDay(Date.now());
        let looked = 0;
        let tables = 0;
        for (const event of events) {
          if (looked >= BACKFILL_EVENTS && tables >= BACKFILL_TABLES) break;
          const due = tabled[`table:${event.tour}`] !== today && tables < BACKFILL_TABLES;
          if (looked >= BACKFILL_EVENTS && !due) continue;
          // The backfill is never urgent; it leaves Lichess room for the games being played.
          await pause(1500);
          const detail = await get<{ tour: LichessTour; rounds: LichessRound[] }>(`/${event.tour}`);
          if (!detail) continue;
          const whole = new Set(event.rounds.filter((r) => r.whole).map((r) => r.id));
          const lacking = event.asMatches
            ? event.rounds.some((r) => !r.whole)
              ? detail.rounds.filter((r) => r.finished)
              : []
            : detail.rounds.filter((r) => r.finished && !whole.has(`lichess-${r.id}`));
          const over =
            detail.rounds.length > 0 &&
            detail.rounds.every((r) => r.finished) &&
            event.end < isoDay(Date.now());
          if (lacking.length && looked < BACKFILL_EVENTS) {
            looked++;
            const broadcast = event.asMatches
              ? await fetchBroadcast(event.tour, true)
              : await fetchBroadcast(
                  event.tour,
                  false,
                  undefined,
                  undefined,
                  lacking.slice(0, BACKFILL_ROUNDS).map((r) => r.id),
                );
            if (!broadcast) continue;
            await hand(ctx, broadcast, true);
            if (broadcast.over.length)
              await ctx.runMutation(internal.lichess.noteRounds, { ids: broadcast.over });
            await ctx.runMutation(internal.ingest.put, {
              digest: { key: `table:${event.tour}`, hash: today },
            });
            // Whether it is whole now is for the next run to find out.
            continue;
          }
          // Nothing missing: the organiser's table is still read once a day, for every event the
          // store follows and not only the few the hourly look reads.
          if (due) {
            tables++;
            const table = await standingsOf(detail.tour);
            if (table.standings)
              await hand(ctx, { tour: detail.tour, rounds: detail.rounds, games: {}, ...table });
            await ctx.runMutation(internal.ingest.put, {
              digest: { key: `table:${event.tour}`, hash: today },
            });
          }
          if (over && !lacking.length)
            await ctx.runMutation(internal.ingest.put, {
              digest: { key: `filled:lichess-${event.tour}`, hash: "whole" },
            });
        }
      },
      300_000,
    );
    return null;
  },
});

/** What `lookAtChess` found due: only the rounds in progress. The turn is taken already. */
export const refresh = internalAction({
  args: { tours: v.array(looked) },
  returns: v.null(),
  handler: async (ctx, { tours }) => {
    await inTurn(ctx, async () => {
      for (const { tour, rounds, from, notes } of tours) {
        const broadcast = await fetchBroadcast(tour, false, undefined, rounds);
        if (!broadcast) {
          // Not answered for a day: taken down. The hourly look puts back what still leads.
          if (from && from < Date.now() - DAY)
            await ctx.runMutation(internal.looks.set, { key: `lichess-${tour}`, from: null });
          continue;
        }
        const playNotes = Object.fromEntries(notes.map((note) => [note.key, note.hash]));
        await hand(ctx, broadcast, false, undefined, playNotes);
        await noteNext(ctx, broadcast, from);
      }
    });
    return null;
  },
});

/**
 * Read these broadcasts whole once more, by Lichess ids, and store them as they are read now:
 * for events stored wrongly before a fix (a Swiss stored as matches), which Lichess no longer
 * lists among its leading broadcasts and so no hourly look reaches. Run by hand:
 * `npx convex run lichess:reread '{"ids":["1V1OT8Fs"]}'`. One request a round, under the turn
 * every chess job shares.
 */
export const reread = internalAction({
  args: { ids: v.array(v.string()) },
  // False when another chess job had the turn: run it again a minute later.
  returns: v.boolean(),
  handler: async (ctx, { ids }) => {
    return await politely(
      ctx,
      async () => {
        for (const id of ids.slice(0, 10)) {
          const broadcast = await fetchBroadcast(id, true);
          if (!broadcast) continue;
          // Every match handed over again, as the read whole in `sync` does.
          await hand(ctx, broadcast, true);
          await ctx.runMutation(internal.ingest.put, {
            digest: { key: `series:${id}`, hash: "whole" },
          });
          if (broadcast.over.length)
            await ctx.runMutation(internal.lichess.noteRounds, { ids: broadcast.over });
        }
      },
      300_000,
    );
  },
});

/**
 * The Lichess broadcasts to look at now, by Lichess ids: those with a game in progress, with
 * the rounds those games are in, and those whose next round is due.
 */
export const liveTours = internalQuery({
  args: {},
  returns: v.array(v.object({ tour: v.string(), rounds: v.array(v.string()) })),
  handler: async (ctx) => {
    const now = Date.now();
    return await toursToLook(ctx, await dueLooks(ctx, now), now);
  },
});

/** Write one mapped broadcast into the store. */
export const store = internalMutation({
  args: {
    tournament,
    competitors: v.array(competitor),
    /** The FIDE ratings of the players, where they are not handed over because none changed. */
    ratings: v.optional(v.array(v.object({ id: v.string(), value: v.number() }))),
    matches: v.array(match),
    /** The fingerprints of what is handed over here, kept for the next time. */
    notes: v.optional(v.array(v.object({ key: v.string(), hash: v.string() }))),
  },
  handler: async (ctx, args) => {
    for (const note of args.notes ?? []) await setDigest(ctx, note.key, note.hash);
    // Rewriting a row that has not changed would wake every screen for nothing.
    for (const doc of args.competitors) {
      const row = await rowOf(ctx, "competitors", doc.id);
      if (!row) {
        await insertShown(ctx, "competitors", { key: doc.id, doc });
        await putTerms(ctx, doc);
        continue;
      }
      // A broadcast knows nothing of a player's picture; the one found for them is kept, and
      // the colour read from it.
      const kept =
        row.doc.kind === "player" && doc.kind === "player"
          ? {
              ...keepPicture({ ...doc, image: undefined, imageCredit: undefined }, row.doc),
              // The organisations a player plays for are found by the daily job (`seasons.ts`).
              ...(row.doc.orgs && { orgs: row.doc.orgs }),
              ...(row.doc.orgId && { orgId: row.doc.orgId }),
            }
          : doc;
      if (!same(row.doc, kept)) {
        await patchShown(ctx, "competitors", row, { doc: kept });
        if (searchTerms(row.doc) !== searchTerms(kept)) await putTerms(ctx, kept);
      }
    }
    // Pairings of rounds fetched earlier are kept: this run may have fetched other rounds.
    const before = await rowOf(ctx, "tournaments", args.tournament.id);
    const known = new Map(
      (before?.doc.stages[0]?.rounds ?? []).map((r) => [r.id, r.matchIds] as const),
    );
    // A look that did not read the organiser's table leaves the last one read in place.
    const kept = {
      ...(before?.doc.standings && { standings: before.doc.standings }),
      ...(before?.doc.teams && { teams: before.doc.teams }),
    };
    const doc = {
      ...(args.tournament.standings ? {} : kept),
      ...args.tournament,
      // A look that did not read the written games does not know their clock: the one read
      // before is kept.
      ...timeControlKept(args.tournament.timeControl, before?.doc.timeControl),
      // The step of a season the event is, or the one it was given before (`seasons.ts`).
      ...seasonPart(args.tournament, before?.doc),
      // Who runs it: Kiming's own rules (`organizers.ts`).
      ...hostsPart(args.tournament),
      participantIds: [
        ...new Set([...(before?.doc.participantIds ?? []), ...args.tournament.participantIds]),
      ],
      stages: args.tournament.stages.map((stage) => ({
        ...stage,
        rounds: stage.rounds.map((r) =>
          // Matches: a look may have seen only some of them; the ones known stay listed.
          stage.id === "matches"
            ? { ...r, matchIds: [...new Set([...(known.get(r.id) ?? []), ...r.matchIds])] }
            : r.matchIds.length
              ? r
              : { ...r, matchIds: known.get(r.id) ?? [] },
        ),
      })),
    };
    // The time of checking differs on every run. Alone it is a reason to write only every six
    // hours: the event is read by every open screen, and each write sends it to all of them.
    const settled =
      before && same({ ...before.doc, provenance: null }, { ...doc, provenance: null });
    const recent =
      before &&
      Date.parse(doc.provenance.checkedAt) - Date.parse(before.doc.provenance.checkedAt) <
        CHECKED_EVERY;
    // An event of the lower tiers is kept, but left out of what the screens read at once.
    const minor = isMinor(doc.tier) || undefined;
    if (!before) await insertShown(ctx, "tournaments", { key: doc.id, end: doc.end, minor, doc });
    else if (!(settled && recent) || before.end !== doc.end || before.minor !== minor)
      await patchShown(ctx, "tournaments", before, { end: doc.end, minor, doc });
    if (!settled) await putHosted(ctx, doc);

    // An event read game by game until it turned out to be played as matches (`mapBroadcast`)
    // has its games written twice: alone, and inside the matches. The ones alone belong to a
    // stage the event no longer has; left in the store they would stay "being played" for ever.
    const stages = new Set(doc.stages.map((stage) => stage.id));
    // Or the other way about. A game over was counted for the live rating under the row that
    // goes, and is not counted again under its new one, be that read now or at a later look.
    const countedKey = `${doc.id}:counted`;
    const counted = new Set((await digestOf(ctx, countedKey))?.split(" ") ?? []);
    const were = counted.size;
    for (const stage of before?.doc.stages ?? []) {
      if (stages.has(stage.id)) continue;
      for (const id of stage.rounds.flatMap((r) => r.matchIds)) {
        const row = await rowOf(ctx, "matches", id);
        if (row && row.doc.stageId === stage.id) {
          for (const one of row.doc.games)
            if (one.winner !== undefined) counted.add(gameIdOf(row.doc, one));
          await deleteShown(ctx, "matches", row);
        }
      }
    }

    if (counted.size > were) await setDigest(ctx, countedKey, [...counted].join(" "));

    const event = doc;
    // The games over since the last read, for Kiming's live rating (`chessLive.ts`).
    const ratings = args.ratings
      ? new Map(args.ratings.map((r) => [r.id, r.value]))
      : ratingsOf(args.competitors);
    const now = Date.now();
    const fed: LiveGame[] = [];
    const feed = (before: Infer<typeof match> | undefined, after: Infer<typeof match>) => {
      const games = after.games.filter((one) => !counted.has(gameIdOf(after, one)));
      if (games.length) fed.push(...fedOf(before, { ...after, games }, event, ratings, now));
    };
    for (const m of args.matches) {
      const row = await rowOf(ctx, "matches", m.id);
      const live = m.status === "live";
      const at = Date.parse(m.scheduledAt);
      if (!row) {
        await insertShown(ctx, "matches", { key: m.id, live, at, minor, doc: m });
        // A game first seen being played has its chance kept (`forecasts.ts`).
        await noteMatch(ctx, undefined, m, event);
        feed(undefined, m);
        continue;
      }
      // An event moved to another tier takes its games with it.
      const moved = row.minor !== minor;
      // A match of several games: this look saw some of them. Each game is known by the
      // round it was played in; the ones not seen now stay as they are.
      if (m.games.some((one) => one.ref)) {
        const games = new Map(row.doc.games.map((one) => [one.label, one] as const));
        for (const one of m.games) {
          // A look that could not read the moves knows neither the opening nor the length.
          const before = games.get(one.label);
          games.set(
            one.label,
            one.detail || !before?.detail ? one : { ...one, detail: before.detail },
          );
        }
        const inOrder = [...games.values()].sort(
          (x, y) =>
            (x.startedAt ?? "9").localeCompare(y.startedAt ?? "9") ||
            x.label.localeCompare(y.label, undefined, { numeric: true }),
        );
        const began = inOrder.find((one) => one.startedAt)?.startedAt;
        const whole = {
          ...m,
          games: inOrder,
          bestOf: Math.max(m.bestOf, inOrder.length),
          // Still to be played, it stands at its next game; otherwise where it began.
          scheduledAt: m.status === "scheduled" ? m.scheduledAt : (began ?? m.scheduledAt),
        };
        if (moved || !same(row.doc, whole))
          await patchShown(ctx, "matches", row, {
            live,
            at: Date.parse(whole.scheduledAt),
            minor,
            doc: whole,
          });
        feed(row.doc, whole);
        continue;
      }
      // A run that could not read the moves knows neither the opening nor the length: what an
      // earlier one read of them stays.
      const doc = {
        ...m,
        games: m.games.map((game, i) => {
          const detail = game.detail ?? row.doc.games[i]?.detail;
          return detail ? { ...game, detail } : game;
        }),
      };
      const changed = !sameShape(row.doc, doc);
      if (moved || changed) await patchShown(ctx, "matches", row, { live, at, minor, doc });
      if (!changed) continue;
      // The chance shown before the game is kept as it begins, and scored once it is over.
      await noteMatch(ctx, row.doc, doc, event);
      feed(row.doc, doc);
    }
    await noteLive(ctx, fed, args.competitors);

    // Organisers now and then set a round's games up anew, under new names, or a round anew
    // under a new name; the old names then answer nothing. Their games are in no round any
    // more and would stay "being played" for ever. They are what an earlier read listed and
    // this one does not: in a round read now, or in a round the event no longer has.
    await settleDropped(ctx, doc.id, droppedGames(before?.doc, doc, args.tournament));
  },
});

/**
 * Every hour, after the hourly look: chess games the store holds as being played that their
 * event no longer lists, whatever left them so (a round set up anew before this check was
 * made on every read, a round whose games were read under other names). No request to
 * Lichess: the store's live games of chess and their events are read, nothing else.
 */
export const orphans = internalMutation({
  args: {},
  returns: v.number(),
  handler: async (ctx) => {
    const rows = [
      ...(await underWay(ctx, "lichess-", undefined).take(500)),
      ...(await underWay(ctx, "lichess-", true).take(500)),
    ];
    const byEvent = new Map<string, string[]>();
    for (const row of rows) {
      const list = byEvent.get(row.tournamentId) ?? [];
      list.push(row.key);
      byEvent.set(row.tournamentId, list);
    }
    let settled = 0;
    for (const [tournamentId, ids] of byEvent) {
      const event = await rowOf(ctx, "tournaments", tournamentId);
      // An event the store does not have cannot say which of its games it lists.
      if (!event) continue;
      const listed = new Set(event.doc.stages.flatMap((s) => s.rounds.flatMap((r) => r.matchIds)));
      const left = ids.filter((id) => !listed.has(id));
      settled += left.length;
      await settleDropped(ctx, tournamentId, left);
    }
    return settled;
  },
});

/**
 * Pictures of chess players. Lichess keeps a page for every player FIDE lists, and for the
 * better known a photograph with the name of who took it and its licence. Each player is asked
 * about once; the strongest first, a few dozen a run, one request at a time.
 */
/** Nothing new, but looked at: the event says when its facts were last confirmed. */
export const checked = internalMutation({
  args: {
    key: v.string(),
    at: v.string(),
    note: v.object({ key: v.string(), hash: v.string() }),
  },
  returns: v.null(),
  handler: async (ctx, { key, at, note }) => {
    await setDigest(ctx, note.key, note.hash);
    const row = await rowOf(ctx, "tournaments", key);
    if (row)
      await patchShown(ctx, "tournaments", row, {
        doc: { ...row.doc, provenance: { ...row.doc.provenance, checkedAt: at } },
      });
    return null;
  },
});

/** Remember rounds that are over and stored, so that they are not asked for again. */
export const noteRounds = internalMutation({
  args: { ids: v.array(v.string()) },
  returns: v.null(),
  handler: async (ctx, { ids }) => {
    for (const id of ids) {
      const key = `round2:${id}`;
      if ((await digestOf(ctx, key)) === undefined)
        await ctx.db.insert("digests", { key, hash: "over" });
    }
    return null;
  },
});

const FACES_PER_RUN = 40;

/** Players asked about in one run while a round is being played. */
const FACES_WHILE_PLAYING = 8;

/** Parts of an event read whole in one run. */
const PARTS_PER_RUN = 3;

/** Events looked through for players without a face, and players read from them at most. */
const FACES_EVENTS = 30;

const FACES_READS = 2500;

/**
 * Players of the chess events of the top tiers that end on `since` or later, without a picture
 * and not yet asked about, or asked long enough ago without a picture (`faceDue`); the
 * strongest first. Only those events' players are read: the store
 * holds far more chess players than any one read could.
 */
export const faceless = internalQuery({
  args: { since: v.string(), now: v.optional(v.number()) },
  returns: v.array(v.string()),
  handler: async (ctx, { since, now }) => {
    const events = await ctx.db
      .query("tournaments")
      .withIndex("by_doc_discipline_and_end", (q) =>
        q.eq("doc.discipline", "chess").gte("end", since),
      )
      .take(FACES_EVENTS);
    const keys = new Set(
      events
        .filter((row) => !row.minor)
        .flatMap((row) => row.doc.participantIds.filter((id) => id.startsWith("fide-"))),
    );
    const out: { key: string; rating: number }[] = [];
    for (const key of [...keys].slice(0, FACES_READS)) {
      const row = await rowOf(ctx, "competitors", key);
      if (row?.doc.kind !== "player" || row.doc.image) continue;
      const asked = await rowOf(ctx, "digests", `face:${key}`);
      if (now === undefined ? !asked : faceDue(asked, now))
        out.push({ key, rating: row.doc.rating?.value ?? 0 });
    }
    return out
      .sort((x, y) => y.rating - x.rating)
      .slice(0, FACES_PER_RUN)
      .map((p) => p.key);
  },
});

export const setFace = internalMutation({
  args: { key: v.string(), image: v.optional(v.string()), credit: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, { key, image, credit }) => {
    await setDigest(ctx, `face:${key}`, image ? "found" : `none:${Date.now()}`);
    if (!image) return null;
    const row = await rowOf(ctx, "competitors", key);
    if (row?.doc.kind !== "player") return null;
    const doc = withPicture(row.doc, image, credit);
    await patchShown(ctx, "competitors", row, { doc });
    // A picture that can be read has its colour read straight away; Lichess's own cannot, and
    // are marked as read by `withPicture`.
    if (unread(doc))
      await ctx.scheduler.runAfter(0, internal.photoColoursRead.read, { keys: [key] });
    return null;
  },
});

/** How often a run of faces that found the turn taken tries again, a few seconds apart. */
const FACES_TRIES = 20;

export const faces = internalAction({
  args: { tries: v.optional(v.number()) },
  returns: v.null(),
  handler: async (ctx, { tries = 0 }) => {
    const ran = await politely(
      ctx,
      async () => {
        if (!(await ctx.runQuery(internal.ingest.enabled, {}))) return null;
        // While a round is being played the turn belongs mostly to the games: only a few are
        // asked about then. Some round is being played nearly always, so none at all would
        // leave the best-known players without a face for good.
        const playing = await ctx.runQuery(internal.lichess.liveTours, {});
        const since = isoDay(Date.now() - 30 * DAY);
        const all: string[] = await ctx.runQuery(internal.lichess.faceless, {
          since,
          now: Date.now(),
        });
        const wanted = playing.length ? all.slice(0, FACES_WHILE_PLAYING) : all;
        for (const key of wanted) {
          await pause(1000);
          const response = await fetch(
            `https://lichess.org/api/fide/player/${key.slice("fide-".length)}`,
            {
              headers: {
                Accept: "application/json",
                "User-Agent": "Bearing (esports schedule viewer)",
              },
            },
          ).catch(() => null);
          // Told to slow down, or not answered: stop, and carry on another day.
          if (response?.status === 429) throw new Refused();
          if (!response) return null;
          const body = response.ok
            ? ((await response.json().catch(() => null)) as {
                photo?: { small?: string; credit?: string };
              } | null)
            : null;
          await ctx.runMutation(internal.lichess.setFace, {
            key,
            image: body?.photo?.small,
            credit: body?.photo?.credit,
          });
        }
        // More may be waiting; a full run books the next.
        if (!playing.length && wanted.length >= FACES_PER_RUN)
          await ctx.scheduler.runAfter(30_000, internal.lichess.faces, {});
        return null;
      },
      120_000,
    );
    // While rounds are on, the games hold the turn most of the time, between their runs half a
    // minute apart: the faces wait for a gap.
    if (!ran && tries < FACES_TRIES)
      await ctx.scheduler.runAfter(4_000 + Math.random() * 4_000, internal.lichess.faces, {
        tries: tries + 1,
      });
    return null;
  },
});

// ---------------------------------------------------------------------------------------------
// Breadth

/** Broadcasts read in one run of the breadth, and the breath between two of them. */
const BREADTH_EVENTS = 3;

const BREADTH_BREATH = 2_000;

/** Lichess lists past broadcasts back to about its fifth page; later ones are "too old". */
const BREADTH_PAGES = 5;

/** What is noted of these broadcasts: read whole (`tour:`), and when last read (`breadth:`). */
export const breadthNoted = internalQuery({
  args: { ids: v.array(v.string()) },
  returns: v.record(v.string(), v.string()),
  handler: async (ctx, { ids }) => {
    const out: Record<string, string> = {};
    for (const id of ids.slice(0, 200))
      for (const key of [`tour:${id}`, `breadth:${id}`]) {
        const hash = await digestOf(ctx, key);
        if (hash !== undefined) out[key] = hash;
      }
    for (const key of ["breadth-page", "historybytes"]) {
      const hash = await digestOf(ctx, key);
      if (hash !== undefined) out[key] = hash;
    }
    return out;
  },
});

/**
 * Every hour, and only while no round is being played: chess events the hourly look does not
 * follow, a few a run, one request at a time under the same turn as every chess job.
 *
 * - Broadcasts that are over, tier 3 and up, from the pages Lichess lists (about three weeks
 *   back; it answers "too old" past the fifth page). Each is read whole, once.
 * - Broadcasts under way that the hourly look leaves out, the rounds that are over, every half
 *   day. A round still being played is left for the next read: the lists would otherwise show
 *   it as under way and the minutely look follow it.
 *
 * Tier 3 is kept as tier C (`isMinor`): in the store and on its own pages, without the moves
 * of its games, which are most of a game's weight. The organiser's table comes with each.
 */
export const breadth = internalAction({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    if (!(await ctx.runQuery(internal.ingest.enabled, {}))) return null;
    const playing = await ctx.runQuery(internal.lichess.liveTours, {});
    if (playing.length) return null;
    await politely(
      ctx,
      async () => {
        const at: Record<string, string> = await ctx.runQuery(internal.lichess.breadthNoted, {
          ids: [],
        });
        // What the history of every source may write into the store, shared with PandaScore's
        // (`pandascore.history`): live data must always have room on the free plan.
        let written = Number(at.historybytes ?? 0);
        const cap = Number(process.env.KIMING_HISTORY_MB || 200) * 1_000_000;
        if (written >= cap) return;
        const page = Math.min(Math.max(Number(at["breadth-page"] ?? 1) || 1, 1), BREADTH_PAGES);
        const listing = await get<Listing>(`/top?page=${page}`);
        if (!listing) return;
        const listed = [...(listing.active ?? []), ...(listing.past?.currentPageResults ?? [])].map(
          (entry) => entry.tour.id,
        );
        const noted: Record<string, string> = await ctx.runQuery(internal.lichess.breadthNoted, {
          ids: listed,
        });
        const picks = breadthPicks(listing, noted, Date.now());
        for (const pick of picks.slice(0, BREADTH_EVENTS)) {
          await pause(BREADTH_BREATH);
          const broadcast = await fetchBroadcast(
            pick.id,
            true,
            undefined,
            undefined,
            [],
            !pick.lower,
          );
          if (!broadcast) continue;
          const finished = new Set(broadcast.rounds.filter((r) => r.finished).map((r) => r.id));
          const whole = broadcast.rounds.length > 0 && finished.size === broadcast.rounds.length;
          // Only rounds that are over: nothing read here is ever shown as being played.
          broadcast.games = Object.fromEntries(
            Object.entries(broadcast.games).filter(([round]) => finished.has(round)),
          );
          await hand(ctx, broadcast, false, pick.lower ? "C" : undefined);
          await ctx.runMutation(internal.ingest.put, {
            digest: whole
              ? { key: `tour:${pick.id}`, hash: "whole" }
              : { key: `breadth:${pick.id}`, hash: String(Date.now()) },
          });
          written += JSON.stringify(broadcast.games).length;
          await ctx.runMutation(internal.ingest.put, {
            digest: { key: "historybytes", hash: String(written) },
          });
          if (written >= cap) break;
        }
        // A page with nothing left after this run: the next run reads the next one.
        if (picks.length <= BREADTH_EVENTS)
          await ctx.runMutation(internal.ingest.put, {
            digest: { key: "breadth-page", hash: String((page % BREADTH_PAGES) + 1) },
          });
      },
      180_000,
    );
    return null;
  },
});

// ---------------------------------------------------------------------------------------------
// The lower tiers while they are played

/** Lower-tier events looked at in one run, and rounds read for each at most. */
const MINOR_EVENTS = 3;

/** Lichess's list of what is under way is read at most this often for them. */
const MINOR_LIST = HOUR;

/** Between two requests of this look: it is never urgent. */
const MINOR_BREATH = 1_000;

/**
 * Every ten minutes: the rounds of lower-tier chess events while they are played, which the
 * breadth reads only once they are over. A round's pairings when it begins, where its games
 * stand every forty minutes while it is played, its results once it is over; never the moves.
 * Their games are kept apart from what the minutely look follows (`liveTours`), so a game
 * under way here costs Lichess nothing more than this.
 *
 * Requests: Lichess's list once an hour, then for at most three events due a run, one for the
 * event and one for each round read (four at most), a second apart: at most fifteen a run,
 * under the turn every chess job shares (`politely`).
 */
export const minor = internalAction({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    if (!(await ctx.runQuery(internal.ingest.enabled, {}))) return null;
    await politely(
      ctx,
      async () => {
        const now = Date.now();
        const notes: Record<string, string> = await readDigests(ctx, "minor");
        if (now - Number(notes["minor:listed"] ?? 0) > MINOR_LIST) {
          const listing = await get<Listing>("/top?page=1");
          if (listing) {
            for (const id of minorPicks(listing)) {
              // An event looked at before is due already, or waits for its next round; one
              // whose rounds were all over is looked at again while Lichess still lists it,
              // for the rounds an organiser adds day by day.
              const note = notes[`minor:${id}`];
              if (note !== undefined && note !== "0") continue;
              notes[`minor:${id}`] = String(now);
              await ctx.runMutation(internal.ingest.put, {
                digest: { key: `minor:${id}`, hash: String(now) },
              });
            }
            await ctx.runMutation(internal.ingest.put, {
              digest: { key: "minor:listed", hash: String(now) },
            });
          }
        }
        const due = Object.entries(notes)
          .filter(([key, at]) => key !== "minor:listed" && Number(at) > 0 && Number(at) <= now)
          .sort((a, b) => Number(a[1]) - Number(b[1]))
          .slice(0, MINOR_EVENTS)
          .map(([key]) => key.slice("minor:".length));
        for (const id of due) {
          await pause(MINOR_BREATH);
          const detail = await get<{
            tour: LichessTour;
            rounds: LichessRound[];
            group?: LichessBroadcast["group"];
          }>(`/${id}`);
          // Not answered: tried again in two hours; the breadth reads it once it is over anyway.
          if (!detail) {
            await ctx.runMutation(internal.ingest.put, {
              digest: { key: `minor:${id}`, hash: String(now + 2 * HOUR) },
            });
            continue;
          }
          const kept = await keptOf(ctx, detail.rounds);
          const wanted = minorRounds(detail.rounds, (r) => kept.has(r), now);
          const games: Record<string, LichessGame[]> = {};
          for (const round of wanted) {
            await pause(MINOR_BREATH);
            const answer = await get<{ games?: LichessGame[] }>(`/-/-/${round.id}`);
            if (answer?.games) games[round.id] = answer.games;
          }
          if (Object.keys(games).length)
            await hand(
              ctx,
              { tour: detail.tour, rounds: detail.rounds, games, group: detail.group },
              false,
              "C",
            );
          const over = wanted.filter((r) => r.finished && games[r.id]).map((r) => r.id);
          if (over.length) await ctx.runMutation(internal.lichess.noteRounds, { ids: over });
          await ctx.runMutation(internal.ingest.put, {
            digest: { key: `minor:${id}`, hash: String(minorNext(detail.rounds, Date.now())) },
          });
        }
      },
      60_000,
    );
    return null;
  },
});
