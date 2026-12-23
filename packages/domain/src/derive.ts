import type {
  Colors,
  Competitor,
  Discipline,
  DisciplineId,
  Follow,
  GameResult,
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

  /** The same world with these teams and players put in, where it lacks them. */
  with(competitors: Competitor[]): Atlas {
    const missing = competitors.filter((c) => !this.competitorById.has(c.id));
    if (!missing.length) return this;
    return new Atlas({ ...this.world, competitors: [...this.world.competitors, ...missing] });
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
        return this.playing(match).includes(f.id) || this.rosterTouches(match, f.id);
      case "organization":
        return this.playing(match).some((id) => {
          const c = this.competitor(id);
          return c?.kind === "team" && c.orgId === f.id;
        });
    }
  }

  /**
   * Who plays a match, and who may: a slot decided by a result the viewer keeps hidden counts
   * for each who could have taken it, so that the match stays theirs without saying who did.
   */
  private playing(match: Match): string[] {
    return match.sides.flatMap((s) => (s.competitorId ? [s.competitorId] : (s.maybe ?? [])));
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
    return !!teamId && this.playing(match).includes(teamId);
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
    return c.kind === "team" ? c.name : (this.initialled().get(c.id) ?? c.handle);
  }

  private initials?: Map<string, string>;

  /**
   * Chess players go by their surname. Where another of the same surname is about as strong, or
   * stronger, it says too little, and an initial goes before it ("J. Van Foreest"); the whole
   * name where the initials are the same as well.
   */
  private initialled(): Map<string, string> {
    if (this.initials) return this.initials;
    const out = new Map<string, string>();
    const by = new Map<string, Player[]>();
    for (const c of this.world.competitors)
      if (c.kind === "player" && c.discipline === "chess") {
        const had = by.get(c.handle);
        if (had) had.push(c);
        else by.set(c.handle, [c]);
      }
    for (const [handle, all] of by) {
      if (all.length < 2) continue;
      for (const p of all) {
        if (!p.name?.endsWith(` ${handle}`)) continue;
        const others = all.filter(
          (o) => o.name !== p.name && (o.rating?.value ?? 0) >= (p.rating?.value ?? 0) - 200,
        );
        if (!others.length) continue;
        const same = others.some((o) => o.name?.[0] === p.name![0]);
        out.set(p.id, same ? p.name : `${p.name[0]}. ${handle}`);
      }
    }
    return (this.initials = out);
  }

  short(id: string | null | undefined): string {
    const c = this.competitor(id);
    if (!c) return "TBD";
    return c.kind === "team" ? c.short : this.name(id);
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

function byTime(a: Match, b: Match): number {
  return a.scheduledAt.localeCompare(b.scheduledAt);
}

/** The kind of a game its label names: "Rapid" of "Game 6 | Rapid", else the label itself. */
const kindOf = (g: GameResult) => (g.label.split("|")[1] ?? g.label).trim().toLowerCase();

/**
 * A chess match played in sets, each its blitz, its rapid and so on for points: how many sets
 * each side won, an armageddon after them counting as one. A set ends where a kind of game
 * comes round again.
 */
function setsWon(match: Match): number[] {
  const sets: GameResult[][] = [];
  let seen = new Set<string>();
  for (const [i, g] of match.games.entries()) {
    const kind = kindOf(g);
    const fresh = !i || kind !== kindOf(match.games[i - 1]!);
    if (!i || (fresh && seen.has(kind)) || ARMAGEDDON.test(g.label)) {
      sets.push([]);
      seen = new Set();
    }
    seen.add(kind);
    sets.at(-1)!.push(g);
  }
  const score = match.sides.map(() => 0);
  for (const games of sets) {
    const points = pointsOf(match.sides.length, games);
    if (points[0] === points[1]) continue;
    score[points[0]! > points[1]! ? 0 : 1]! += 1;
  }
  return score;
}

const ARMAGEDDON = /armageddon/i;

/**
 * Series score per side: maps won, or chess points (½ for a draw). Where the points of a match
 * played in sets read against whoever won it, the sets are the score.
 */
export function seriesScore(match: Match): number[] {
  const score = pointsOf(match.sides.length, match.games);
  const last = match.games.at(-1);
  if (
    score.length === 2 &&
    last?.status === "finished" &&
    ARMAGEDDON.test(last.label) &&
    typeof last.winner === "number" &&
    score[last.winner]! < score[1 - last.winner]!
  )
    return setsWon(match);
  return score;
}

/** What games gave each side: the points a game says it was worth, else one and half for a draw. */
function pointsOf(sides: number, games: GameResult[]): number[] {
  const score = Array.from({ length: sides }, () => 0);
  for (const g of games) {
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
  if (match.sides.length === 2 && last?.status === "finished" && ARMAGEDDON.test(last.label)) {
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

interface SwissRecord {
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

interface Standing {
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

/**
 * Recent form, newest first: W, L or D for each finished match whose result is not kept back;
 * with `before`, of those that began before then.
 */
export function form(
  atlas: Atlas,
  competitorId: string,
  count = 5,
  before?: string,
): ("W" | "L" | "D")[] {
  return atlas
    .matchesFor(competitorId)
    .filter((m) => m.status === "finished" && !m.veiled && (!before || m.scheduledAt < before))
    .reverse()
    .slice(0, count)
    .map((m) => {
      const w = winnerOf(m);
      if (w === "draw") return "D";
      const idx = m.sides.findIndex((s) => s.competitorId === competitorId);
      return w === idx ? "W" : "L";
    });
}

interface PlayerTotals {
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

/** Totals for one player over the finished games of these matches that have per-player lines. */
export function playerTotals(matches: Match[], playerId: string): PlayerTotals | undefined {
  const lines = matches.flatMap((m) =>
    m.games.flatMap((g) =>
      g.status === "finished" ? (g.lines?.filter((l) => l.playerId === playerId) ?? []) : [],
    ),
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

type TournamentStatus = "upcoming" | "live" | "completed";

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

/**
 * The last day of an event. A source may give the day after; with every match at hand played,
 * it is the day of the last of them.
 */
export function lastDayOf(atlas: Atlas, event: { id: string; end: string }): string {
  const end = event.end.slice(0, 10);
  const matches = atlas.matchesOf(event.id).filter((m) => !m.withdrawn && !m.lapsed);
  if (!matches.length || matches.some((m) => m.status !== "finished")) return end;
  const last = matches
    .map((m) => m.scheduledAt.slice(0, 10))
    .sort()
    .at(-1)!;
  return last < end ? last : end;
}
