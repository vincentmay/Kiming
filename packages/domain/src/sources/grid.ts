import type {
  Champion,
  GameResult,
  Match,
  MatchStatus,
  PlayerLine,
  Team,
  Tournament,
} from "../model.ts";
import { isTeam } from "./leaguepedia.ts";
import { sameTeam } from "./lolesports.ts";
import { HOUR } from "../days.ts";

/**
 * League of Legends, and since 2026-11-30 Valorant, as Riot's official esports data has them,
 * served by GRID under its Open Access programme (docs.grid.gg). Nothing here fetches anything;
 * `convex/grid.ts` asks. For Valorant GRID is the record of the same things as for League,
 * as far as its Series State has them for a shooter: each map's name and round score, and the
 * players' kills, deaths, assists and agents (`readValorantGame`).
 *
 * Two of GRID's interfaces are read, both GraphQL, both on the Open Access host:
 *
 * - Central Data (`CENTRAL`): the series of a title between two moments, each with its
 *   tournament, its two teams and the start time Riot set (`SERIES_QUERY`).
 * - Series State (`STATE`): one series as it stands, game by game: who won, which side each
 *   team was on, the kills, the objectives, the draft and every player's line (`STATE_QUERY`).
 *   Open Access has it five minutes behind the game, so it is read once a series is over.
 *
 * Both take the key in the `x-api-key` header of a POST. A refusal comes back as HTTP 200 with
 * `errors` and no `data` (`dataOf`). The files of a series (File Download) are not part of
 * Open Access. Without a key nothing answers, not even a question about the schema, so the
 * queries below follow GRID's API reference and were not tried against the real thing when
 * written; `convex/grid.ts` says how to try them.
 *
 * What GRID is the record for, in League (decided 2026-11-28, with the owner):
 *
 * - The official start time of a series, and its result: who won each game.
 * - What happened in a finished game: the sides, the kills, towers, dragons and barons, the
 *   gold, the length, the draft, and every player's line. Where the lolesports feed or
 *   Leaguepedia say the same, GRID's word stands (`laidOver`).
 *
 * And what it is not:
 *
 * - A game being played. GRID is five minutes behind; the second-by-second view stays with the
 *   lolesports feed (`lolesports.ts`), which the owner accepted while Kiming is non-commercial.
 * - The course of a game (what fell at which minute, the gold lead by the minute): Series
 *   State has the end of a game, not its course, so that stays with the lolesports feed too.
 * - Which events, stages, rounds and brackets there are, and who the teams and players are:
 *   that stays with PandaScore. GRID's series, teams and tournaments are matched to those the
 *   store has (`pickMatch`); nothing is made twice.
 *
 * GRID's terms allow its data to be shown in the app but not handed on in bulk, by an API or
 * an export. So its record is kept apart from the matches (`official` in the store) and laid
 * over them only on the pages about one match or one event, which credit GRID as the terms
 * ask; the snapshot of the world and the calendars keep PandaScore's copy of the same facts.
 * Where the two disagree, the store's daily report says so (`disagreements`, `health.ts`).
 */

export const CENTRAL = "https://api-op.grid.gg/central-data/graphql";
export const STATE = "https://api-op.grid.gg/live-data-feed/series-state/graphql";

/** GRID's id of League of Legends among its titles, as `{ titles { id name } }` answers. */
export const LOL_TITLE = "3";

/**
 * GRID's titles, by id and name. Valorant's id is not written down anywhere Kiming could read
 * without a key, so it is found here by its name, once (`titleOf`).
 */
export const TITLES_QUERY = `{ titles { id name nameShortened } }`;

/** The id of the title whose name or short name matches, from an answer to `TITLES_QUERY`. */
export function titleOf(
  data: { titles?: { id: string; name?: string | null; nameShortened?: string | null }[] } | null,
  name: RegExp,
): string | undefined {
  return data?.titles?.find((t) => name.test(t.name ?? "") || name.test(t.nameShortened ?? ""))?.id;
}

/**
 * One page of the series of a title between two moments, the earliest first. Fifty is the most
 * a page holds. Only real matches (`ESPORTS`): not the loop that plays day and night for testing.
 */
export const seriesQuery = (
  title: string,
) => `query Series($after: String, $from: String!, $to: String!) {
  allSeries(
    first: 50
    after: $after
    filter: {
      titleIds: { in: ["${title}"] }
      types: [ESPORTS]
      startTimeScheduled: { gte: $from, lte: $to }
    }
    orderBy: StartTimeScheduled
    orderDirection: ASC
  ) {
    totalCount
    pageInfo { hasNextPage endCursor }
    edges {
      node {
        id
        startTimeScheduled
        format { name nameShortened }
        tournament { id name nameShortened }
        teams { baseInfo { id name nameShortened logoUrl } }
      }
    }
  }
}`;

/** League's series (`seriesQuery`). */
export const SERIES_QUERY = seriesQuery(LOL_TITLE);

/**
 * One Valorant series as it stands (added 2026-11-30): each map's name, the rounds each team
 * won (`score`), and every player's kills, deaths, assists and agent. Written from GRID's
 * Series State reference and its fields shared by the shooters (CS2's maps and round scores);
 * like the League query it was not tried against the real thing when written, as the key lives
 * only on the deployment. `grid:probe '{"title":"valorant"}'` tries it.
 */
export const VALORANT_STATE_QUERY = `query State($id: ID!) {
  seriesState(id: $id) {
    id
    valid
    started
    finished
    teams { id name won score }
    games {
      sequenceNumber
      started
      finished
      map { name }
      teams {
        id
        name
        won
        score
        kills
        deaths
        players {
          id
          name
          kills
          deaths
          killAssistsGiven
          character { name }
        }
      }
    }
  }
}`;

/** One series as it stands. */
export const STATE_QUERY = `query State($id: ID!) {
  seriesState(id: $id) {
    id
    valid
    started
    finished
    teams { id name won score }
    games {
      sequenceNumber
      started
      finished
      duration
      teams {
        id
        name
        side
        won
        kills
        netWorth
        objectives { id type completionCount }
        players {
          id
          name
          kills
          deaths
          killAssistsGiven
          netWorth
          character { name }
        }
      }
      draftActions {
        sequenceNumber
        type
        drafter { id }
        draftable { name }
      }
    }
  }
}`;

// ---- What GRID answers ----

export interface GridTeamRef {
  id: string;
  name: string;
  nameShortened?: string | null;
  logoUrl?: string | null;
}

export interface GridSeriesNode {
  id: string;
  startTimeScheduled: string;
  format?: { name?: string | null; nameShortened?: string | null } | null;
  tournament?: { id: string; name: string; nameShortened?: string | null } | null;
  teams?: { baseInfo?: GridTeamRef | null }[] | null;
}

export interface GridSeriesPage {
  allSeries?: {
    totalCount?: number;
    pageInfo?: { hasNextPage?: boolean; endCursor?: string | null };
    edges?: { node?: GridSeriesNode | null }[];
  } | null;
}

export interface GridPlayerState {
  id: string;
  name: string;
  kills?: number | null;
  deaths?: number | null;
  killAssistsGiven?: number | null;
  netWorth?: number | null;
  character?: { name?: string | null } | null;
}

export interface GridGameTeam {
  id: string;
  name?: string;
  /** "blue" or "red". */
  side?: string | null;
  won?: boolean | null;
  /** Valorant: the rounds the team won on the map. */
  score?: number | null;
  kills?: number | null;
  deaths?: number | null;
  netWorth?: number | null;
  objectives?: { type: string; completionCount?: number | null }[] | null;
  players?: GridPlayerState[] | null;
}

export interface GridGame {
  sequenceNumber: number;
  started?: boolean | null;
  finished?: boolean | null;
  /** How long the game lasted, as an ISO 8601 duration: "PT31M24.512S". */
  duration?: string | null;
  /** Valorant: the map it was played on. */
  map?: { name?: string | null } | null;
  teams?: GridGameTeam[] | null;
  draftActions?:
    | {
        sequenceNumber?: number | string | null;
        /** "pick" or "ban". */
        type?: string | null;
        drafter?: { id?: string | null } | null;
        draftable?: { name?: string | null } | null;
      }[]
    | null;
}

export interface GridSeriesState {
  id: string;
  valid?: boolean | null;
  started?: boolean | null;
  finished?: boolean | null;
  teams?: { id: string; name?: string; won?: boolean | null; score?: number | null }[] | null;
  games?: GridGame[] | null;
}

/** A GraphQL answer: its data, or nothing where it carries errors or is not one. */
export function dataOf<T>(body: unknown): T | null {
  const answer = body as { data?: T | null; errors?: unknown[] } | null;
  if (!answer || typeof answer !== "object" || answer.errors?.length) return null;
  return answer.data ?? null;
}

// ---- GRID's things as Kiming's ----

/** A GRID team as a Kiming team would name it: its name, its tag, its mark. */
export function mapTeam(team: GridTeamRef): Pick<Team, "name" | "short" | "image"> {
  const short = team.nameShortened?.trim() || team.name;
  return { name: team.name.trim(), short, ...(team.logoUrl && { image: team.logoUrl }) };
}

/** A GRID tournament as Kiming would name the event: "LCK Cup 2027 - Playoffs". */
export function mapTournament(t: {
  name: string;
  nameShortened?: string | null;
}): Pick<Tournament, "name" | "short"> {
  return { name: t.name.trim(), short: t.nameShortened?.trim() || t.name.trim() };
}

/** "Bo3", "best-of-5", "Best of 1": the games a series is played over; one where not said. */
export function bestOfOf(format: GridSeriesNode["format"]): number {
  const text = `${format?.nameShortened ?? ""} ${format?.name ?? ""}`;
  const n = Number(/(\d+)/.exec(text)?.[1]);
  return Number.isInteger(n) && n > 0 && n < 10 ? n : 1;
}

/** A series of GRID's, read: what is needed to find it in the store and to keep it. */
export interface GridSeries {
  id: string;
  tournament: { id: string; name: string; short: string };
  /** The start time Riot set, as Kiming writes instants. */
  scheduledAt: string;
  bestOf: number;
  /** Its two teams, in GRID's order. Absent while a side is still to be decided. */
  teams: { id: string; name: string; short: string; image?: string }[];
}

/** An instant as Kiming writes it, to the second: `2026-11-28T08:00:00Z`. */
const instant = (text: string): string | undefined => {
  const ms = Date.parse(text);
  return Number.isFinite(ms) ? new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z") : undefined;
};

/** A series of GRID's read; null where it has no time or no tournament. */
export function readSeries(node: GridSeriesNode): GridSeries | null {
  const scheduledAt = instant(node.startTimeScheduled);
  if (!node.id || !scheduledAt || !node.tournament?.id) return null;
  const teams = (node.teams ?? []).flatMap((t) =>
    t.baseInfo?.id && t.baseInfo.name ? [{ id: t.baseInfo.id, ...mapTeam(t.baseInfo) }] : [],
  );
  return {
    id: String(node.id),
    tournament: { id: String(node.tournament.id), ...mapTournament(node.tournament) },
    scheduledAt,
    bestOf: bestOfOf(node.format),
    teams,
  };
}

/** Every series of an answer that can be read. */
export function seriesOf(page: GridSeriesPage | null): GridSeries[] {
  return (page?.allSeries?.edges ?? []).flatMap((e) => {
    const read = e.node ? readSeries(e.node) : null;
    return read ? [read] : [];
  });
}

/** Whether a GRID team is the Kiming team, by name or by tag, give or take marks on letters. */
export function isSameTeam(
  theirs: { name: string; short: string },
  ours: { name: string; short: string },
): boolean {
  return sameTeam({ name: theirs.name, code: theirs.short }, ours) || isTeam(theirs.name, ours);
}

/** A match in the store that a GRID series may be: when it is, and who plays it. */
export interface Candidate {
  key: string;
  /** Scheduled start, in milliseconds. */
  at: number;
  sides: { id: string; name: string; short: string }[];
}

/** How far apart a series and its match in the store may be scheduled and still be the same. */
export const NEAR = 3 * HOUR;

/**
 * The match in the store that a GRID series is: the same two teams, scheduled closest to the
 * series and no further than `NEAR` from it. `links` are the GRID teams already known to be a
 * team in the store, by GRID's id; a team not yet linked is recognised by its name.
 *
 * `order` gives, for each side of the match, the index of the GRID team that plays it; GRID
 * may name the two teams the other way round.
 */
export function pickMatch(
  series: GridSeries,
  candidates: Candidate[],
  links: Record<string, string> = {},
): { key: string; order: number[] } | null {
  const [x, y] = series.teams;
  if (!x || !y) return null;
  const at = Date.parse(series.scheduledAt);
  const is = (theirs: GridSeries["teams"][number], ours: Candidate["sides"][number]) => {
    const linked = links[theirs.id];
    return linked ? linked === ours.id : isSameTeam(theirs, ours);
  };
  let best: { key: string; order: number[] } | null = null;
  let off = NEAR;
  for (const c of candidates) {
    const [a, b] = c.sides;
    if (!a || !b || c.sides.length !== 2) continue;
    const distance = Math.abs(c.at - at);
    if (distance > off) continue;
    const order = is(x, a) && is(y, b) ? [0, 1] : is(y, a) && is(x, b) ? [1, 0] : null;
    if (!order) continue;
    best = { key: c.key, order };
    off = distance;
  }
  return best;
}

// ---- A series as it stands ----

/** GRID's record of one series, in Kiming's shapes and by the match's own sides. */
export interface Official {
  /** The start time Riot set. */
  scheduledAt: string;
  status: MatchStatus;
  /** Games won by each side, by the match's sides. */
  score?: number[];
  /** Every game GRID has, by the match's sides. */
  games?: GameResult[];
}

/** "PT31M24.512S": how many seconds. */
export function seconds(duration: string | null | undefined): number | undefined {
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:([\d.]+)S)?$/.exec(duration ?? "");
  if (!m || !duration || duration === "P" || duration === "PT") return undefined;
  const [, d, h, min, s] = m;
  return Math.round(
    Number(d ?? 0) * 86400 + Number(h ?? 0) * 3600 + Number(min ?? 0) * 60 + Number(s ?? 0),
  );
}

const num = (n: number | null | undefined): number | undefined =>
  typeof n === "number" && Number.isFinite(n) ? n : undefined;

/** How many objectives of a kind a team took: towers, dragons (the elder too), barons. */
function took(team: GridGameTeam, kind: "towers" | "dragons" | "barons"): number | undefined {
  const objectives = team.objectives;
  if (!objectives) return undefined;
  const test =
    kind === "towers"
      ? (t: string) => /tower|turret/i.test(t) && !/plate/i.test(t)
      : kind === "dragons"
        ? (t: string) => /drake|dragon/i.test(t)
        : (t: string) => /baron|nashor/i.test(t);
  return objectives
    .filter((o) => test(o.type))
    .reduce((sum, o) => sum + (num(o.completionCount) ?? 0), 0);
}

/** A champion's name as the name its picture is filed under, where that is known. */
function champion(name: string, keys?: Map<string, string>): Champion {
  const key = keys?.get(name.toLowerCase().replace(/[^a-z0-9]/g, ""));
  return key ? { name, key } : { name };
}

/**
 * One game, by the match's sides. `teams` holds GRID's id of the team on each side of the
 * match; a game whose teams are not those two is not read.
 */
export function readGridGame(
  game: GridGame,
  teams: string[],
  art?: { patch?: string; keys?: Map<string, string> },
): GameResult | null {
  const sideOf = (id: string | null | undefined) => teams.indexOf(id ?? "");
  const theirs = game.teams ?? [];
  const bySide = teams.map((id) => theirs.find((t) => t.id === id));
  if (bySide.some((t) => !t) || teams.length !== 2) return null;
  const [one, two] = bySide as [GridGameTeam, GridGameTeam];
  const status: MatchStatus = game.finished ? "finished" : game.started ? "live" : "scheduled";
  const label = `Game ${game.sequenceNumber}`;
  if (status === "scheduled") return { label, status };

  const pair = (pick: (t: GridGameTeam) => number | undefined): number[] | undefined => {
    const [a, b] = [pick(one), pick(two)];
    return a === undefined || b === undefined ? undefined : [a, b];
  };
  const blue = bySide.findIndex((t) => t?.side?.toLowerCase() === "blue");
  const winner = bySide.findIndex((t) => t?.won);
  // GRID does not document the names of League's objectives; they are told by what the names
  // say ("destroyTower", "slayBaron"). A finished game has towers down, so where none are found
  // the names were not understood, and none of the objectives are given rather than noughts.
  const towers = pair((t) => took(t, "towers"));
  const known = !!towers && towers[0]! + towers[1]! > 0;
  const dragons = known ? pair((t) => took(t, "dragons")) : undefined;
  const barons = known ? pair((t) => took(t, "barons")) : undefined;
  const gold = pair((t) => num(t.netWorth));

  const lines: PlayerLine[] = bySide.flatMap((team, side) =>
    (team?.players ?? []).map((p) => ({
      playerId: "",
      handle: p.name,
      side,
      kills: num(p.kills) ?? 0,
      deaths: num(p.deaths) ?? 0,
      assists: num(p.killAssistsGiven) ?? 0,
      gold: num(p.netWorth),
      champion: p.character?.name || undefined,
    })),
  );

  const picks: Champion[][] = [[], []];
  const bans: Champion[][] = [[], []];
  const actions = [...(game.draftActions ?? [])].sort(
    (x, y) => Number(x.sequenceNumber ?? 0) - Number(y.sequenceNumber ?? 0),
  );
  for (const action of actions) {
    const side = sideOf(action.drafter?.id);
    const name = action.draftable?.name;
    if (side < 0 || !name) continue;
    const list = action.type?.toLowerCase() === "ban" ? bans : picks;
    list[side]!.push(champion(name, art?.keys));
  }

  return {
    label,
    status,
    ...(status === "finished" && winner >= 0 && { winner }),
    ...(blue >= 0 && { firstSide: blue }),
    ...(status === "finished" && { clock: seconds(game.duration) }),
    scores: pair((t) => num(t.kills)),
    ...(known &&
      towers &&
      dragons &&
      barons &&
      gold && { objectives: { towers, dragons, barons, gold } }),
    ...(lines.length && { lines }),
    ...(picks.some((p) => p.length) && { draft: { patch: art?.patch, picks, bans } }),
  };
}

/**
 * One Valorant map, by the match's sides (`teams`, as for `readGridGame`): its name where GRID
 * gives one, who won it, the rounds each side won, and every player's line with the agent
 * played. A map whose teams are not those two is not read.
 */
export function readValorantGame(game: GridGame, teams: string[]): GameResult | null {
  const theirs = game.teams ?? [];
  const bySide = teams.map((id) => theirs.find((t) => t.id === id));
  if (bySide.some((t) => !t) || teams.length !== 2) return null;
  const status: MatchStatus = game.finished ? "finished" : game.started ? "live" : "scheduled";
  const label = game.map?.name?.trim() || `Map ${game.sequenceNumber}`;
  if (status === "scheduled") return { label, status };
  const [one, two] = bySide as [GridGameTeam, GridGameTeam];
  const [a, b] = [num(one.score), num(two.score)];
  const winner = bySide.findIndex((t) => t?.won);
  const lines: PlayerLine[] = bySide.flatMap((team, side) =>
    (team?.players ?? []).map((p) => ({
      playerId: "",
      handle: p.name,
      side,
      kills: num(p.kills) ?? 0,
      deaths: num(p.deaths) ?? 0,
      assists: num(p.killAssistsGiven) ?? 0,
      champion: p.character?.name || undefined,
    })),
  );
  return {
    label,
    status,
    ...(status === "finished" && winner >= 0 && { winner }),
    ...(a !== undefined && b !== undefined && { scores: [a, b] }),
    ...(lines.length && { lines }),
  };
}

/**
 * A series as it stands, by the match's sides (`teams`: GRID's id of the team on each side).
 * Only what GRID says is written; nothing is guessed. `game` is the store's name of the game;
 * League where not said.
 */
export function readState(
  state: GridSeriesState,
  teams: string[],
  scheduledAt: string,
  art?: { patch?: string; keys?: Map<string, string> },
  game?: string,
): Official {
  const status: MatchStatus = state.finished ? "finished" : state.started ? "live" : "scheduled";
  const series = teams.map((id) => state.teams?.find((t) => t.id === id));
  const score = series.every((t) => typeof t?.score === "number")
    ? series.map((t) => t!.score!)
    : undefined;
  const games = [...(state.games ?? [])]
    .sort((x, y) => x.sequenceNumber - y.sequenceNumber)
    .flatMap((g) => {
      const read = game === "valorant" ? readValorantGame(g, teams) : readGridGame(g, teams, art);
      return read ? [read] : [];
    });
  return {
    scheduledAt,
    status,
    ...(score && { score }),
    ...(games.length && { games }),
  };
}

// ---- GRID's record and the match ----

/** What a list needs of a game; the inside of a game is for the page about one match. */
const INSIDE = ["lines", "draft", "objectives", "events", "lead"] as const;

/** A record with the inside of its games left out, for a page about a whole event. */
export function lightOfficial<T extends Official>(record: T): T {
  if (!record.games) return record;
  return {
    ...record,
    games: record.games.map((g) => {
      const rest = { ...g };
      for (const part of INSIDE) delete rest[part];
      return rest;
    }),
  };
}

const plain = (text: string | undefined) => (text ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

/** A game called only by its number: "Map 2", "Game 3". */
const NUMBERED = /^(map|game) \d+$/i;

/**
 * The match with GRID's record laid over it, as the pages about one match or one event show it.
 *
 * - The start time is GRID's: Riot's own.
 * - A game GRID has finished is GRID's: who won, the sides, the kills, the objectives, the
 *   length, the draft and the players' lines. A line keeps the player the store already knew
 *   by that name (Leaguepedia's), and a champion keeps the name its picture is filed under.
 *   What GRID does not have of a game (what fell when, the gold lead by the minute) is kept.
 * - A series GRID has finished is finished.
 *
 * A match the viewer keeps to watch later (`veiled`) is not given any result here; the veil is
 * laid over again afterwards anyway. A game being played is left to the live feed.
 */
export function laidOver(match: Match, official: Official): Match {
  const scheduledAt = official.scheduledAt;
  const games = official.games ?? [];
  if (match.veiled || official.status !== "finished" || !games.length) {
    return scheduledAt === match.scheduledAt || match.status !== "scheduled"
      ? match
      : { ...match, scheduledAt };
  }
  const merged: GameResult[] = [];
  const count = Math.max(match.games.length, games.length);
  for (let i = 0; i < count; i++) {
    const ours = match.games[i];
    const theirs = games[i];
    if (!theirs || theirs.status !== "finished") {
      if (ours) merged.push(ours);
      continue;
    }
    if (!ours) {
      merged.push(theirs);
      continue;
    }
    const known = new Map((ours.lines ?? []).map((l) => [plain(l.handle), l.playerId]));
    const keys = new Map(
      [...(ours.draft?.picks ?? []), ...(ours.draft?.bans ?? [])]
        .flat()
        .flatMap((c) => (c.key ? [[plain(c.name), c.key] as const] : [])),
    );
    const keyed = (list: Champion[][]) =>
      list.map((side) =>
        side.map((c) =>
          c.key || !keys.get(plain(c.name)) ? c : { ...c, key: keys.get(plain(c.name)) },
        ),
      );
    merged.push({
      ...ours,
      // A map's name (Valorant's) where the store has only its number.
      label: NUMBERED.test(ours.label) && !NUMBERED.test(theirs.label) ? theirs.label : ours.label,
      status: "finished",
      winner: theirs.winner ?? ours.winner,
      firstSide: theirs.firstSide ?? ours.firstSide,
      clock: theirs.clock ?? ours.clock,
      scores: theirs.scores ?? ours.scores,
      objectives: theirs.objectives ?? ours.objectives,
      lines: theirs.lines
        ? theirs.lines.map((l) => ({
            ...l,
            playerId: l.playerId || known.get(plain(l.handle)) || "",
            // The roles GRID does not give, where the store knew the player's.
            role: l.role ?? ours.lines?.find((o) => plain(o.handle) === plain(l.handle))?.role,
          }))
        : ours.lines,
      draft: theirs.draft
        ? {
            patch: theirs.draft.patch ?? ours.draft?.patch,
            picks: keyed(theirs.draft.picks),
            bans: theirs.draft.bans.some((b) => b.length)
              ? keyed(theirs.draft.bans)
              : (ours.draft?.bans ?? theirs.draft.bans),
          }
        : ours.draft,
    });
  }
  return { ...match, scheduledAt, status: "finished", games: merged };
}

/** How far a start time may be from Riot's before it counts as a disagreement. */
const LATE = 15 * 60 * 1000;

/**
 * Where the match in the store and GRID's record of it disagree, in plain words; empty where
 * they agree. Only what both say is compared: a start time while the match is still to be
 * played, and once both have it over, who won each game.
 */
export function disagreements(match: Match, official: Official): string[] {
  const out: string[] = [];
  if (
    match.status === "scheduled" &&
    official.status === "scheduled" &&
    Math.abs(Date.parse(match.scheduledAt) - Date.parse(official.scheduledAt)) > LATE
  )
    out.push(`start ${match.scheduledAt}, officially ${official.scheduledAt}`);
  if (match.status === "finished" && official.status === "finished") {
    const ours = match.games.filter((g) => g.status === "finished").map((g) => g.winner);
    const theirs = (official.games ?? [])
      .filter((g) => g.status === "finished")
      .map((g) => g.winner);
    if (theirs.length && ours.join() !== theirs.join())
      out.push(`games won by ${ours.join("") || "-"}, officially ${theirs.join("") || "-"}`);
  }
  return out;
}
