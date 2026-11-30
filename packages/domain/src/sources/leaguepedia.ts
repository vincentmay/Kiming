import type { Champion, GameResult, Placement, PlayerLine } from "../model.ts";
import { sameTeam } from "./lolesports.ts";

/**
 * League of Legends games as Leaguepedia records them (lol.fandom.com): who picked and banned
 * what, and every player's line. Nothing here fetches anything.
 *
 * Leaguepedia is a wiki kept by volunteers, published under CC BY-SA 3.0, with an open query
 * interface ("Cargo") over its tables. It is a different site from Liquipedia. A game appears
 * once someone has entered it, usually within hours of its end; until then the match shows what
 * the other sources give.
 */

const API = "https://lol.fandom.com/api.php";
const HOURS = 60 * 60 * 1000;

/** One row of the table of games, with the names asked for in `gamesUrl`. */
export interface LpGame {
  id: string;
  series: string;
  n: string;
  at: string;
  minutes: string;
  team1: string;
  team2: string;
  winner: string;
  picks1: string;
  picks2: string;
  bans1: string;
  bans2: string;
  kills1: string;
  kills2: string;
  gold1: string;
  gold2: string;
  towers1: string;
  towers2: string;
  dragons1: string;
  dragons2: string;
  barons1: string;
  barons2: string;
  /** The version of the game it was played on: "26.01" (RATINGS.md §11.8). */
  patch: string;
}

/** One row of the table of player lines, with the names asked for in `playersUrl`. */
export interface LpPlayer {
  game: string;
  name: string;
  /** "1" is the blue side, which is `team1` of the game. */
  side: string;
  champion: string;
  kills: string;
  deaths: string;
  assists: string;
  gold: string;
  cs: string;
  damage: string;
  role: string;
}

const GAME_FIELDS: Record<keyof LpGame, string> = {
  id: "GameId",
  series: "MatchId",
  n: "N_GameInMatch",
  at: "DateTime_UTC",
  minutes: "Gamelength_Number",
  team1: "Team1",
  team2: "Team2",
  winner: "Winner",
  picks1: "Team1Picks",
  picks2: "Team2Picks",
  bans1: "Team1Bans",
  bans2: "Team2Bans",
  kills1: "Team1Kills",
  kills2: "Team2Kills",
  gold1: "Team1Gold",
  gold2: "Team2Gold",
  towers1: "Team1Towers",
  towers2: "Team2Towers",
  dragons1: "Team1Dragons",
  dragons2: "Team2Dragons",
  barons1: "Team1Barons",
  barons2: "Team2Barons",
  patch: "Patch",
};

const PLAYER_FIELDS: Record<keyof LpPlayer, string> = {
  game: "GameId",
  name: "Name",
  side: "Side",
  champion: "Champion",
  kills: "Kills",
  deaths: "Deaths",
  assists: "Assists",
  gold: "Gold",
  cs: "CS",
  damage: "DamageToChampions",
  role: "Role",
};

function url(tables: string, fields: Record<string, string>, where: string, order: string) {
  const query = new URLSearchParams({
    action: "cargoquery",
    format: "json",
    tables,
    fields: Object.entries(fields)
      .map(([as, field]) => `${field}=${as}`)
      .join(","),
    where,
    order_by: order,
    limit: "500",
  });
  return `${API}?${query.toString()}`;
}

/** A moment the way the tables write it: `2026-11-14 23:18:00`, in UTC. */
const stamp = (ms: number) => new Date(ms).toISOString().slice(0, 19).replace("T", " ");
const quoted = (text: string) => `'${text.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;

/** Every game that began between two moments, oldest first. One request holds up to 500. */
export function gamesUrl(from: number, to: number): string {
  return url(
    "ScoreboardGames",
    GAME_FIELDS,
    `DateTime_UTC >= ${quoted(stamp(from))} AND DateTime_UTC <= ${quoted(stamp(to))}`,
    "DateTime_UTC",
  );
}

/** The ten lines of each of these games. Fifty games fill one request. */
export function playersUrl(gameIds: string[]): string {
  return url(
    "ScoreboardPlayers",
    PLAYER_FIELDS,
    `GameId IN (${gameIds.map(quoted).join(",")})`,
    "GameId,Side,Role_Number",
  );
}

/** The rows of an answer, or nothing if it is not one. */
export function rowsOf<T>(body: unknown): T[] {
  const rows = (body as { cargoquery?: { title?: T }[] } | null)?.cargoquery;
  return Array.isArray(rows) ? rows.flatMap((r) => (r.title ? [r.title] : [])) : [];
}

/** Letters as they are typed without their marks: "LØS" is "LOS". */
const folded = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[øØ]/g, "o")
    .replace(/[æÆ]/g, "ae")
    .replace(/ß/g, "ss");

/**
 * Whether a team as the wiki writes it is the team Bearing knows: the same name, give or take
 * marks on letters, or a name written out where Bearing has its initials ("BIG").
 */
export function isTeam(theirs: string, ours: { name: string; short: string }): boolean {
  const name = folded(theirs);
  if (sameTeam({ name, code: "" }, { name: folded(ours.name), short: ours.short })) return true;
  const initials = name
    .split(/[^A-Za-z0-9]+/)
    .map((word) => word[0] ?? "")
    .join("")
    .toLowerCase();
  return initials.length > 1 && initials === folded(ours.name).toLowerCase();
}

/**
 * The one team among several that a source's name means. `isTeam` takes a name contained in
 * another ("Falcons" in "Falcons Force"), so where several match, the same name (marks on
 * letters aside) wins, then the same short name, then the looser match whose name is nearest
 * in length, where no other is as near. Valve's "Falcons" is Falcons, never Falcons Force or
 * Falcons Academy; its "Vitality" is Team Vitality, not Vitality Academy.
 */
export function bestTeam<T extends { name: string; short: string }>(
  theirs: string,
  teams: readonly T[],
): T | undefined {
  const plainName = (text: string) =>
    folded(text)
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
  const want = plainName(theirs);
  const exact = teams.find((t) => plainName(t.name) === want);
  if (exact) return exact;
  const short = teams.find((t) => plainName(t.short) === want);
  if (short) return short;
  const loose = teams
    .filter((t) => isTeam(theirs, t))
    .map((t) => ({ t, off: Math.abs(plainName(t.name).length - want.length) }))
    .sort((a, b) => a.off - b.off);
  return loose[0] && loose[0].off !== loose[1]?.off ? loose[0].t : undefined;
}

const instant = (at: string) => Date.parse(`${at.replace(" ", "T")}Z`);

/**
 * The games of one series: the same two teams, the first game beginning within a few hours of
 * when the match was to start. In the order they were played.
 */
export function findGames(
  games: LpGame[],
  sides: { name: string; short: string }[],
  scheduledAt: string,
): LpGame[] {
  const [a, b] = sides;
  if (!a || !b) return [];
  const at = Date.parse(scheduledAt);
  const theirs = games.filter(
    (g) => (isTeam(g.team1, a) && isTeam(g.team2, b)) || (isTeam(g.team1, b) && isTeam(g.team2, a)),
  );
  const bySeries = new Map<string, LpGame[]>();
  for (const g of theirs) bySeries.set(g.series, [...(bySeries.get(g.series) ?? []), g]);
  let best: LpGame[] = [];
  let off = 6 * HOURS;
  for (const list of bySeries.values()) {
    list.sort((x, y) => Number(x.n) - Number(y.n));
    const distance = Math.abs(instant(list[0]!.at) - at);
    if (distance <= off) [best, off] = [list, distance];
  }
  return best;
}

const plain = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * Where each champion's picture is filed, from the game's own list of champions
 * (`champion.json` of Data Dragon): by the name written plainly.
 */
export function championKeys(body: unknown): Map<string, string> {
  const data = (body as { data?: Record<string, { id?: string; name?: string }> } | null)?.data;
  const out = new Map<string, string>();
  for (const entry of Object.values(data ?? {})) {
    if (!entry.id || !entry.name) continue;
    out.set(plain(entry.name), entry.id);
    out.set(plain(entry.id), entry.id);
  }
  return out;
}

function champions(list: string, keys: Map<string, string>): Champion[] {
  return list
    .split(",")
    .map((name) => name.trim())
    .filter((name) => name && name !== "None")
    .map((name) => {
      const key = keys.get(plain(name));
      return key ? { name, key } : { name };
    });
}

const count = (text: string | undefined) => {
  const n = Number(text);
  return text !== undefined && text !== "" && Number.isFinite(n) ? n : undefined;
};

/**
 * One game as the match's own sides see it: who was on blue, the draft, the totals, and a line
 * for every player. `rosters` are the players Bearing knows on each side; a player it does not
 * know keeps the name the wiki gives and no link.
 */
export function readGame(
  game: LpGame,
  players: LpPlayer[],
  sides: { name: string; short: string }[],
  rosters: { id: string; handle: string }[][],
  art?: { patch: string; keys: Map<string, string> },
): Pick<
  GameResult,
  "firstSide" | "draft" | "lines" | "scores" | "objectives" | "clock" | "winner" | "patch"
> | null {
  const blue = sides.findIndex((s) => isTeam(game.team1, s));
  if (blue < 0 || sides.length !== 2) return null;
  const keys = art?.keys ?? new Map<string, string>();
  const by = <T>(first: T, second: T): T[] => (blue === 0 ? [first, second] : [second, first]);
  const pair = (first: string, second: string): number[] | undefined => {
    const [x, y] = [count(first), count(second)];
    return x === undefined || y === undefined ? undefined : by(x, y);
  };

  const lines: PlayerLine[] = [];
  for (const p of players) {
    if (p.game !== game.id) continue;
    const side = p.side === "1" ? blue : 1 - blue;
    const known = rosters[side]?.find((r) => plain(r.handle) === plain(p.name));
    const [kills, deaths, assists] = [count(p.kills), count(p.deaths), count(p.assists)];
    if (kills === undefined || deaths === undefined || assists === undefined) continue;
    lines.push({
      playerId: known?.id ?? "",
      handle: p.name,
      side,
      kills,
      deaths,
      assists,
      role: p.role || undefined,
      gold: count(p.gold),
      champion: p.champion || undefined,
      cs: count(p.cs),
      damage: count(p.damage),
    });
  }

  const picks = by(champions(game.picks1, keys), champions(game.picks2, keys));
  const bans = by(champions(game.bans1, keys), champions(game.bans2, keys));
  const towers = pair(game.towers1, game.towers2);
  const dragons = pair(game.dragons1, game.dragons2);
  const barons = pair(game.barons1, game.barons2);
  const gold = pair(game.gold1, game.gold2);
  const minutes = count(game.minutes);
  const won = game.winner === "1" ? blue : game.winner === "2" ? 1 - blue : undefined;
  return {
    firstSide: blue,
    winner: won,
    draft: picks.some((p) => p.length) ? { patch: art?.patch, picks, bans } : undefined,
    lines: lines.length ? lines : undefined,
    scores: pair(game.kills1, game.kills2),
    objectives: towers && dragons && barons && gold ? { towers, dragons, barons, gold } : undefined,
    clock: minutes ? Math.round(minutes * 60) : undefined,
    patch: game.patch?.trim() || undefined,
  };
}

/** One row of the table of final places, with the names asked for in `placesUrl`. */
export interface LpPlace {
  page: string;
  place: string;
  rank: string;
  team: string;
  prize: string;
  usd: string;
  unit: string;
}

const PLACE_FIELDS: Record<keyof LpPlace, string> = {
  page: "OverviewPage",
  place: "Place",
  rank: "Place_Number",
  team: "Team",
  prize: "Prize",
  usd: "Prize_USD",
  unit: "PrizeUnit",
};

/** `2026-11-14`, the way the table writes a day. */
const dayStamp = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Every final place decided between two moments, whatever the event. */
export function placesUrl(from: number, to: number): string {
  return url(
    "TournamentResults",
    PLACE_FIELDS,
    `Date >= ${quoted(dayStamp(from))} AND Date <= ${quoted(dayStamp(to))}`,
    "OverviewPage,Place_Number",
  );
}

/** Every final place of one event, by the wiki's page for it. */
export function placesOfUrl(page: string): string {
  return url("TournamentResults", PLACE_FIELDS, `OverviewPage = ${quoted(page)}`, "Place_Number");
}

/**
 * The wiki's page for one of Bearing's events, picked from the final places decided around the
 * event's last day: the page that names most of the event's own teams, at least two of them,
 * and whose winner is the winner Bearing knows.
 */
export function placePage(
  rows: LpPlace[],
  teams: { id: string; name: string; short: string }[],
  winnerId?: string,
): string | null {
  const idOf = (name: string) => teams.find((t) => isTeam(name, t))?.id;
  const pages = new Map<string, LpPlace[]>();
  for (const row of rows) pages.set(row.page, [...(pages.get(row.page) ?? []), row]);
  let best: string | null = null;
  let known = 1;
  for (const [page, list] of pages) {
    const hits = list.filter((row) => idOf(row.team)).length;
    const first = list.find((row) => row.rank === "1");
    if (winnerId && first && idOf(first.team) !== winnerId) continue;
    if (hits > known) [best, known] = [page, hits];
  }
  return best;
}

const ORDINAL = ["th", "st", "nd", "rd"];
const ordinal = (n: number) => `${n}${ORDINAL[n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? "th"}`;

/** "3-4" is "3rd–4th". */
function placeName(place: string): string {
  const [from, to] = place.split("-").map((part) => Number(part.trim()));
  if (!from) return place;
  return to && to !== from ? `${ordinal(from)}–${ordinal(to)}` : ordinal(from);
}

/**
 * Who finished where in one of Bearing's events, from rows of final places that may belong to
 * any event of those days. The event is the one that names most of the event's own teams; if
 * none names at least two, or the winner Bearing knows is not its winner, nothing is said.
 * Prize money is given per team, in `currency` where the wiki has it in that currency.
 */
export function readPlaces(
  rows: LpPlace[],
  teams: { id: string; name: string; short: string }[],
  currency: string | undefined,
  winnerId?: string,
): { placements: Placement[]; total?: { amount: number; currency: string } } | null {
  const idOf = (name: string) => teams.find((t) => isTeam(name, t))?.id;
  const pages = new Map<string, LpPlace[]>();
  for (const row of rows) pages.set(row.page, [...(pages.get(row.page) ?? []), row]);
  let best: LpPlace[] = [];
  let known = 1;
  for (const list of pages.values()) {
    const hits = list.filter((row) => idOf(row.team)).length;
    if (hits > known) [best, known] = [list, hits];
  }
  if (!best.length) return null;
  const first = best.find((row) => row.rank === "1");
  if (winnerId && first && idOf(first.team) !== winnerId) return null;

  const money = currency ?? "USD";
  const amount = (row: LpPlace) =>
    row.unit === money ? count(row.prize) : money === "USD" ? count(row.usd) : undefined;
  const bands = new Map<string, LpPlace[]>();
  for (const row of best) bands.set(row.place, [...(bands.get(row.place) ?? []), row]);
  const placements = [...bands.entries()]
    .map(([place, list]): Placement => {
      const prize = amount(list[0]!);
      return {
        place: placeName(place),
        rank: count(list[0]!.rank) ?? 99,
        prize: prize && prize > 0 ? prize : undefined,
        competitorIds: list.flatMap((row) => idOf(row.team) ?? []),
      };
    })
    .sort((x, y) => x.rank - y.rank);
  const sum = best.reduce((all, row) => all + (amount(row) ?? 0), 0);
  return { placements, total: sum > 0 ? { amount: sum, currency: money } : undefined };
}

/** One row of the table of who is on which team, with the names asked for in `tenuresUrl`. */
export interface LpTenure {
  player: string;
  team: string;
  joined: string;
}

/**
 * Everyone the wiki has on these teams right now, with the day each joined. From
 * `TenuresUnbroken`, not `Tenures`: the latter starts a new stretch at every new contract or
 * change of standing (Bin's in Bilibili Gaming "began" 2026-01-13, Faker's in T1 2023-08-01),
 * where the unbroken table has the day they came (2022-06-01, 2019-12-08).
 */
export function tenuresUrl(teams: string[]): string {
  return url(
    "TenuresUnbroken",
    { player: "Player", team: "Team", joined: "DateJoin" },
    `IsCurrent='1' AND Team IN (${teams.map(quoted).join(",")})`,
    "Team,DateJoin",
  );
}

/** The day a player joined a team, as the wiki's unbroken stretches have it. */
export function joinedOf(
  rows: LpTenure[],
  team: { name: string; short: string },
  handle: string,
): string | undefined {
  const name = plain(handle);
  const row = rows.find(
    (r) => isTeam(r.team, team) && plain(r.player.replace(/\s*\(.*\)\s*$/, "")) === name,
  );
  return row && /^\d{4}-\d{2}-\d{2}$/.test(row.joined) ? row.joined : undefined;
}

/** One row of the table of who played at an event, with the names asked for in `rostersUrl`. */
export interface LpRoster {
  team: string;
  /** The team's region as the wiki writes it: "KR", "EMEA", "na", "Brazil". */
  region: string;
  page: string;
}

/**
 * The teams of these events, by the wiki's pages for them: who is at an international event
 * once it is drawn up, which confirms the slot each holds. One request holds every page.
 */
export function rostersUrl(pages: string[]): string {
  return url(
    "TournamentRosters",
    { team: "Team", region: "Region", page: "OverviewPage" },
    `OverviewPage IN (${pages.map(quoted).join(",")})`,
    "OverviewPage",
  );
}

/** A team's name without the wiki's note on which team of that name it is: "LYON (2024 American Team)". */
export function plainTeam(name: string): string {
  return name.replace(/\s*\([^)]*\)\s*$/, "").trim();
}

/** One row of the table of roster changes, with the names asked for in `changesUrl`. */
export interface LpChange {
  date: string;
  player: string;
  team: string;
  /** "Join" or "Leave". */
  direction: string;
  role: string;
}

/** Every join and leave the wiki has dated on or after a day, newest first. */
export function changesUrl(since: string): string {
  return url(
    "RosterChanges",
    { date: "Date_Sort", player: "Player", team: "Team", direction: "Direction", role: "Role" },
    `Date_Sort >= ${quoted(since)}`,
    "Date_Sort DESC",
  );
}

/** One row of the table of stretches, with the names asked for in `spansUrl`. */
export interface LpSpan {
  player: string;
  team: string;
  joined: string;
  left: string;
  next: string;
  current: string;
  /** The role the player joined in ("Top", "Head Coach"), from the change that began it. */
  role?: string;
  /** The standing they joined with: "" when playing, "inactive", "sub", "loan"… */
  status?: string;
}

/** The fields of an unbroken stretch, with the role and standing of the change that began it. */
export const SPAN_FIELDS = {
  player: "T.Player",
  team: "T.Team",
  joined: "T.DateJoin",
  left: "T.DateLeave",
  next: "T.NextTeam",
  current: "T.IsCurrent",
  role: "RC.Role",
  status: "RC.Status",
};

/** `TenuresUnbroken` joined to the change that began each stretch, for its role. */
export function joinedUrl(where: string, order: string, offset = 0): string {
  const query = new URLSearchParams({
    action: "cargoquery",
    format: "json",
    tables: "TenuresUnbroken=T,RosterChanges=RC",
    join_on: "T.RosterChangeIdJoin=RC.RosterChangeId",
    fields: Object.entries(SPAN_FIELDS)
      .map(([as, field]) => `${field}=${as}`)
      .join(","),
    where,
    order_by: order,
    limit: "500",
  });
  return `${API}?${query.toString()}${offset ? `&offset=${offset}` : ""}`;
}

/**
 * Every stretch the wiki has of anyone in these teams, ever: when each joined and left, in what
 * role, and where they went. Unbroken: a new contract or a spell as a substitute does not
 * start a new stretch. Ordered so that a team's rows come together; `offset` reads on past 500.
 */
export function spansUrl(teams: string[], offset = 0): string {
  return joinedUrl(`T.Team IN (${teams.map(quoted).join(",")})`, "T.Team,T.DateJoin", offset);
}

/** The name a player goes by, without the wiki's note on which player of that name it is. */
export function plainPlayer(name: string): string {
  return name.replace(/\s*\([^)]*\)\s*$/, "").trim();
}

/** A name written plainly, to compare: "Faker" and "faker" are one. */
export function nameKey(name: string): string {
  return plain(plainPlayer(name));
}

const isDay = (text: string) => /^\d{4}-\d{2}-\d{2}$/.test(text);

/**
 * A team's stretches as Kiming keeps them: the player by `@` and their name, the days the wiki
 * gives, whether they are in the team now, and where they went. A stretch with no day at all
 * says nothing and is left out. `roles` are the roles the wiki's changes gave, by `nameKey`.
 */
export function readSpans(
  rows: LpSpan[],
  team: { name: string; short: string },
  roles: Map<string, string> = new Map(),
): {
  who: string;
  page?: string;
  from?: string;
  to?: string;
  open?: boolean;
  role?: string;
  next?: string;
}[] {
  return rows
    .filter((r) => r.player && isTeam(r.team, team) && (isDay(r.joined) || isDay(r.left)))
    .map((r) => {
      const name = plainPlayer(r.player);
      const role = r.role || roles.get(nameKey(name));
      return {
        who: `@${name}`,
        page: r.player,
        ...(isDay(r.joined) && { from: r.joined }),
        ...(isDay(r.left) && { to: r.left }),
        ...(r.current === "1" && !isDay(r.left) && { open: true }),
        ...(role && { role }),
        ...(r.next && { next: plainTeam(r.next) }),
      };
    });
}
