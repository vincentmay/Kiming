import { v } from "convex/values";
import { isMinor, type Match } from "@bearing/domain";
import { DAY } from "@bearing/domain/days";
import {
  competitionOf,
  type CupMapped,
  type CupType,
  DIVISION,
  divisionId,
  driverId,
  isUnnamed,
  mapCompetition,
  mapCup,
  type NadeoCompetition,
  type NadeoCup,
  type NadeoLeaderboard,
  type NadeoMatchResults,
  type NadeoRound,
  type NadeoRoundMatch,
  plainName,
  proEvent,
  tierOf,
  type TmioCompetition,
  tmioCountry,
  type TmioPlayer,
  updateKnockout,
} from "@bearing/domain/nadeo";
import { api, internal } from "./_generated/api";
import {
  type ActionCtx,
  internalAction,
  internalMutation,
  internalQuery,
} from "./_generated/server";
import { plain } from "./lib/compare";
import {
  digestOf,
  digestsUnder,
  dropDigest,
  fingerprint,
  readDigests,
  setDigest,
} from "./lib/digests";
import { rowOf } from "./lib/rows";
import { patchShown } from "./lib/store/changes";
import {
  AGENT,
  begin,
  credentials,
  displayNames,
  finish,
  get,
  listed,
  LIVE,
  MEET,
  MOST,
  PLATFORMS,
  Refused,
  type Run,
  SESSION,
} from "./lib/trackmania/nadeo";
import { pause } from "./lib/wait";

/**
 * Trackmania's official cups, from Nadeo's web services: Cup of the Day, Cup of the Week and the
 * Elite Cup. Kiming signs in with its own service account (`NADEO_LOGIN`, `NADEO_PASSWORD`);
 * without it nothing here does anything.
 *
 * Once an hour (`sync`), at twenty past, the latest cups are listed. A cup is read when its
 * Division 1 has begun: the round, the division and the track once, then its results and the
 * qualifier's 64 fastest. The evening Cup of the Day and the weekly cups are read as their
 * knockout begins, and looked at again every five minutes while it is raced (`refresh`, from
 * `ingest.tick`); the night and morning Cups of the Day are read once, after they end. A cup is
 * left alone once its Division 1 is over and read.
 *
 * Nadeo asks for less than two requests a second in short bursts; Kiming asks one at a time, a
 * second apart. What a cup needs is kept in `digests` (`nadeo:cup:<competition>`), and so is
 * the session, so that it is refreshed and not signed in again every hour.
 *
 * Requests a day, about: 48 lists (two an hour), 7 for each evening or weekly cup and up to 24
 * looks while its knockout runs, 5 for each of the other two Cups of the Day, one refresh of the
 * session an hour: some 110, never more than one a second.
 */

/** What Kiming keeps of a cup between runs. */
interface CupNote {
  round?: number;
  challenge?: number;
  /** Division 1, by its competition match id and its match id. */
  div1?: number;
  liveId?: string;
  /** The track's name; empty where it could not be found. */
  track?: string;
  /** When the cup ends, in seconds. */
  end?: number;
  done?: boolean;
}

/** The session kept in the store, read once per process. */
export const session = internalQuery({
  args: {},
  returns: v.union(v.string(), v.null()),
  handler: async (ctx) => {
    return (await digestOf(ctx, SESSION)) ?? null;
  },
});

/**
 * The notes of one kind (`nadeo:cup`, `nadeo:pro`, `nadeo:back`), as a list: all of Nadeo's
 * notes together (a country look-up for every driver among them) are more than the 1,024 fields
 * an answer may have as an object, which stopped every Nadeo job on 2026-12-07.
 */
export const notes = internalQuery({
  args: { kind: v.string() },
  returns: v.array(v.object({ key: v.string(), hash: v.string() })),
  handler: async (ctx, { kind }) => {
    const rows = await digestsUnder(ctx, `nadeo:${kind}:`, 4000);
    return rows.map((r) => ({ key: r.key, hash: r.hash }));
  },
});

async function notesOf(ctx: ActionCtx, ...kinds: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const kind of kinds)
    for (const { key, hash } of await ctx.runQuery(internal.nadeo.notes, { kind })) out[key] = hash;
  return out;
}

/** The names the store already has for these drivers, where they are real names. */
export const named = internalQuery({
  args: { keys: v.array(v.string()) },
  returns: v.record(v.string(), v.string()),
  handler: async (ctx, { keys }) => {
    const out: Record<string, string> = {};
    for (const key of keys.slice(0, 2 * DIVISION)) {
      const row = await rowOf(ctx, "competitors", key);
      if (row?.doc.kind === "player" && !isUnnamed(row.doc.handle))
        out[key.replace(/^nadeo-/, "")] = row.doc.handle;
    }
    return out;
  },
});

/**
 * A cup handed to the store, piece by piece, each only where it differs from what was handed
 * over last time: every write wakes the screens that read it and has the edge's snapshot read
 * that part again.
 */
async function store(ctx: ActionCtx, mapped: CupMapped, minor: boolean) {
  const scope = mapped.tournament.id;
  const known: Record<string, string> = await readDigests(ctx, scope);
  const hand = async (
    key: string,
    value: unknown,
    piece: Omit<Parameters<typeof ctx.runMutation<typeof internal.ingest.put>>[1], "digest">,
  ) => {
    const hash = fingerprint(value);
    if (known[key] === hash) return 0;
    await ctx.runMutation(internal.ingest.put, { ...plain(piece), digest: { key, hash } });
    return 1;
  };
  let writes = 0;
  for (let i = 0; i < mapped.players.length; i += 32) {
    const competitors = mapped.players.slice(i, i + 32);
    writes += await hand(`${scope}:competitors:${i / 32}`, competitors, { competitors });
  }
  for (const m of mapped.matches)
    writes += await hand(`${scope}:match:${m.id}`, m, {
      matches: [m],
      ...(minor && { minor: true }),
    });
  // The time of checking alone is no reason to write.
  const { provenance: _, ...rest } = mapped.tournament;
  writes += await hand(`${scope}:tournament`, rest, { tournament: mapped.tournament });
  return writes;
}

function noteOf(text: string | undefined): CupNote {
  try {
    return text ? (JSON.parse(text) as CupNote) : {};
  } catch {
    return {};
  }
}

/** The name of the track a match is raced on: two requests, once per cup. */
async function trackOf(run: Run, liveId: string): Promise<string> {
  const info = await get<{ publicConfig?: { maps?: string[] } }>(
    run,
    `${MEET}/api/matches/${encodeURIComponent(liveId)}`,
  );
  const uid = info?.publicConfig?.maps?.[0];
  if (!uid) return "";
  const map = await get<{ name?: string }>(run, `${LIVE}/api/token/map/${encodeURIComponent(uid)}`);
  return map?.name ? plainName(map.name) : "";
}

/**
 * One cup read and handed over: the round, the division and the track the first time, then the
 * results and the qualifier. Returns whether its Division 1 is over and read.
 */
async function readCup(
  ctx: ActionCtx,
  run: Run,
  type: CupType,
  cup: NadeoCup,
  note: CupNote,
  now: number,
): Promise<CupNote> {
  const cid = cup.competition.id;
  const next: CupNote = { ...note, end: cup.competition.endDate };
  if (!next.round) {
    const rounds = await get<NadeoRound[]>(run, `${MEET}/api/competitions/${cid}/rounds`);
    const first = [...(rounds ?? [])].sort((a, b) => a.position - b.position)[0];
    if (first) {
      next.round = first.id;
      next.challenge = first.qualifierChallengeId ?? cup.challenge.id;
    }
  }
  if (next.round && !next.div1) {
    const listed = await get<{ matches?: NadeoRoundMatch[] }>(
      run,
      `${MEET}/api/rounds/${next.round}/matches?length=1&offset=0`,
    );
    const first = listed?.matches?.find((m) => m.position === 0) ?? listed?.matches?.[0];
    if (first) {
      next.div1 = first.id;
      next.liveId = first.clubMatchLiveId;
    }
  }
  if (next.liveId && next.track === undefined) next.track = await trackOf(run, next.liveId);
  const division = next.div1
    ? await get<NadeoMatchResults>(
        run,
        `${MEET}/api/matches/${next.div1}/results?length=${DIVISION}&offset=0`,
      )
    : null;
  const qualified = now > cup.challenge.endDate * 1000;
  const qualifier = qualified
    ? await get<NadeoLeaderboard>(
        run,
        `${MEET}/api/challenges/${next.challenge ?? cup.challenge.id}/leaderboard?length=${DIVISION}&offset=0`,
      )
    : null;
  const accounts = [
    ...new Set([
      ...(qualifier?.results ?? []).map((r) => r.player),
      ...(division?.results ?? []).map((r) => r.participant),
    ]),
  ];
  const names: Record<string, string> = await ctx.runQuery(internal.nadeo.named, {
    keys: accounts.map(driverId),
  });
  const missing = accounts.filter((a) => !names[a]);
  Object.assign(names, await displayNames(run, missing));
  const mapped = mapCup(
    {
      type,
      cup,
      qualifier: qualifier ?? undefined,
      division: division ?? undefined,
      track: next.track || undefined,
      names,
    },
    now,
  );
  await store(ctx, mapped, isMinor(tierOf(type, cup)));
  const d1 = mapped.matches.find((m) => m.id === divisionId(cid));
  // Over and read with every driver placed; or over for a day, with what is known by then,
  // which it then stays. A division whose results still leave some without a place is read
  // again on every hourly run until then: the clock alone does not end it (`stateAt`).
  const long = now > cup.competition.endDate * 1000 + DAY;
  next.done = placedAll(d1) || long;
  return next;
}

/** Whether a race is over with every driver in it placed. */
export function placedAll(match: Match | undefined): boolean {
  return (
    match?.status === "finished" &&
    match.sides.length > 0 &&
    (match.ranking?.length ?? 0) === match.sides.length
  );
}

/** Each cup worth reading now, read; at most `MOST` in a run. */
async function readListed(
  ctx: ActionCtx,
  run: Run,
  type: CupType,
  cups: NadeoCup[],
  notes: Record<string, string>,
  budget: { left: number },
) {
  const now = Date.now();
  for (const cup of cups) {
    if (budget.left <= 0) return;
    const key = `nadeo:cup:${cup.competition.id}`;
    const note = noteOf(notes[key]);
    if (note.done) continue;
    // Read once Division 1 has begun; a cup of the lower tier only once it is over.
    if (now < cup.competition.startDate * 1000) continue;
    const over = now > cup.competition.endDate * 1000;
    if (isMinor(tierOf(type, cup)) && !over) continue;
    budget.left--;
    const next = await readCup(ctx, run, type, cup, note, now);
    const hash = JSON.stringify(next);
    if (hash !== notes[key]) await ctx.runMutation(internal.ingest.put, { digest: { key, hash } });
  }
}

// ---- The professional online events ----
//
// OverDrive, TM Summit, the qualifiers of the Esports World Cup and the Esports Nations Cup are
// competitions on the Meet API like the cups, but Nadeo's own list of competitions is every
// community event there is, newest first, and these drown in it. trackmania.io keeps a list of
// the notable ones; Kiming asks it once an hour for its first page (one request) and reads the
// events whose names it knows (`PRO_EVENTS`) from Nadeo's services. trackmania.io allows its
// API to be used with a User-Agent that names the project, at most 40 requests a minute, and
// with the credit "Powered by Trackmania.io" wherever what it gave is shown.

const TMIO = "https://trackmania.io";

/** At least this long between two requests to trackmania.io. */
const TMIO_GAP = 2000;

/** Nadeo requests one run spends on the professional events at most. */
const PRO_REQUESTS = 60;

/** Events that ended longer ago than this are not read: `nadeo:pros` reads them by hand. */
const PRO_BACK = 60 * DAY;

/** Events that begin later than this are listed when they come closer. */
const PRO_AHEAD = 14 * DAY;

/** An event not begun is listed again after this long, for its rounds and matches. */
const PRO_RELIST = DAY;

let tmioLast = 0;

/** A GET to trackmania.io, one at a time and two seconds apart; null for anything but an answer. */
async function tmio<T>(path: string): Promise<T | null> {
  // Never longer than the gap itself, whatever the clock did since the last request.
  const wait = Math.min(TMIO_GAP, tmioLast + TMIO_GAP - Date.now());
  if (wait > 0) await pause(wait);
  try {
    const response = await fetch(`${TMIO}${path}`, {
      headers: { "User-Agent": AGENT, Accept: "application/json" },
    });
    return response.ok ? ((await response.json().catch(() => null)) as T | null) : null;
  } catch {
    return null;
  } finally {
    tmioLast = Date.now();
  }
}

/** What Kiming keeps of a professional event between runs. */
interface ProNote {
  start?: number;
  end?: number;
  /** The matches whose results were read once they were complete: not asked again. */
  read?: number[];
  /** Every driver met so far, by account id. */
  drivers?: string[];
  /** When it was last read, in milliseconds. */
  at?: number;
  done?: boolean;
}

function proNoteOf(text: string | undefined): ProNote {
  try {
    return text ? (JSON.parse(text) as ProNote) : {};
  } catch {
    return {};
  }
}

/**
 * One professional event read and handed over: its rounds, each begun round's matches, and the
 * results of each match not yet read complete. Stops where the run's allowance ends; the next
 * run carries on from the note.
 */
async function readPro(
  ctx: ActionCtx,
  run: Run,
  competition: NadeoCompetition,
  note: ProNote,
  now: number,
  last: number,
): Promise<ProNote> {
  const cid = competition.id;
  const rounds = (await get<NadeoRound[]>(run, `${MEET}/api/competitions/${cid}/rounds`)) ?? [];
  const matches: Record<string, NadeoRoundMatch[]> = {};
  const results: Record<string, NadeoMatchResults> = {};
  const read = new Set(note.read ?? []);
  let complete = rounds.length > 0;
  for (const round of rounds) {
    if (run.requests >= last) return { ...note, at: now };
    const listed = await get<{ matches?: NadeoRoundMatch[] }>(
      run,
      `${MEET}/api/rounds/${round.id}/matches?length=100&offset=0`,
    );
    matches[String(round.id)] = listed?.matches ?? [];
    if (now < round.startDate * 1000) {
      complete = false;
      continue;
    }
    for (const m of matches[String(round.id)]!) {
      if (m.deletedOn || read.has(m.id)) continue;
      if (run.requests >= last) {
        complete = false;
        break;
      }
      const answer = await get<NadeoMatchResults>(
        run,
        `${MEET}/api/matches/${m.id}/results?length=100&offset=0`,
      );
      if (answer) results[String(m.id)] = answer;
      if (answer && m.isCompleted) read.add(m.id);
      else complete = false;
    }
  }
  const met = [
    ...new Set(Object.values(results).flatMap((r) => r.results.map((x) => x.participant))),
  ];
  const names: Record<string, string> = {};
  for (let i = 0; i < met.length; i += 2 * DIVISION)
    Object.assign(
      names,
      await ctx.runQuery(internal.nadeo.named, {
        keys: met.slice(i, i + 2 * DIVISION).map(driverId),
      }),
    );
  Object.assign(
    names,
    await displayNames(
      run,
      met.filter((a) => !names[a]),
    ),
  );
  const mapped = mapCompetition(
    { competition, rounds, matches, results, drivers: note.drivers, names },
    now,
  );
  await store(ctx, mapped, isMinor(mapped.tournament.tier));
  const over = now > competition.endDate * 1000;
  return {
    start: competition.startDate,
    end: competition.endDate,
    read: [...read],
    drivers: mapped.tournament.participantIds.map((id) => id.replace(/^nadeo-/, "")),
    at: now,
    // Over and every match read complete; or over for a week, whatever is still missing.
    done: (over && complete) || now > competition.endDate * 1000 + 7 * DAY,
  };
}

/**
 * The professional events of trackmania.io's list that are due: begun and not yet read whole,
 * or about to begin and not listed for a day. Each is read within the run's allowance.
 */
async function readPros(
  ctx: ActionCtx,
  run: Run,
  notes: Record<string, string>,
  options: { back?: number; most?: number } = {},
): Promise<number> {
  const listing = await tmio<{ competitions?: TmioCompetition[] }>("/api/competitions/0");
  const found = (listing?.competitions ?? []).filter((c) => proEvent(c.name));
  const last = run.requests + (options.most ?? PRO_REQUESTS);
  const now = Date.now();
  let read = 0;
  for (const entry of found) {
    if (run.requests >= last) break;
    const key = `nadeo:pro:${entry.competitionid}`;
    const note = proNoteOf(notes[key]);
    if (note.done) continue;
    // What is known of its days spares asking for the competition again.
    if (note.end !== undefined && note.end * 1000 < now - (options.back ?? PRO_BACK)) continue;
    if (note.start !== undefined && note.start * 1000 > now + PRO_AHEAD) continue;
    const begun = note.start !== undefined && note.start * 1000 <= now;
    if (!begun && note.at && now - note.at < PRO_RELIST) continue;
    const competition = await get<NadeoCompetition>(
      run,
      `${MEET}/api/competitions/${entry.competitionid}`,
    );
    let next: ProNote;
    if (!competition || competition.deletedOn) next = { ...note, done: true };
    else if (competition.endDate * 1000 < now - (options.back ?? PRO_BACK))
      next = { start: competition.startDate, end: competition.endDate, done: true };
    else if (competition.startDate * 1000 > now + PRO_AHEAD)
      next = { start: competition.startDate, end: competition.endDate };
    else {
      next = await readPro(ctx, run, competition, note, now, last);
      read++;
    }
    const hash = JSON.stringify(next);
    if (hash !== notes[key]) await ctx.runMutation(internal.ingest.put, { digest: { key, hash } });
  }
  return read;
}

/**
 * The professional events of trackmania.io's list, further back than the hourly run reaches,
 * by hand:
 *
 *     npx convex run nadeo:pros '{"days":365}'
 */
export const pros = internalAction({
  args: { days: v.optional(v.number()) },
  returns: v.object({ read: v.number(), requests: v.number() }),
  handler: async (ctx, { days }): Promise<{ read: number; requests: number }> => {
    const account = credentials();
    if (!account || !(await ctx.runQuery(internal.ingest.enabled, {})))
      return { read: 0, requests: 0 };
    const notes = await notesOf(ctx, "pro");
    const run = await begin(ctx, account.login, account.password);
    let read = 0;
    try {
      read = await readPros(ctx, run, notes, {
        back: Math.max(1, Math.min(730, days ?? 60)) * DAY,
        most: 200,
      });
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      console.warn(`Nadeo turned Kiming away (${e.message}).`);
    } finally {
      await finish(ctx, run, "professional events");
    }
    return { read, requests: run.requests };
  },
});

// ---- Drivers' countries ----

/** Drivers looked up on trackmania.io in one run at most. */
const COUNTRIES_PER_RUN = 20;

/** Where the look for drivers without a country has got to, by when they came into the store. */
const COUNTRY_CURSOR = "nadeo-country-cursor";

/**
 * Drivers whose country is not known, not yet looked up on trackmania.io (`nadeo:tmio:<id>`):
 * Nadeo's results carry a zone only now and then. The drivers are read in the order they came
 * into the store, from where the last run stopped, so that a run reads only the new ones.
 */
export const countryless = internalQuery({
  args: {},
  returns: v.object({ keys: v.array(v.string()), cursor: v.number() }),
  handler: async (ctx) => {
    const from = Number((await digestOf(ctx, COUNTRY_CURSOR)) ?? 0) || 0;
    const rows = await ctx.db
      .query("competitors")
      .withIndex("by_doc_discipline", (q) =>
        q.eq("doc.discipline", "trackmania").gt("_creationTime", from),
      )
      .take(200);
    const keys: string[] = [];
    let cursor = from;
    for (const row of rows) {
      if (row.doc.kind === "player" && !row.doc.country) {
        if (keys.length >= COUNTRIES_PER_RUN) break;
        const asked = await rowOf(ctx, "digests", `nadeo:tmio:${row.key}`);
        if (!asked) keys.push(row.key);
      }
      cursor = row._creationTime;
    }
    return { keys, cursor };
  },
});

/** A driver's country as trackmania.io gives it, and that they were looked up. */
export const setCountry = internalMutation({
  args: { key: v.string(), country: v.optional(v.string()), cursor: v.optional(v.number()) },
  returns: v.null(),
  handler: async (ctx, { key, country, cursor }) => {
    if (cursor !== undefined) {
      await setDigest(ctx, COUNTRY_CURSOR, String(cursor));
    }
    if (!key) return null;
    const note = `nadeo:tmio:${key}`;
    const asked = await rowOf(ctx, "digests", note);
    if (!asked) await ctx.db.insert("digests", { key: note, hash: country ?? "none" });
    if (!country) return null;
    const row = await rowOf(ctx, "competitors", key);
    if (row?.doc.kind !== "player" || row.doc.country) return null;
    await patchShown(ctx, "competitors", row, { doc: { ...row.doc, country } });
    return null;
  },
});

/** A few drivers without a country, looked up on trackmania.io, two seconds apart. */
async function countries(ctx: ActionCtx) {
  const { keys, cursor }: { keys: string[]; cursor: number } = await ctx.runQuery(
    internal.nadeo.countryless,
    {},
  );
  for (const key of keys) {
    const player = await tmio<TmioPlayer>(
      `/api/player/${encodeURIComponent(key.replace(/^nadeo-/, ""))}`,
    );
    // Not answered: stop, and carry on in an hour.
    if (!player) return;
    const country = tmioCountry(player.trophies?.zone ?? player.zone);
    await ctx.runMutation(internal.nadeo.setCountry, { key, ...(country && { country }) });
  }
  // Everyone read was looked up: the next run reads on from here.
  await ctx.runMutation(internal.nadeo.setCountry, { key: "", cursor });
}

/** Once an hour: the latest Cups of the Day and of the Week, each read as described above. */
export const sync = internalAction({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const account = credentials();
    if (!account) return null;
    if (!(await ctx.runQuery(internal.ingest.enabled, {}))) return null;
    const run = await begin(ctx, account.login, account.password);
    const notes = await notesOf(ctx, "cup", "pro");
    const budget = { left: MOST };
    try {
      // Six Cups of the Day are the last two days; two Cups of the Week the last two weeks.
      for (const [type, length] of [
        ["cotd", 6],
        ["cotw", 2],
      ] as const) {
        const listing = await listed(run, type, length * PLATFORMS);
        if (listing) await readListed(ctx, run, type, listing.cups, notes, budget);
      }
      // Then the professionals' online events, and a few drivers' countries.
      await readPros(ctx, run, notes);
      await countries(ctx);
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      console.warn(`Nadeo turned Kiming away (${e.message}); the next run tries again.`);
    } finally {
      await finish(ctx, run, "sync");
    }
    return null;
  },
});

/**
 * Every five minutes while a Division 1 is raced (`ingest.tick`): one request for its results,
 * written only where the order has changed. Once it is over the whole cup is read again.
 */
export const refresh = internalAction({
  /** The knockouts the store has as under way: `ingest.tick` has just read them. */
  args: { live: v.array(v.string()) },
  returns: v.null(),
  handler: async (ctx, { live }) => {
    const account = credentials();
    if (!account) return null;
    const keys = live.filter((k) => competitionOf(k) !== undefined && k.endsWith("-d1"));
    if (!keys.length) return null;
    const notes = await notesOf(ctx, "cup");
    const stored: Match[] = await ctx.runQuery(api.world.detail, { ids: keys });
    const run = await begin(ctx, account.login, account.password);
    let ended = false;
    try {
      for (const match of stored) {
        const note = noteOf(notes[`nadeo:cup:${competitionOf(match.id)}`]);
        if (!note.div1 || !note.end) continue;
        const division = await get<NadeoMatchResults>(
          run,
          `${MEET}/api/matches/${note.div1}/results?length=${DIVISION}&offset=0`,
        );
        if (!division) continue;
        const fresh = updateKnockout(match, division, Date.now(), note.end);
        if (fingerprint(fresh) !== fingerprint(match))
          await ctx.runMutation(internal.ingest.refreshMatches, { matches: [plain(fresh)] });
        if (fresh.status === "finished") ended = true;
      }
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      console.warn(`Nadeo turned Kiming away (${e.message}); the next look tries again.`);
    } finally {
      await finish(ctx, run, "live look");
    }
    // The places, the qualifier and the event's end: the whole cup once more.
    if (ended) await ctx.scheduler.runAfter(0, internal.nadeo.sync, {});
    return null;
  },
});

/**
 * Older cups, by hand, a few at a time from where the last call stopped: reads up to `cups`
 * cups that are over, one request a second.
 *
 *     npx convex run nadeo:backfill '{"type":"cotd","cups":10}'
 */
export const backfill = internalAction({
  args: {
    type: v.union(v.literal("cotd"), v.literal("cotw")),
    cups: v.optional(v.number()),
  },
  returns: v.object({ read: v.number(), offset: v.number(), requests: v.number() }),
  handler: async (ctx, args): Promise<{ read: number; offset: number; requests: number }> => {
    const account = credentials();
    if (!account || !(await ctx.runQuery(internal.ingest.enabled, {})))
      return { read: 0, offset: 0, requests: 0 };
    const wanted = Math.max(1, Math.min(20, Math.floor(args.cups ?? 5)));
    const notes = await notesOf(ctx, "cup", "back");
    const mark = `nadeo:back:${args.type}`;
    let offset = Number(notes[mark] ?? 0) || 0;
    const run = await begin(ctx, account.login, account.password);
    const budget = { left: wanted };
    try {
      while (budget.left > 0) {
        const listing = await listed(run, args.type, 6 * PLATFORMS, offset);
        // The end of the list; a page holding only platform copies is not.
        if (!listing?.all) break;
        await readListed(ctx, run, args.type, listing.cups, notes, budget);
        if (budget.left > 0) offset += 6 * PLATFORMS;
      }
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      console.warn(`Nadeo turned Kiming away (${e.message}).`);
    } finally {
      await ctx.runMutation(internal.ingest.put, { digest: { key: mark, hash: String(offset) } });
      await finish(ctx, run, "backfill");
    }
    return { read: wanted - budget.left, offset, requests: run.requests };
  },
});

/**
 * A look that writes nothing, to see that the account works: signs in, lists the latest Cup of
 * the Day and its rounds. Three requests.
 *
 *     npx convex run nadeo:probe --prod
 */
export const probe = internalAction({
  args: {},
  returns: v.any(),
  handler: async () => {
    const account = credentials();
    if (!account) return { ok: false, why: "NADEO_LOGIN or NADEO_PASSWORD is not set." };
    const run: Run = { ...account, requests: 0, last: 0, once: true };
    try {
      // The newest cups listed are platform copies; the crossplay ones follow them.
      const cups = (await listed(run, "cotd", 3 * PLATFORMS))?.cups;
      const cup = cups?.[0];
      const rounds = cup
        ? await get<NadeoRound[]>(run, `${MEET}/api/competitions/${cup.competition.id}/rounds`)
        : null;
      return {
        ok: !!cups,
        requests: run.requests,
        session: run.session ? { until: new Date(run.session.accessUntil).toISOString() } : null,
        cup: cup
          ? {
              id: cup.competition.id,
              name: cup.competition.name,
              edition: cup.edition,
              partition: cup.competition.partition ?? null,
              players: cup.competition.nbPlayers ?? null,
              start: new Date(cup.competition.startDate * 1000).toISOString(),
              end: new Date(cup.competition.endDate * 1000).toISOString(),
            }
          : null,
        rounds: (rounds ?? []).map((r) => ({
          id: r.id,
          name: r.name,
          matches: r.nbMatches ?? null,
          qualifier: r.qualifierChallengeId ?? null,
        })),
      };
    } catch (e) {
      return { ok: false, requests: run.requests, why: String(e) };
    }
  },
});

/** Forget what was noted of one cup, so that the next run reads it whole again. */
export const forget = internalMutation({
  args: { competition: v.number() },
  returns: v.null(),
  handler: async (ctx, { competition }) => {
    await dropDigest(ctx, `nadeo:cup:${competition}`);
    return null;
  },
});
