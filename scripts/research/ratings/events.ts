/**
 * What the change-over-time study (docs/research/RATINGS.md §11) knows about each result beyond
 * the `results` row: the event and league it belongs to, and the dates when the game changed.
 *
 * - `tournaments.jsonl`: Kiming's `tournaments` table (one PandaScore serie per row), read once
 *   from production like `results` (§3.1). Each row lists its stages' match ids, so a result's
 *   key (`ps-match-<id>`) leads to its serie, the league's name (`series`), the league's
 *   PandaScore id (in the league picture's address) and, where given, the country.
 * - `patches/lol-patches.json`: Leaguepedia's ScoreboardGames grouped by patch, with the first
 *   and last pro game of each (one Cargo query, CC BY-SA 3.0). The answer is kept as fetched.
 * - CS2's Active Duty map-pool swaps, from Valve's release notes as reported by the press
 *   (2025-07-16 Overpass for Anubis, 2026-01-21 Anubis for Train, 2026-07-08 Cache for Overpass).
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DATA, DAY, type Game } from "./data.ts";

export interface EventOf {
  serie: string;
  /** The serie's own name, e.g. "LCK Challengers League 2026". */
  name: string;
  /** The league: PandaScore's league id where the picture gives it, else the league's name. */
  league: string;
  leagueName: string;
  country?: string;
}

interface TournamentRow {
  doc: {
    discipline: string;
    id: string;
    name: string;
    series?: string;
    image?: string;
    location?: { country?: string } | null;
    stages?: { rounds?: { matchIds?: string[] }[] }[];
  };
}

/** Every result's event, by the result's key. */
export function loadEvents(): Map<string, EventOf> {
  const out = new Map<string, EventOf>();
  const text = readFileSync(join(DATA, "tournaments.jsonl"), "utf8");
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    const { doc } = JSON.parse(line) as TournamentRow;
    const id = doc.image?.match(/images\/league\/image\/(\d+)\//)?.[1];
    const leagueName = doc.series || doc.name.replace(/\s+\d{4}.*$/, "");
    const event: EventOf = {
      serie: doc.id,
      name: doc.name,
      league: id ? `ps-league-${id}` : `name:${leagueName}`,
      leagueName,
      country: doc.location?.country || undefined,
    };
    for (const stage of doc.stages ?? [])
      for (const round of stage.rounds ?? [])
        for (const m of round.matchIds ?? []) out.set(m, event);
  }
  return out;
}

const day = (iso: string) => Math.floor(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) / DAY);

/** Each League patch's first day in pro play, oldest first (Leaguepedia). */
export function lolPatches(): { patch: string; day: number; games: number }[] {
  const j = JSON.parse(readFileSync(join(DATA, "patches", "lol-patches.json"), "utf8")) as {
    cargoquery: { title: { Patch: string; first: string; n: string } }[];
  };
  return j.cargoquery
    .map(({ title: t }) => ({ patch: t.Patch, day: day(t.first), games: Number(t.n) }))
    .filter((p) => p.patch && p.games >= 20)
    .sort((a, b) => a.day - b.day);
}

/**
 * Dates when a game changed for everyone, by kind. "major" is the change the study tests a jump
 * at; "all" every patch (League only).
 *
 * - League "major": the first patch of each year (25.S1.1, 26.01), which also opens the year's
 *   first split. Riot's in-year "season" patches are not used, since their exact patch numbers
 *   for 2026 were not checked against a source.
 * - CS2 "major": the three map-pool swaps.
 * - Rocket League: no gameplay overhaul in Psyonix's notes for the window (v2.53's physics fix
 *   of 2025-06-17 corrected cross-CPU differences only), so nothing to test.
 */
export function changeDays(game: Game, kind: "major" | "all"): number[] {
  if (game === "lol") {
    const patches = lolPatches();
    if (kind === "all") return patches.map((p) => p.day);
    return patches.filter((p) => /^25\.S1\.1$|^\d\d\.01$/.test(p.patch)).map((p) => p.day);
  }
  if (game === "cs2") return ["2025-07-16", "2026-01-21", "2026-07-08"].map(day);
  return [];
}

/**
 * The start of each game's off-season, when rosters change most (§4.1): League after Worlds
 * (free agency opens about 20 November), CS2 the end-of-year break, Rocket League after the
 * world championship (mid-September).
 */
export function seasonDays(game: Game): number[] {
  const years = [2024, 2025, 2026];
  if (game === "lol") return years.map((y) => day(`${y}-11-20`));
  if (game === "cs2") return years.map((y) => day(`${y}-12-20`));
  return years.map((y) => day(`${y}-09-20`));
}
