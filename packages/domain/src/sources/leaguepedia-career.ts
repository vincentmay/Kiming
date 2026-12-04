import { type CareerEvent, type CareerSpan, isStaff, joinRenamed } from "../career.ts";
import { type LpSpan, bestTeam, joinedUrl, plainTeam } from "./leaguepedia.ts";

/**
 * A League player's whole career from Leaguepedia (lol.fandom.com, CC BY-SA 3.0), by the
 * player's page on the wiki ("Bin (Chen Ze-Bin)", "Faker"). Nothing here fetches anything.
 *
 * Four questions answer it for several players at once:
 *
 * - `careerSpansUrl`: every team they were in, with the day they joined and left and the role
 *   (`TenuresUnbroken`, with the change that began each stretch from `RosterChanges`).
 * - `renamesUrl`: the renames of those teams (`TeamRenames`), so that Suning becoming Weibo
 *   Gaming is not read as a move.
 * - `careerStatsUrl`: every event they played, with games, wins, kills, deaths, assists,
 *   minions, gold and damage summed by the wiki itself (`ScoreboardPlayers`, grouped, with the
 *   event's name, year and level from `Tournaments`).
 * - `careerPlacesUrl`: every event they were entered for, with the team's final place
 *   (`TournamentPlayers` with `TournamentResults`): the roster of each event too.
 */

const API = "https://lol.fandom.com/api.php";
const quoted = (text: string) => `'${text.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
const list = (names: string[]) => names.map(quoted).join(",");

function cargo(params: Record<string, string>, offset = 0): string {
  const query = new URLSearchParams({
    action: "cargoquery",
    format: "json",
    limit: "500",
    ...params,
  });
  return `${API}?${query.toString()}${offset ? `&offset=${offset}` : ""}`;
}

/** Every team these players were in, the earliest first, with role and standing. */
export function careerSpansUrl(pages: string[], offset = 0): string {
  return joinedUrl(`T.Player IN (${list(pages)})`, "T.Player,T.DateJoin", offset);
}

/** One row of the table of renames. */
export interface LpRename {
  day: string;
  oldName: string;
  newName: string;
  /** "rename", "rebrand", "acquire", …: only in `allRenamesUrl`'s answer. */
  verb?: string;
}

/**
 * The whole table of renames, the oldest first, 500 to a page (about 1,300 rows in December
 * 2026): what Kiming Rating v2 joins a renamed team's two ids by (RATINGS-V2.md §5.5).
 */
export function allRenamesUrl(offset = 0): string {
  return cargo(
    {
      tables: "TeamRenames",
      fields: "Date=day,OriginalName=oldName,NewName=newName,Verb=verb",
      order_by: "Date,OriginalName",
    },
    offset,
  );
}

/** Every rename from or to these teams. */
export function renamesUrl(teams: string[]): string {
  return cargo({
    tables: "TeamRenames",
    // "from" and "to" are words of the wiki's query language, and cannot name a field.
    fields: "Date=day,OriginalName=oldName,NewName=newName",
    where: `OriginalName IN (${list(teams)}) OR NewName IN (${list(teams)})`,
    order_by: "Date",
  });
}

/** One player's games at one event for one team, summed by the wiki. */
export interface LpCareerStats {
  player: string;
  page: string;
  name: string;
  year: string;
  level: string;
  /** "International" for the events between regions (MSI, Worlds). */
  region: string;
  first: string;
  last: string;
  team: string;
  role: string;
  games: string;
  wins: string;
  kills: string;
  deaths: string;
  assists: string;
  cs: string;
  gold: string;
  damage: string;
  damageGames: string;
  teamKills: string;
}

/** Players whose games fill one request with room to spare: a long career is a hundred events. */
export const STATS_PLAYERS = 4;

/**
 * Every event these players played, by player, event and team, with the sums of their games.
 * A long career fills one request on its own; `offset` reads on past 500.
 */
export function careerStatsUrl(pages: string[], offset = 0): string {
  const fields: Record<keyof LpCareerStats, string> = {
    player: "SP.Link",
    page: "SP.OverviewPage",
    name: "T.Name",
    year: "T.Year",
    level: "T.TournamentLevel",
    region: "T.Region",
    first: "MIN(SP.DateTime_UTC)",
    last: "MAX(SP.DateTime_UTC)",
    team: "SP.Team",
    role: "SP.Role",
    games: "COUNT(*)",
    wins: "SUM(SP.PlayerWin='Yes')",
    kills: "SUM(SP.Kills)",
    deaths: "SUM(SP.Deaths)",
    assists: "SUM(SP.Assists)",
    cs: "SUM(SP.CS)",
    gold: "SUM(SP.Gold)",
    damage: "SUM(SP.DamageToChampions)",
    damageGames: "COUNT(SP.DamageToChampions)",
    teamKills: "SUM(SP.TeamKills)",
  };
  return cargo(
    {
      tables: "ScoreboardPlayers=SP,Tournaments=T",
      join_on: "SP.OverviewPage=T.OverviewPage",
      fields: Object.entries(fields)
        .map(([as, field]) => `${field}=${as}`)
        .join(","),
      where: `SP.Link IN (${list(pages)})`,
      group_by: "SP.Link,SP.OverviewPage,SP.Team",
      order_by: "SP.Link,MIN(SP.DateTime_UTC)",
    },
    offset,
  );
}

/** One event a player was entered for, with the team's final place where the event has one. */
export interface LpCareerPlace {
  player: string;
  page: string;
  team: string;
  role: string;
  place: string;
  rank: string;
  date: string;
}

/** Players whose entries fill one request with room to spare. */
export const PLACES_PLAYERS = 5;

/** Every event these players were entered for, and where their team finished. */
export function careerPlacesUrl(pages: string[], offset = 0): string {
  return cargo(
    {
      tables: "TournamentPlayers=TP,TournamentResults=TR",
      join_on: "TP.PageAndTeam=TR.PageAndTeam",
      fields:
        "TP.Link=player,TP.OverviewPage=page,TP.Team=team,TP.Role=role,TR.Place=place,TR.Place_Number=rank,TR.Date=date",
      where: `TP.Link IN (${list(pages)})`,
      order_by: "TP.Link,TP.OverviewPage",
    },
    offset,
  );
}

/** A page's name compared: the wiki writes the same player "bin (…)" and "Bin (…)" in places. */
export const pageKey = (page: string) => page.trim().toLowerCase();

const isDay = (text: string) => /^\d{4}-\d{2}-\d{2}$/.test(text);
const count = (text: string | undefined) => {
  const n = Number(text);
  return text !== undefined && text !== "" && Number.isFinite(n) ? n : undefined;
};

/** Leaguepedia's standings that are not a plain place in the team, as Kiming writes them. */
function standing(status: string | undefined): string | undefined {
  const s = status?.trim().toLowerCase();
  return s ? s : undefined;
}

/**
 * Each player's stretches, by page (`pageKey`), the earliest first: teams renamed while the
 * player was in them made one stretch. `teamId` gives Kiming's id for a team the wiki names,
 * where Kiming has it.
 */
export function readCareerSpans(
  rows: LpSpan[],
  renames: LpRename[],
  teamId: (name: string) => string | undefined = () => undefined,
): Map<string, CareerSpan[]> {
  const byPlayer = new Map<string, CareerSpan[]>();
  for (const r of rows) {
    if (!r.player || !r.team || !(isDay(r.joined) || isDay(r.left))) continue;
    const teamName = plainTeam(r.team);
    const role = r.role?.trim() || undefined;
    const id = teamId(r.team);
    const span: CareerSpan = {
      ...(id && { team: id }),
      teamName,
      ...(role && { role }),
      ...(isStaff(role) && { staff: true }),
      ...(isDay(r.joined) && { from: r.joined }),
      ...(isDay(r.left) && { to: r.left }),
      ...(r.current === "1" && !isDay(r.left) && { current: true }),
      ...(standing(r.status) && { status: standing(r.status) }),
      ...(r.next && { next: plainTeam(r.next) }),
    };
    const key = pageKey(r.player);
    byPlayer.set(key, [...(byPlayer.get(key) ?? []), span]);
  }
  const named = renames.map((r) => ({
    from: plainTeam(r.oldName),
    to: plainTeam(r.newName),
    date: r.day,
  }));
  for (const [key, spans] of byPlayer) byPlayer.set(key, joinRenamed(spans, named));
  return byPlayer;
}

const ORDINAL = ["th", "st", "nd", "rd"];
const ordinal = (n: number) => `${n}${ORDINAL[n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? "th"}`;

/** "3-4" is "3rd–4th"; anything else (a "Q" for qualified, a "DQ") is left as the wiki writes it. */
export function placeWords(place: string): string {
  const [from, to] = place.split("-").map((part) => Number(part.trim()));
  if (!from) return place;
  return to && to !== from ? `${ordinal(from)}–${ordinal(to)}` : ordinal(from);
}

/**
 * Each player's events, by page (`pageKey`), from the wiki's sums of their games and the final
 * places of the events they were entered for. An event they were entered for and did not play
 * is kept, without games: it counts for the team and the place, not for the totals.
 */
export function readCareerEvents(
  stats: LpCareerStats[],
  places: LpCareerPlace[],
  teamId: (name: string) => string | undefined = () => undefined,
): Map<string, CareerEvent[]> {
  const out = new Map<string, Map<string, CareerEvent>>();
  const mine = (player: string) => {
    const key = pageKey(player);
    const events = out.get(key) ?? new Map<string, CareerEvent>();
    out.set(key, events);
    return events;
  };
  for (const s of stats) {
    if (!s.player || !s.page || !s.team) continue;
    const key = `${s.page}|${s.team}`;
    const id = teamId(s.team);
    const games = count(s.games) ?? 0;
    const damageGames = count(s.damageGames);
    mine(s.player).set(key, {
      key,
      page: s.page,
      name: s.name || s.page,
      year: s.year || s.first.slice(0, 4),
      ...(s.level && { level: s.level }),
      ...(s.region === "International" && { international: true }),
      ...(id && { team: id }),
      teamName: plainTeam(s.team),
      ...(s.role && { role: s.role }),
      ...(s.first && { first: s.first.slice(0, 10) }),
      ...(s.last && { last: s.last.slice(0, 10) }),
      games,
      wins: count(s.wins) ?? 0,
      kills: count(s.kills) ?? 0,
      deaths: count(s.deaths) ?? 0,
      assists: count(s.assists) ?? 0,
      ...(count(s.teamKills) && { teamKills: count(s.teamKills) }),
      ...(count(s.cs) && { cs: count(s.cs) }),
      ...(count(s.gold) && { gold: count(s.gold) }),
      ...(damageGames && count(s.damage) && { damage: count(s.damage), damageGames }),
      src: "leaguepedia",
    });
  }
  for (const p of places) {
    if (!p.player || !p.page || !p.team) continue;
    const key = `${p.page}|${p.team}`;
    const events = mine(p.player);
    const rank = count(p.rank);
    const was = events.get(key);
    // An event may list a team twice (a place in each phase): the better place stands.
    if (was?.rank !== undefined && rank !== undefined && was.rank <= rank) continue;
    const id = teamId(p.team);
    events.set(key, {
      ...(was ?? {
        key,
        page: p.page,
        name: p.page.replace(/\//g, " "),
        year: (p.date || "").slice(0, 4),
        ...(id && { team: id }),
        teamName: plainTeam(p.team),
        ...(p.role && { role: p.role }),
        ...(p.date && { last: p.date.slice(0, 10) }),
        src: "leaguepedia" as const,
      }),
      ...(p.place && rank !== undefined && { place: placeWords(p.place), rank }),
    });
  }
  const result = new Map<string, CareerEvent[]>();
  for (const [key, events] of out)
    result.set(
      key,
      [...events.values()]
        .filter((e) => e.year)
        .sort((a, b) => (a.first ?? a.last ?? "").localeCompare(b.first ?? b.last ?? "")),
    );
  return result;
}

/** Kiming's id for a team the wiki names, among the teams Kiming has of League. */
export function teamIdIn(
  teams: { id: string; name: string; short: string }[],
): (name: string) => string | undefined {
  return (name) => bestTeam(plainTeam(name), teams)?.id;
}
