import { isMinor, type Match } from "@bearing/domain";
import { DAY } from "@bearing/domain/days";
import {
  type CupMapped,
  type CupType,
  DIVISION,
  divisionId,
  driverId,
  mapCup,
  type NadeoCup,
  type NadeoLeaderboard,
  type NadeoMatchResults,
  type NadeoRound,
  type NadeoRoundMatch,
  plainName,
  tierOf,
} from "@bearing/domain/nadeo";
import { internal } from "../../_generated/api";
import type { ActionCtx } from "../../_generated/server";
import { plain } from "../compare";
import { fingerprint, readDigests } from "../digests";
import { displayNames, get, LIVE, MEET, type Run } from "./nadeo";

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

export async function notesOf(ctx: ActionCtx, ...kinds: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const kind of kinds)
    for (const { key, hash } of await ctx.runQuery(internal.nadeo.notes, { kind })) out[key] = hash;
  return out;
}

/**
 * A cup handed to the store, piece by piece, each only where it differs from what was handed
 * over last time: every write wakes the screens that read it and has the edge's snapshot read
 * that part again.
 */
export async function store(ctx: ActionCtx, mapped: CupMapped, minor: boolean) {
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

export function noteOf(text: string | undefined): CupNote {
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
export async function readListed(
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
