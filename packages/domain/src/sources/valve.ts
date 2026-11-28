/**
 * Counter-Strike's world ranking as Valve publishes it: a table of teams, points and rosters,
 * written about once a month to a public repository
 * (github.com/ValveSoftware/counter-strike_regional_standings). Nothing here fetches anything.
 */

export interface ValveStanding {
  rank: number;
  points: number;
  team: string;
  roster: string[];
  /** The file, next to the table, with every match that counted for this lineup. */
  details?: string;
}

const REPO = "ValveSoftware/counter-strike_regional_standings";

/** The folder that lists a year's standings, through GitHub's own interface. */
export function standingsListUrl(year: number): string {
  return `https://api.github.com/repos/${REPO}/contents/live/${year}`;
}

export function standingsUrl(year: number, file: string): string {
  return `https://raw.githubusercontent.com/${REPO}/main/live/${year}/${file}`;
}

/** The worldwide standings among a folder's files, oldest first, with the day each is of. */
export function globalStandings(listing: unknown): { file: string; date: string }[] {
  if (!Array.isArray(listing)) return [];
  return listing
    .flatMap((entry: { name?: string }) => {
      const found = /^standings_global_(\d{4})_(\d{2})_(\d{2})\.md$/.exec(entry.name ?? "");
      return found ? [{ file: entry.name!, date: `${found[1]}-${found[2]}-${found[3]}` }] : [];
    })
    .sort((x, y) => x.date.localeCompare(y.date));
}

/** The rows of a standings table. A line that is not a row of it is passed over. */
export function readStandings(markdown: string): ValveStanding[] {
  const out: ValveStanding[] = [];
  for (const line of markdown.split("\n")) {
    const cells = line.split("|").map((cell) => cell.trim());
    const [, rank, points, team, roster, link] = cells;
    if (!rank || !/^\d+$/.test(rank) || !points || !/^\d+$/.test(points) || !team) continue;
    const details = /\]\(([^)]+\.md)\)/.exec(link ?? "")?.[1];
    out.push({
      rank: Number(rank),
      points: Number(points),
      team,
      roster: (roster ?? "")
        .split(",")
        .map((name) => name.trim())
        .filter(Boolean),
      ...(details && { details }),
    });
  }
  return out;
}

/** The address of a lineup's file, from the table's link to it. */
export function detailsUrl(year: number, details: string): string {
  return standingsUrl(year, details);
}

/** One match that counted for a lineup: its day and who played it. */
export interface ValveLineupMatch {
  date: string;
  roster: string[];
}

/**
 * The matches in a lineup's file, newest first, as the file lists them: the day each was played
 * and the five who played it.
 */
export function readLineupMatches(markdown: string): ValveLineupMatch[] {
  const out: ValveLineupMatch[] = [];
  for (const line of markdown.split("\n")) {
    const cells = line.split("|").map((cell) => cell.trim());
    // | Match Played | Match ID | Date | Opponent | W/L | ... | Roster |
    const date = cells[3];
    const roster = cells.at(-2);
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !roster) continue;
    out.push({
      date,
      roster: roster
        .split(",")
        .map((name) => name.trim())
        .filter(Boolean),
    });
  }
  return out.sort((x, y) => y.date.localeCompare(x.date));
}

/**
 * Since when each player of the current lineup has played in it: the day of the first match of
 * theirs in an unbroken run up to the latest. Where the run reaches back to the oldest match
 * the file lists, the file cannot say when it began, and nothing is said.
 */
export function playingSince(matches: ValveLineupMatch[]): Record<string, string> {
  const latest = matches[0];
  if (!latest) return {};
  const out: Record<string, string> = {};
  for (const name of latest.roster) {
    const key = name.toLowerCase();
    let since: string | undefined;
    let broken = false;
    for (const m of matches) {
      if (!m.roster.some((n) => n.toLowerCase() === key)) {
        broken = true;
        break;
      }
      since = m.date;
    }
    if (since && broken) out[key] = since;
  }
  return out;
}

/**
 * The days a ranking is likely to be of, latest first: Valve has published on the first Monday
 * of each month. Asking for these by name needs no listing of the folder, which GitHub rations.
 */
export function likelyStandings(
  now: number,
  months = 4,
): { year: number; file: string; date: string }[] {
  const out = [];
  const today = new Date(now);
  for (let back = 0; back < months; back++) {
    const first = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - back, 1));
    const monday = new Date(first);
    monday.setUTCDate(1 + ((8 - first.getUTCDay()) % 7));
    if (monday.getTime() > now) continue;
    const date = monday.toISOString().slice(0, 10);
    out.push({
      year: monday.getUTCFullYear(),
      file: `standings_global_${date.replaceAll("-", "_")}.md`,
      date,
    });
  }
  return out;
}

/**
 * The standings a Major's or an event's invitations were made from, as Valve keeps them: one
 * file per region and day under `invitation/<year>/`. Asked for by name, since GitHub rations
 * listings of a folder. The rank in a regional file is the rank within the region.
 */
export function invitationUrl(
  region: "global" | "europe" | "americas" | "asia",
  day: string,
): string {
  const year = day.slice(0, 4);
  return `https://raw.githubusercontent.com/${REPO}/main/invitation/${year}/standings_${region}_${day.replaceAll("-", "_")}.md`;
}

/**
 * Older worldwide standings to read once, for the matches their lineup files list. Each file
 * lists the matches of about six months before its day, so these few reach back to early 2024
 * without a gap; the monthly ranking (`likelyStandings`) carries on from the last of them. The
 * days are those the repository has files for, which no longer change.
 */
export const PAST_STANDINGS = [
  "2024-08-06",
  "2025-01-06",
  "2025-06-02",
  "2025-11-03",
  "2026-04-06",
];

/** The file of the worldwide standings of a day, and the year whose folder holds it. */
export function standingsOf(date: string): { year: number; file: string; date: string } {
  return {
    year: Number(date.slice(0, 4)),
    file: `standings_global_${date.replaceAll("-", "_")}.md`,
    date,
  };
}

/**
 * A lineup file's matches as days the team played, each with who played: the players by `@`
 * and the name the file writes, since Valve names players and not ids.
 */
export function playedDays(
  matches: ValveLineupMatch[],
): { from: string; to: string; who: string[] }[] {
  const seen = new Set<string>();
  const out: { from: string; to: string; who: string[] }[] = [];
  for (const m of matches) {
    const who = m.roster.map((name) => `@${name}`).sort();
    const key = `${m.date}|${who.join(",")}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ from: m.date, to: m.date, who });
  }
  return out.sort(
    (a, b) => a.from.localeCompare(b.from) || a.who.join().localeCompare(b.who.join()),
  );
}
