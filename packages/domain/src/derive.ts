import type {
  Colors,
  Competitor,
  Discipline,
  DisciplineId,
  Follow,
  Match,
  Player,
  PlayerLine,
  Stage,
  Stint,
  Team,
  Tournament,
  World,
} from "./model.ts";
import { lapse } from "./freshness.ts";
import { signatureOf } from "./signature.ts";

/** Indexed, read-only view over a World with the derivations every surface needs. */
export class Atlas {
  readonly world: World;
  private readonly competitorById = new Map<string, Competitor>();
  private readonly tournamentById = new Map<string, Tournament>();
  private readonly matchById = new Map<string, Match>();
  private readonly disciplineById = new Map<DisciplineId, Discipline>();
  /** The team each player is on now; built the first time it is asked for. */
  private teamNow?: Map<string, string>;
  /** Each player's own pair, worked out the first time it is asked for. */
  private readonly signed = new Map<string, Colors>();

  constructor(given: World) {
    for (const t of given.tournaments) this.tournamentById.set(t.id, t);
    // A match its source still calls under way long after it can have ended is not shown as
    // live anywhere (`lapse`). Done here, as every reading of the world, a match read whole
    // for its page included, comes through here.
    const matches = lapse(
      given.matches,
      (m) => this.tournamentById.get(m.tournamentId)?.discipline,
      Date.parse(given.now),
    );
    const world = matches === given.matches ? given : { ...given, matches: [...matches] };
    this.world = world;
    for (const c of world.competitors) this.competitorById.set(c.id, c);
    for (const m of world.matches) this.matchById.set(m.id, m);
    for (const d of world.allDisciplines ?? world.disciplines) this.disciplineById.set(d.id, d);
  }

  discipline(id: DisciplineId): Discipline {
    const d = this.disciplineById.get(id);
    if (!d) throw new Error(`Unknown discipline ${id}`);
    return d;
  }

  competitor(id: string | null | undefined): Competitor | undefined {
    return id ? this.competitorById.get(id) : undefined;
  }

  team(id: string): Team | undefined {
    const c = this.competitorById.get(id);
    return c?.kind === "team" ? c : undefined;
  }

  player(id: string): Player | undefined {
    const c = this.competitorById.get(id);
    return c?.kind === "player" ? c : undefined;
  }

  tournament(id: string): Tournament | undefined {
    return this.tournamentById.get(id);
  }

  match(id: string): Match | undefined {
    return this.matchById.get(id);
  }

  tournamentOf(match: Match): Tournament {
    const t = this.tournamentById.get(match.tournamentId);
    if (!t) throw new Error(`Match ${match.id} references unknown tournament`);
    return t;
  }

  stageOf(match: Match): Stage {
    const stage = this.tournamentOf(match).stages.find((s) => s.id === match.stageId);
    if (!stage) throw new Error(`Match ${match.id} references unknown stage`);
    return stage;
  }

  roundOf(match: Match) {
    return this.stageOf(match).rounds.find((r) => r.id === match.roundId);
  }

  matchesOf(tournamentId: string): Match[] {
    return this.world.matches.filter((m) => m.tournamentId === tournamentId);
  }

  stageMatches(stage: Stage): Match[] {
    return stage.rounds.flatMap((r) =>
      r.matchIds.map((id) => this.matchById.get(id)).filter(isDefined),
    );
  }

  matchesFor(competitorId: string): Match[] {
    return this.world.matches
      .filter((m) => m.sides.some((s) => s.competitorId === competitorId))
      .sort(byTime);
  }

  live(): Match[] {
    return this.world.matches.filter((m) => m.status === "live").sort(byTime);
  }

  upcoming(after = this.world.now): Match[] {
    return this.world.matches
      .filter((m) => m.status === "scheduled" && m.scheduledAt >= after)
      .sort(byTime);
  }

  recent(before = this.world.now): Match[] {
    return this.world.matches
      .filter((m) => m.status === "finished" && m.scheduledAt <= before)
      .sort((a, b) => byTime(b, a));
  }

  /** Every match touching something the viewer follows. */
  isFollowed(match: Match): boolean {
    return this.world.follows.some((f) => this.touches(match, f));
  }

  /**
   * Whether a match belongs to one follow: its event, or one of its competitors. Never a game in
   * My games: that is interest, which puts the game's matches first (`gamesOf` in the app), not
   * news, which makes every one of them the viewer's own.
   */
  touches(match: Match, f: Follow): boolean {
    switch (f.kind) {
      case "tournament":
        return f.id === match.tournamentId;
      case "discipline":
        return false;
      case "team":
      case "player":
        return match.sides.some((s) => s.competitorId === f.id) || this.rosterTouches(match, f.id);
      case "organization":
        return match.sides.some((s) => {
          const c = this.competitor(s.competitorId);
          return c?.kind === "team" && c.orgId === f.id;
        });
    }
  }

  /** True when the viewer follows this team's organisation, and so the team with it. */
  followsOrgOf(id: string | null | undefined): boolean {
    const c = id ? this.competitor(id) : undefined;
    return (
      c?.kind === "team" &&
      !!c.orgId &&
      this.world.follows.some((f) => f.kind === "organization" && f.id === c.orgId)
    );
  }

  /** True when the viewer follows this competitor directly, through its organisation, or as a current roster member. */
  followsCompetitor(id: string | null | undefined): boolean {
    if (!id) return false;
    const c = this.competitor(id);
    return this.world.follows.some((f) => {
      if ((f.kind === "team" || f.kind === "player") && f.id === id) return true;
      if (f.kind === "organization" && c?.kind === "team" && c.orgId === f.id) return true;
      if (f.kind === "player") return this.teamOf(f.id) === id;
      return false;
    });
  }

  /**
   * The team a player is on now. Every page asks this for every match and every follow, so the
   * answer is looked up, not searched for among all stints each time.
   */
  private teamOf(playerId: string): string | undefined {
    if (!this.teamNow) {
      this.teamNow = new Map();
      for (const s of this.world.stints) {
        if (!s.to && !this.teamNow.has(s.playerId)) this.teamNow.set(s.playerId, s.teamId);
      }
    }
    return this.teamNow.get(playerId);
  }

  private rosterTouches(match: Match, playerId: string): boolean {
    const teamId = this.teamOf(playerId);
    return !!teamId && match.sides.some((s) => s.competitorId === teamId);
  }

  stints(teamId: string): Stint[] {
    return this.world.stints
      .filter((s) => s.teamId === teamId)
      .sort((a, b) => (a.from ?? "").localeCompare(b.from ?? ""));
  }

  roster(teamId: string): { stint: Stint; player: Player }[] {
    return this.stints(teamId)
      .filter((s) => !s.to)
      .map((stint) => ({ stint, player: this.player(stint.playerId) }))
      .filter((r): r is { stint: Stint; player: Player } => !!r.player);
  }

  name(id: string | null | undefined): string {
    const c = this.competitor(id);
    if (!c) return "TBD";
    return c.kind === "team" ? c.name : c.handle;
  }

  short(id: string | null | undefined): string {
    const c = this.competitor(id);
    if (!c) return "TBD";
    return c.kind === "team" ? c.short : c.handle;
  }

  colors(id: string | null | undefined): Colors {
    const c = this.competitor(id);
    if (!c) return { primary: "#6b6b70", secondary: "#2a2a2e" };
    if (c.kind === "player") return this.signature(c);
    return (
      c.colors ?? { primary: this.discipline(c.discipline).palette.accent, secondary: "#1a1a1e" }
    );
  }

  /** A player's own pair: the one a source gives, or else their signature (`signature.ts`). */
  signature(player: Player): Colors {
    let pair = this.signed.get(player.id);
    if (!pair) {
      pair = player.colors ?? signatureOf(player);
      this.signed.set(player.id, pair);
    }
    return pair;
  }
}

function isDefined<T>(v: T | undefined): v is T {
  return v !== undefined;
}

export function byTime(a: Match, b: Match): number {
  return a.scheduledAt.localeCompare(b.scheduledAt);
}

/** Series score per side: maps won, or chess points (½ for a draw). */
export function seriesScore(match: Match): number[] {
  const score = match.sides.map(() => 0);
  for (const g of match.games) {
    if (g.status !== "finished" || g.winner === undefined) continue;
    if (g.points) {
      for (let i = 0; i < score.length; i++) score[i]! += g.points[i] ?? 0;
    } else if (g.winner === "draw") {
      for (let i = 0; i < score.length; i++) score[i]! += 0.5;
    } else {
      score[g.winner]! += 1;
    }
  }
  return score;
}

/**
 * The places of a field (a cup, a race) that are known, best first, as side indices and places
 * counted from 1. A ranking shorter than the field lists only those out of a knockout, the best
 * of them first, below whoever is not in it (`Match.ranking`): its first is not first, but
 * next after all of those. Kept so even once the match is over: a source that stopped reading
 * before the last were placed has not said who won.
 */
export function fieldPlaces(
  match: Pick<Match, "ranking" | "sides">,
): { index: number; place: number }[] {
  const order = match.ranking ?? [];
  const above = Math.max(0, match.sides.length - order.length);
  return order.map((index, at) => ({ index, place: above + at + 1 }));
}

/**
 * The side of a field that won, where that is known: the first of a whole ranking, or the one
 * left when all but one are out. None while more than one have no place.
 */
function fieldWinner(match: Pick<Match, "ranking" | "sides">): number | undefined {
  const order = match.ranking ?? [];
  const left = match.sides.length - order.length;
  if (left <= 0) return order[0];
  if (left > 1) return undefined;
  const placed = new Set(order);
  const index = match.sides.findIndex((_, i) => !placed.has(i));
  return index >= 0 ? index : undefined;
}

export function winnerOf(match: Match): number | "draw" | undefined {
  // A result the viewer keeps back is not known here, whatever is left of it.
  if (match.status !== "finished" || match.veiled) return undefined;
  if (match.ranking) return fieldWinner(match);
  // A match that went to an armageddon is won there, whatever the points before it say: by
  // whoever wins that game, and by Black if it is drawn.
  const last = match.games.at(-1);
  if (match.sides.length === 2 && last?.status === "finished" && /armageddon/i.test(last.label)) {
    if (typeof last.winner === "number") return last.winner;
    if (last.winner === "draw" && last.firstSide !== undefined) return 1 - last.firstSide;
  }
  const s = seriesScore(match);
  if (s.length === 2 && s[0] === s[1]) return "draw";
  let best = 0;
  for (let i = 1; i < s.length; i++) if (s[i]! > s[best]!) best = i;
  return best;
}

export function liveGame(match: Match) {
  return match.games.find((g) => g.status === "live");
}

export function formatPoints(n: number): string {
  const whole = Math.floor(n);
  const half = n - whole >= 0.5;
  if (!half) return String(whole);
  return whole === 0 ? "½" : `${whole}½`;
}

export interface SwissRecord {
  competitorId: string;
  wins: number;
  losses: number;
  /** Outcome per round, in order. */
  path: ("W" | "L")[];
  status: "advanced" | "eliminated" | "alive";
  /** Seed order the stage started with. */
  seed: number;
}

export function swissRecords(atlas: Atlas, stage: Stage, seeds: string[]): SwissRecord[] {
  const wins = stage.rules?.winsToAdvance ?? 3;
  const losses = stage.rules?.lossesToExit ?? 3;
  const records = new Map<string, SwissRecord>(
    seeds.map((id, i) => [
      id,
      { competitorId: id, wins: 0, losses: 0, path: [], status: "alive", seed: i + 1 },
    ]),
  );
  for (const round of stage.rounds) {
    for (const id of round.matchIds) {
      const m = atlas.match(id);
      if (!m || m.status !== "finished") continue;
      const w = winnerOf(m);
      if (typeof w !== "number") continue;
      m.sides.forEach((side, i) => {
        const r = side.competitorId ? records.get(side.competitorId) : undefined;
        if (!r) return;
        if (i === w) {
          r.wins++;
          r.path.push("W");
        } else {
          r.losses++;
          r.path.push("L");
        }
        if (r.wins >= wins) r.status = "advanced";
        else if (r.losses >= losses) r.status = "eliminated";
      });
    }
  }
  return [...records.values()].sort(
    (a, b) => b.wins - a.wins || a.losses - b.losses || a.seed - b.seed,
  );
}

export interface Standing {
  competitorId: string;
  played: number;
  points: number;
  wins: number;
  draws: number;
  losses: number;
  /** Sonneborn–Berger: sum of beaten opponents' points plus half of drawn opponents'. */
  tiebreak: number;
  /** Result against each opponent: 1, 0.5, 0, or null when unplayed. */
  versus: Map<string, number | null>;
  rank: number;
}

export function roundRobinStandings(
  atlas: Atlas,
  stage: Stage,
  participantIds: string[],
): Standing[] {
  const table = new Map<string, Standing>(
    participantIds.map((id) => [
      id,
      {
        competitorId: id,
        played: 0,
        points: 0,
        wins: 0,
        draws: 0,
        losses: 0,
        tiebreak: 0,
        versus: new Map(participantIds.filter((o) => o !== id).map((o) => [o, null])),
        rank: 0,
      },
    ]),
  );
  for (const m of atlas.stageMatches(stage)) {
    if (m.status !== "finished" || m.veiled) continue;
    const [a, b] = m.sides.map((s) => s.competitorId);
    if (!a || !b) continue;
    const [sa, sb] = seriesScore(m);
    const ra = table.get(a)!;
    const rb = table.get(b)!;
    ra.played++;
    rb.played++;
    ra.points += sa!;
    rb.points += sb!;
    ra.versus.set(b, sa!);
    rb.versus.set(a, sb!);
    if (sa === sb) {
      ra.draws++;
      rb.draws++;
    } else if (sa! > sb!) {
      ra.wins++;
      rb.losses++;
    } else {
      rb.wins++;
      ra.losses++;
    }
  }
  for (const row of table.values()) {
    let sb = 0;
    for (const [opp, res] of row.versus) {
      if (res === null) continue;
      sb += res * table.get(opp)!.points;
    }
    row.tiebreak = sb;
  }
  const rows = [...table.values()].sort((x, y) => y.points - x.points || y.tiebreak - x.tiebreak);
  rows.forEach((r, i) => {
    const prev = rows[i - 1];
    r.rank = prev && prev.points === r.points && prev.tiebreak === r.tiebreak ? prev.rank : i + 1;
  });
  return rows;
}

/** Recent form, newest first: W, L or D for each finished match whose result is not kept back. */
export function form(atlas: Atlas, competitorId: string, count = 5): ("W" | "L" | "D")[] {
  return atlas
    .matchesFor(competitorId)
    .filter((m) => m.status === "finished" && !m.veiled)
    .reverse()
    .slice(0, count)
    .map((m) => {
      const w = winnerOf(m);
      if (w === "draw") return "D";
      const idx = m.sides.findIndex((s) => s.competitorId === competitorId);
      return w === idx ? "W" : "L";
    });
}

export interface PlayerTotals {
  games: number;
  kills: number;
  deaths: number;
  assists: number;
  adr?: number;
  rating?: number;
  /** Rocket League, where the lines have them: goals, saves and shots, and the average score. */
  goals?: number;
  saves?: number;
  shots?: number;
  score?: number;
}

/** Totals for one player across a set of matches (all games with per-player lines). */
export function playerTotals(matches: Match[], playerId: string): PlayerTotals | undefined {
  const lines = matches.flatMap((m) =>
    m.games.flatMap((g) => g.lines?.filter((l) => l.playerId === playerId) ?? []),
  );
  if (!lines.length) return undefined;
  const sum = (f: (l: (typeof lines)[number]) => number) => lines.reduce((s, l) => s + f(l), 0);
  const withAdr = lines.filter((l) => l.adr !== undefined);
  const withRating = lines.filter((l) => l.rating !== undefined);
  return {
    games: lines.length,
    kills: sum((l) => l.kills),
    deaths: sum((l) => l.deaths),
    assists: sum((l) => l.assists),
    adr: withAdr.length ? withAdr.reduce((s, l) => s + l.adr!, 0) / withAdr.length : undefined,
    rating: withRating.length
      ? withRating.reduce((s, l) => s + l.rating!, 0) / withRating.length
      : undefined,
    ...rocketTotals(lines),
  };
}

/** Goals, saves and shots summed over the lines that have them, and the score per game. */
function rocketTotals(lines: PlayerLine[]): Partial<PlayerTotals> {
  const rocket = lines.filter((l) => l.goals !== undefined);
  if (!rocket.length) return {};
  const sum = (f: (l: (typeof rocket)[number]) => number | undefined) =>
    rocket.reduce((s, l) => s + (f(l) ?? 0), 0);
  return {
    goals: sum((l) => l.goals),
    saves: sum((l) => l.saves),
    shots: sum((l) => l.shots),
    score: Math.round(sum((l) => l.score) / rocket.length),
  };
}

export type TournamentStatus = "upcoming" | "live" | "completed";

export function tournamentStatus(atlas: Atlas, t: Tournament, now: number): TournamentStatus {
  const start = Date.parse(`${t.start}T00:00:00Z`);
  const end = Date.parse(`${t.end}T23:59:59Z`);
  if (now > end) return "completed";
  if (now < start) return "upcoming";
  const ms = atlas.matchesOf(t.id);
  if (ms.length && ms.every((m) => m.status === "finished")) {
    // Rounds that are listed with nothing in them yet are still to be played.
    const more = t.stages.some((s) => s.rounds.some((r) => !r.matchIds.length));
    return more ? "live" : "completed";
  }
  return "live";
}

/** Champion of a completed event, when known. */
export function champion(t: Tournament): string | undefined {
  return t.placements?.find((p) => p.rank === 1)?.competitorIds[0];
}
