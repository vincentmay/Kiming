import { isMinor } from "@bearing/domain";
import { DAY } from "@bearing/domain/days";
import {
  DIVISION,
  driverId,
  mapCompetition,
  type NadeoCompetition,
  type NadeoMatchResults,
  type NadeoRound,
  type NadeoRoundMatch,
  proEvent,
  type TmioCompetition,
  tmioCountry,
  type TmioPlayer,
} from "@bearing/domain/nadeo";
import { internal } from "../../_generated/api";
import type { ActionCtx } from "../../_generated/server";
import { pause } from "../wait";
import { store } from "./cups";
import { AGENT, displayNames, get, MEET, type Run } from "./nadeo";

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
export async function readPros(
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

/** A few drivers without a country, looked up on trackmania.io, two seconds apart. */
export async function countries(ctx: ActionCtx) {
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
