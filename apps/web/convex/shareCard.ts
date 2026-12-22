// What the picture and the preview of a shared page say: a match, a team, a player, an event, a
// club, two sides compared, a ranking or a season, read from the store into a few lines. Drawn
// by shareDraw.ts.
//
// Every fact here is one the store holds, read the way the app reads it; a fact the store does
// not have is left out, never guessed. The reads go by index and are bounded, and one `Reader`
// keeps what it has read, so that the cards drawn ahead together (`share.stale`) share them.
import {
  type Competitor,
  type Discipline,
  type Match,
  type Organization,
  type Ranking,
  type Team,
  type Tournament,
  formatPoints,
  seriesScore,
  signatureOf,
  winnerOf,
} from "@bearing/domain";
import { CLUB_ORGS, SEASONS, type Season, clubKey, seasonById } from "@bearing/domain/seasons";
import { type ShareKind, pictureUrl, standingUrl } from "@bearing/domain/share";
import type { QueryCtx } from "./_generated/server";
import { stored } from "./meetings";

/** One side of a match, or the one a page is about. */
export interface ShareFace {
  name: string;
  /** Letters for a disc, where there is no picture. */
  short: string;
  /** #rrggbb: the glow in the sky, and the disc without a picture. */
  color?: string;
  /** The letters' colour on that disc. */
  ink?: string;
  person?: boolean;
  /** Where the picture is; the renderer fetches it. */
  image?: string;
  /** Lost the match: drawn a little faded. */
  lost?: boolean;
  /** A line under the name: a chess player's title and rating. */
  line?: string;
  /** How far their colour reaches into the sky and how strong it is, as on the page's top card. */
  glow?: [number, number];
}

/** One fact in the row under a name: a figure or a word, and what it is. */
export interface ShareFact {
  value: string;
  label: string;
  /** A small mark beside the value: a player's team, a club's team in a game. */
  image?: string;
  /** True for the day only: said in the preview's words, left out of the picture. */
  today?: boolean;
}

/** One place of a ranking's first three. */
export interface SharePlace {
  rank: number;
  face: ShareFace;
  /** The rating or the points. */
  value: string;
}

export interface ShareCard {
  kind: ShareKind;
  /** For the page's title and description in a preview. */
  title: string;
  description: string;
  /** What the picture shows, in words, for whoever cannot see it. */
  alt: string;
  /** A person's page is a profile to the sites that read previews; everything else a website. */
  type?: "profile";
  /** The line over the card: game, event, stage. */
  eyebrow: string;
  state?: "live" | "final" | "upcoming";
  /** Its day and time, in UTC: a match's, or an event's that is still to come. */
  when?: string;
  sides?: ShareFace[];
  score?: [string, string];
  scoreLine?: string;
  /** How many games a match is over at most. */
  bestOf?: number;
  hero?: ShareFace;
  name?: string;
  sub?: string;
  facts?: ShareFact[];
  podium?: SharePlace[];
}

/**
 * How the pictures are drawn and stored. Part of every fingerprint, so that a change to the
 * drawing, or to the file format, has every picture drawn again rather than an old one served.
 */
export const LOOK = "jpeg-3";

/** Ten minutes: the clock a card is read at is rounded to this, so that one asked for twice
 * in a few minutes is the same card. */
export const TICK = 10 * 60_000;

/** Three hours: a match still marked as to come this long after its time is taken as delayed. */
export const LATE = 3 * 3_600_000;
/** How far ahead a team's next match is looked for. */
const AHEAD = 21 * 86_400_000;
const STAFF = /coach|manager|analyst/i;
/** League's positions, top to support: how its line-ups are written. */
const POSITIONS = ["top", "jun", "jng", "mid", "bot", "adc", "sup"];

/** The matches of tiers S to B still to come in the three weeks after `now`, in order. A row is
 * small, its games not played yet; the bound is for a chess open whose boards are all set. */
export async function matchesAhead(ctx: QueryCtx, now: number): Promise<Match[]> {
  const rows = await ctx.db
    .query("matches")
    .withIndex("by_minor_and_live_and_at", (q) =>
      q
        .eq("minor", undefined)
        .eq("live", false)
        .gte("at", now - LATE)
        .lt("at", now + AHEAD),
    )
    .take(1500);
  return rows.map((r) => r.doc as Match).filter((m) => m.status === "scheduled" && !m.withdrawn);
}

type Rating = {
  team: string;
  game: string;
  name: string;
  rating: number;
  rank?: number;
  league?: string;
};

/**
 * Reads the store for the cards, each thing once. `now` is passed in, rounded, rather than read
 * from the clock, so that a card asked for twice in a few minutes is the same card.
 */
export class Reader {
  private kept = new Map<string, Promise<unknown>>();
  constructor(
    readonly ctx: QueryCtx,
    readonly now: number,
    /** The matches ahead of the one page this reads for, where they are known. */
    private readonly known?: Match[],
  ) {}

  private once<T>(key: string, read: () => Promise<T>): Promise<T> {
    let found = this.kept.get(key) as Promise<T> | undefined;
    if (!found) {
      found = read();
      this.kept.set(key, found);
    }
    return found;
  }

  competitor(id: string): Promise<Competitor | undefined> {
    return this.once(`c:${id}`, async () => {
      const row = await this.ctx.db
        .query("competitors")
        .withIndex("by_key", (q) => q.eq("key", id))
        .first();
      return row?.doc as Competitor | undefined;
    });
  }

  tournament(id: string): Promise<Tournament | undefined> {
    return this.once(`t:${id}`, async () => {
      const row = await this.ctx.db
        .query("tournaments")
        .withIndex("by_key", (q) => q.eq("key", id))
        .first();
      return row?.doc as Tournament | undefined;
    });
  }

  match(id: string): Promise<Match | undefined> {
    return this.once(`m:${id}`, async () => {
      const row = await this.ctx.db
        .query("matches")
        .withIndex("by_key", (q) => q.eq("key", id))
        .first();
      return row?.doc as Match | undefined;
    });
  }

  /** The games, a handful of rows. */
  disciplines(): Promise<Discipline[]> {
    return this.once("d", async () =>
      (await this.ctx.db.query("disciplines").take(20)).map((d) => d.doc as Discipline),
    );
  }

  async discipline(id: string): Promise<Discipline | undefined> {
    return (await this.disciplines()).find((d) => d.id === id);
  }

  /** Kiming's rating of a team, where it has one. */
  rating(team: string): Promise<Rating | null> {
    return this.once(`r:${team}`, () =>
      this.ctx.db
        .query("ratings")
        .withIndex("by_team", (q) => q.eq("team", team))
        .first(),
    );
  }

  /** A league's name, by PandaScore's id: "LCK". */
  league(key: string): Promise<string | undefined> {
    return this.once(`l:${key}`, async () => {
      const row = await this.ctx.db
        .query("leagues")
        .withIndex("by_key", (q) => q.eq("key", key))
        .first();
      return row?.name;
    });
  }

  /** A team's region as Valve's standings name it: "europe". */
  region(team: string): Promise<string | undefined> {
    return this.once(`g:${team}`, async () => {
      const row = await this.ctx.db
        .query("regions")
        .withIndex("by_team", (q) => q.eq("team", team))
        .first();
      return row?.region;
    });
  }

  /** A team's series of this calendar year, as Kiming's ratings count them. */
  record(team: string): Promise<{ season: string; played: number; won: number } | null> {
    const season = String(new Date(this.now).getUTCFullYear());
    return this.once(`s:${team}`, async () => {
      const row = await this.ctx.db
        .query("ratingSeasons")
        .withIndex("by_team_and_season", (q) => q.eq("team", team).eq("season", season))
        .first();
      return row && row.played > 0 ? { season, played: row.played, won: row.won } : null;
    });
  }

  /** The team a player is on now, where the store knows. */
  teamNow(player: string): Promise<string | undefined> {
    return this.once(`p:${player}`, async () => {
      const stints = await this.ctx.db
        .query("stints")
        .withIndex("by_doc_playerId", (q) => q.eq("doc.playerId", player))
        .take(50);
      return stints.find((s) => !s.doc.to)?.doc.teamId;
    });
  }

  /** The players on a team now, staff left out, as the app's line-up lists them. */
  roster(team: string): Promise<Competitor[]> {
    return this.once(`o:${team}`, async () => {
      const stints = await this.ctx.db
        .query("stints")
        .withIndex("by_doc_teamId", (q) => q.eq("doc.teamId", team))
        .take(60);
      const out: Competitor[] = [];
      for (const s of stints) {
        if (s.doc.to || STAFF.test(s.doc.role)) continue;
        const p = await this.competitor(s.doc.playerId);
        if (p?.kind === "player") out.push(p);
      }
      // In the order of the positions where the game has them (League's), else as listed.
      const at = (p: Competitor) => {
        const role = p.kind === "player" ? (p.role ?? "").toLowerCase() : "";
        const i = POSITIONS.findIndex((x) => role.startsWith(x));
        return i < 0 ? POSITIONS.length : i;
      };
      return out.sort((x, y) => at(x) - at(y));
    });
  }

  /**
   * The matches of tiers S to B still to come in the next three weeks, in order: where a
   * team's next match is found. A few hundred small rows at most, unless whoever asks for one
   * team's card has its matches at hand already (`known`, `seo.coming`).
   */
  ahead(): Promise<Match[]> {
    if (this.known) return Promise.resolve(this.known);
    return this.once("ahead", () => matchesAhead(this.ctx, this.now));
  }

  /** The organisations the store and the season rules know by name. */
  organizations(): Promise<Organization[]> {
    return this.once("orgs", async () => {
      const own = (await this.ctx.db.query("organizations").take(200)).map((o) => o.doc);
      return [...own, ...CLUB_ORGS.filter((o) => !own.some((x) => x.id === o.id))];
    });
  }

  /** The rankings somebody else keeps. */
  rankings(): Promise<Ranking[]> {
    return this.once("rankings", async () =>
      (await this.ctx.db.query("rankings").take(100)).map((r) => r.doc as Ranking),
    );
  }

  /** The official ranking somebody else keeps for a game, where the store has one. */
  async ranking(game: string): Promise<Ranking | undefined> {
    return (await this.rankings()).find((r) => r.discipline === game && r.entries.length > 0);
  }
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Sun 29 Nov": a picture has no viewer's clock to follow, so days are UTC days. */
function day(iso: string): string {
  const d = new Date(iso);
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/** "Sun 29 Nov, 07:00 UTC". */
function utc(iso: string): string {
  const d = new Date(iso);
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${day(iso)}, ${hh}:${mm} UTC`;
}

/** "24 Nov – 11 Dec 2026". */
function span(start: string, end: string): string {
  const a = new Date(start);
  const b = new Date(end);
  const dm = (d: Date) => `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
  if (a.toISOString().slice(0, 10) === b.toISOString().slice(0, 10))
    return `${dm(a)} ${a.getUTCFullYear()}`;
  return a.getUTCFullYear() === b.getUTCFullYear()
    ? `${dm(a)} – ${dm(b)} ${b.getUTCFullYear()}`
    : `${dm(a)} ${a.getUTCFullYear()} – ${dm(b)} ${b.getUTCFullYear()}`;
}

/** "Mar 2027": a step whose days are not announced yet is said by its month alone. */
function month(iso: string): string {
  const d = new Date(iso);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** A country's name in English, from its code; FIDE's and the home nations' codes too. */
function countryName(code: string | undefined): string | undefined {
  if (!code) return undefined;
  const other: Record<string, string> = {
    FID: "FIDE",
    ENG: "England",
    SCO: "Scotland",
    WLS: "Wales",
  };
  const known = other[code.toUpperCase()];
  if (known) return known;
  if (!/^[a-z]{2}$/i.test(code)) return undefined;
  try {
    const name = new Intl.DisplayNames("en", { type: "region" }).of(code.toUpperCase());
    return name && name !== code.toUpperCase() ? name : undefined;
  } catch {
    return undefined;
  }
}

/** "Mid", "Jungle": a role as the line-up writes it, with a capital. */
function roleName(role: string | undefined): string | undefined {
  const plain = role?.trim();
  return plain ? `${plain[0]!.toUpperCase()}${plain.slice(1)}` : undefined;
}

/** "a, b and c". */
function listed(words: string[]): string {
  return words.length < 2
    ? (words[0] ?? "")
    : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
}

function hex(color: string | undefined): string | undefined {
  return color && /^#[0-9a-f]{6}$/i.test(color) ? color : undefined;
}

function plain(c: Competitor): string {
  return c.kind === "team" ? c.name.replace(/^Team /, "") : c.handle;
}

/** A player's letters on a disc: the first and last name's ("MC"), else the handle's first two. */
function initials(c: Competitor & { kind: "player" }): string {
  const words = (c.name ?? "").split(/\s+/).filter((w) => /^\p{L}/u.test(w));
  return words.length >= 2
    ? `${words[0]![0]}${words.at(-1)![0]}`.toUpperCase()
    : c.handle.slice(0, 2).toUpperCase();
}

function faceOf(c: Competitor): ShareFace {
  return {
    name: plain(c),
    short: c.kind === "team" ? c.short : initials(c),
    // A player's colour is their own, as the app draws them: the one a source gives, else their
    // signature (`signature.ts` in the domain).
    color: hex(c.kind === "player" ? (c.colors ?? signatureOf(c)).primary : c.colors?.primary),
    person: c.kind === "player",
    image: c.kind === "team" ? (c.imageDark ?? c.image) : c.image,
    line:
      c.kind === "player" && (c.title || c.rating)
        ? [c.title, c.rating?.value].filter(Boolean).join(" · ")
        : undefined,
  };
}

/** A team's mark, for a small one beside a fact. */
function markOf(c: Competitor | undefined): string | undefined {
  return c?.kind === "team" ? (c.imageDark ?? c.image) : undefined;
}

/** The facts as one line of a description: "LCK · #4 in Kiming's rating". */
function said(...parts: (string | undefined | false)[]): string {
  return parts.filter(Boolean).join(" · ");
}

async function matchCard(r: Reader, id: string): Promise<ShareCard | null> {
  const match = await r.match(id);
  if (!match) return null;
  const event = await r.tournament(match.tournamentId);
  if (!event) return null;
  const discipline = await r.discipline(event.discipline);
  const stage = event.stages.find((s) => s.id === match.stageId);
  const round = stage?.rounds.find((x) => x.id === match.roundId);
  const sides: ShareFace[] = [];
  for (const side of match.sides.slice(0, 2)) {
    const c = side.competitorId ? await r.competitor(side.competitorId) : undefined;
    sides.push(
      c ? faceOf(c) : { name: side.placeholder ?? "To be decided", short: "?", color: undefined },
    );
  }
  if (sides.length < 2) return null;
  const chess = event.discipline === "chess";
  if (chess) {
    // At the board the colours are the pieces' in the game being played, or the next one.
    const game =
      match.games.find((g) => g.status === "live") ??
      match.games.find((g) => g.status === "scheduled") ??
      match.games[0];
    const white = game?.firstSide;
    if (white === 0 || white === 1)
      sides.forEach((s, i) => {
        s.color = i === white ? "#ffffff" : "#000000";
        s.ink = i === white ? "#000000" : "#ffffff";
      });
  }
  const state =
    match.status === "live" ? "live" : match.status === "finished" ? "final" : "upcoming";
  // A match of several games between two of them: under way, though nothing is being played.
  const next = match.games.findIndex((g) => g.status === "scheduled");
  const between = state === "upcoming" && match.games.some((g) => g.status === "finished");
  const won = winnerOf(match);
  if (typeof won === "number") sides.forEach((s, i) => (s.lost = i !== won));
  // The winner's colour fills the sky; before the start both wait; while it is on both glow.
  sides.forEach((s, i) => {
    s.glow =
      typeof won === "number"
        ? i === won
          ? [1.15, 1]
          : [0.6, 0.16]
        : state === "live" || between
          ? [1, 0.8]
          : [0.8, 0.5];
  });
  const series = seriesScore(match);
  const single = match.bestOf === 1;
  const lone = single ? match.games[0] : undefined;
  // One map or game: its own score where it has one (13–9); else the series.
  const figures =
    lone?.scores && lone.scores.length >= 2 && !chess ? lone.scores : series.slice(0, 2);
  const live = match.games.findIndex((g) => g.status === "live");
  const unit = discipline?.unit.one ?? "game";
  const Unit = `${unit[0]!.toUpperCase()}${unit.slice(1)}`;
  const score: [string, string] | undefined =
    state === "upcoming" && !between
      ? undefined
      : [formatPoints(figures[0] ?? 0), formatPoints(figures[1] ?? 0)];
  // What is still to come has its time in the badge over the card; the middle says how long,
  // or, between two games, which one is next.
  const scoreLine = between
    ? `${Unit} ${next + 1} next`
    : state === "upcoming"
      ? match.bestOf > 1
        ? `Best of ${match.bestOf}`
        : undefined
      : state === "live" && live >= 0
        ? `${Unit} ${live + 1}` +
          (chess && match.games[live]?.chess ? ` · move ${match.games[live]!.chess!.move}` : "")
        : match.bestOf > 1
          ? `Best of ${match.bestOf}`
          : undefined;
  // The stage, and the round where it says more than "Round".
  const where = [
    stage?.name,
    round?.name && round.name !== stage?.name && !/^round$/i.test(round.name.trim())
      ? round.name
      : undefined,
  ]
    .filter(Boolean)
    .join(" · ");
  const [a, b] = sides as [ShareFace, ShareFace];
  const result = between
    ? `${a.name} ${score![0]}–${score![1]} ${b.name}; ${unit} ${next + 1} on ${utc(match.scheduledAt)}`
    : state === "upcoming"
      ? `${utc(match.scheduledAt)}${match.bestOf > 1 ? ` · Best of ${match.bestOf}` : ""}`
      : `${state === "live" ? "Live" : "Final"}: ${a.name} ${score![0]}–${score![1]} ${b.name}`;
  return {
    kind: "match",
    title: `${a.name} vs ${b.name} · ${event.name}`,
    description: `${result}. ${said(discipline?.name, event.name, where)}.`,
    alt: score
      ? `${a.name} ${score[0]}–${score[1]} ${b.name}, ${state === "live" ? "live" : state === "final" ? "final" : "so far"}, ${event.name}`
      : `${a.name} vs ${b.name}, ${utc(match.scheduledAt)}, ${event.name}`,
    eyebrow: said(discipline?.short ?? discipline?.name, event.name, where),
    state,
    when: utc(match.scheduledAt),
    sides,
    score,
    scoreLine,
    bestOf: match.bestOf,
  };
}

/**
 * A team's next match: whom against, and when. Not one being played: a preview and its picture
 * are kept for hours, and "playing now" would be said long after it was over.
 */
async function nextOf(
  r: Reader,
  team: string,
): Promise<{ against: string; at: string } | undefined> {
  const m = (await r.ahead()).find((x) => x.sides.some((s) => s.competitorId === team));
  if (!m) return undefined;
  const other = m.sides.find((s) => s.competitorId !== team);
  const c = other?.competitorId ? await r.competitor(other.competitorId) : undefined;
  // A side still to be decided is not named: the event is, which is true.
  // A long name gives way to the team's tag, as in the app's lists: "KCB", not "Karmine Corp Blue".
  const name = c ? plain(c) : undefined;
  const against = c
    ? c.kind === "team" && name!.length > 10
      ? c.short
      : name!
    : ((await r.tournament(m.tournamentId))?.short ?? other?.placeholder ?? "");
  if (!against) return undefined;
  return { against, at: m.scheduledAt };
}

/** Where a team plays: its league (LCK), its region as Valve names it, or its own region. */
async function placeOf(r: Reader, c: Team, rating: Rating | null): Promise<string | undefined> {
  if (rating?.league?.startsWith("ps-league-")) {
    const name = await r.league(rating.league);
    if (name) return name;
  }
  const region = (await r.region(c.id)) ?? c.region;
  return region ? `${region[0]!.toUpperCase()}${region.slice(1)}` : undefined;
}

async function teamCard(r: Reader, c: Team): Promise<ShareCard> {
  const discipline = await r.discipline(c.discipline);
  const game = discipline?.name ?? "";
  const hero = faceOf(c);
  const [rating, record, next, roster] = await Promise.all([
    r.rating(c.id),
    r.record(c.id),
    nextOf(r, c.id),
    r.roster(c.id),
  ]);
  const place = await placeOf(r, c, rating);
  const rank = rating?.rank;
  const lost = record ? record.played - record.won : 0;
  const facts: ShareFact[] = [
    rank ? { value: `#${rank}`, label: "Kiming rating" } : undefined,
    next ? { value: next.against, label: `Next · ${day(next.at)}`, today: true } : undefined,
    record
      ? {
          value: `${formatPoints(record.won)}–${formatPoints(lost)}`,
          label: `Series in ${record.season}`,
          today: true,
        }
      : undefined,
  ].filter((f): f is ShareFact => !!f);
  // A line-up of two to seven is a line-up; more is a club's whole list, and says less.
  const lineup =
    roster.length >= 2 && roster.length <= 7 ? roster.map((p) => plain(p)).join(" · ") : undefined;
  return {
    kind: "team",
    title: `${hero.name} · ${game}`,
    description: `${said(
      hero.name,
      place,
      rank ? `#${rank} in Kiming's ${game} rating` : undefined,
      next ? `Next: ${next.against}, ${utc(next.at)}` : undefined,
      record ? `${formatPoints(record.won)}–${formatPoints(lost)} in ${record.season}` : undefined,
      lineup ? `Line-up: ${lineup.replaceAll(" · ", ", ")}` : undefined,
    )}.`,
    alt: `${hero.name}, ${game}${rank ? `: #${rank} in Kiming's rating` : ""}${next ? `, next vs ${next.against}` : ""}`,
    eyebrow: said(game, place),
    hero: { ...hero, line: undefined },
    sub: lineup,
    facts,
  };
}

async function playerCard(r: Reader, c: Competitor & { kind: "player" }): Promise<ShareCard> {
  const discipline = await r.discipline(c.discipline);
  const game = discipline?.name ?? "";
  const hero = faceOf(c);
  const teamId = await r.teamNow(c.id);
  const team = teamId ? await r.competitor(teamId) : undefined;
  // A chess player signed to an esports organisation plays for it (Team Liquid, Falcons).
  const org =
    !team && c.orgId ? (await r.organizations()).find((o) => o.id === c.orgId) : undefined;
  const club = team ? plain(team) : org?.name;
  const country = countryName(c.country);
  const role = roleName(c.role);
  const rating = c.rating
    ? { value: String(c.rating.value), label: `${c.rating.system} rating` }
    : undefined;
  const facts: ShareFact[] = [
    rating,
    club
      ? { value: club, label: c.discipline === "chess" ? "Plays for" : "Team", image: markOf(team) }
      : undefined,
    role && !rating ? { value: role, label: "Role" } : undefined,
    country ? { value: country, label: "Country" } : undefined,
  ]
    .filter((f): f is ShareFact => !!f)
    .slice(0, 3);
  const name = c.name && c.name !== c.handle ? c.name : undefined;
  const sub = said(name, c.title);
  return {
    kind: "player",
    type: "profile",
    title: `${hero.name} · ${game}`,
    description: `${said(
      name ? `${hero.name} (${name})` : hero.name,
      c.title,
      club,
      role,
      country,
      rating ? `${rating.label} ${rating.value}` : undefined,
      game,
    )}.`,
    alt: [hero.name, club, role, country, rating && `${rating.label} ${rating.value}`, game]
      .filter(Boolean)
      .join(", "),
    eyebrow: game,
    hero: { ...hero, line: undefined },
    sub: sub || undefined,
    facts,
  };
}

async function competitorCard(r: Reader, id: string): Promise<ShareCard | null> {
  const c = await r.competitor(id);
  if (!c) return null;
  return c.kind === "team" ? teamCard(r, c) : playerCard(r, c);
}

async function tournamentCard(r: Reader, id: string): Promise<ShareCard | null> {
  const t = await r.tournament(id);
  if (!t) return null;
  const discipline = await r.discipline(t.discipline);
  const state =
    r.now < Date.parse(t.start)
      ? "upcoming"
      : r.now > Date.parse(t.end) + 86_400_000
        ? "final"
        : "live";
  const place = t.location
    ? [...new Set([t.location.city, countryName(t.location.country) ?? t.location.country])]
        .filter(Boolean)
        .join(", ")
    : "";
  const who = discipline?.competitor === "player" ? "players" : "teams";
  // The winner, once the event says who it is: the first place of its final order.
  const first = t.placements?.find((p) => p.rank === 1 && p.competitorIds.length === 1);
  const winner =
    state !== "upcoming" && first ? await r.competitor(first.competitorIds[0]!) : undefined;
  const prize = t.prize
    ? new Intl.NumberFormat("en", {
        style: "currency",
        currency: t.prize.currency,
        notation: "compact",
      }).format(t.prize.amount)
    : undefined;
  const facts: ShareFact[] = [
    winner ? { value: plain(winner), label: "Winner", image: markOf(winner) } : undefined,
    t.participantIds.length ? { value: String(t.participantIds.length), label: who } : undefined,
    prize ? { value: prize, label: "Prize money" } : undefined,
  ].filter((f): f is ShareFact => !!f);
  const duel = await duelOf(r, t, discipline);
  if (duel)
    return {
      kind: "tournament",
      title: `${t.name} · ${discipline?.name ?? ""}`,
      description: `${said(t.name, span(t.start, t.end), place, duel.said)}.`,
      alt: `${t.name}: ${duel.said}`,
      eyebrow: said(discipline?.name, t.name, place),
      state,
      when: state === "upcoming" ? span(t.start, t.end) : undefined,
      sides: duel.sides,
      score: duel.score,
      scoreLine: duel.line,
    };
  return {
    kind: "tournament",
    title: `${t.name} · ${discipline?.name ?? ""}`,
    description: `${said(
      t.name,
      span(t.start, t.end),
      place,
      winner ? `Won by ${plain(winner)}` : undefined,
      t.participantIds.length ? `${t.participantIds.length} ${who}` : undefined,
      prize ? `${prize} prize money` : undefined,
    )}.`,
    alt: `${t.name}, ${span(t.start, t.end)}${winner ? `, won by ${plain(winner)}` : ""}`,
    eyebrow: said(discipline?.name, span(t.start, t.end), place),
    state,
    when: state === "upcoming" ? span(t.start, t.end) : undefined,
    hero: {
      name: t.name,
      short: (discipline?.short ?? t.short).slice(0, 3).toUpperCase(),
      image: t.image,
      color: hex(t.colors?.primary),
    },
    name: t.name,
    facts,
  };
}

/**
 * An event between two alone (a world championship match): the two face to face, with the
 * organiser's score where its table has one.
 */
async function duelOf(
  r: Reader,
  t: Tournament,
  discipline: Discipline | undefined,
): Promise<{ sides: ShareFace[]; score?: [string, string]; line?: string; said: string } | null> {
  if (t.participantIds.length !== 2) return null;
  const both = await Promise.all(t.participantIds.map((id) => r.competitor(id)));
  if (!both[0] || !both[1]) return null;
  const sides = both.map((c) => ({ ...faceOf(c!), glow: [1, 0.8] as [number, number] }));
  const rows = both.map((c) => t.standings?.find((s) => s.competitorId === c!.id));
  const played = Math.max(...rows.map((s) => s?.played ?? 0));
  const [a, b] = sides as [ShareFace, ShareFace];
  if (!rows[0] || !rows[1] || !played) return { sides, said: `${a.name} vs ${b.name}` };
  const score: [string, string] = [formatPoints(rows[0].score), formatPoints(rows[1].score)];
  const unit = played === 1 ? (discipline?.unit.one ?? "game") : (discipline?.unit.many ?? "games");
  const line = `After ${played} ${unit}`;
  return {
    sides,
    score,
    line,
    said: `${a.name} ${score[0]}–${score[1]} ${b.name}, ${line.toLowerCase()}`,
  };
}

/** The words the store's search is asked for an organisation's teams: its name, plainly. */
function searchWords(name: string): string {
  return name
    .replace(/\b(team|esports?|e-sports|gaming|club|estar|clan|gg)\b/gi, " ")
    .replace(/-/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * An organisation and its teams, found as the app finds them (`orgs.ts`): a known one by its id
 * or its plain name, or one made of the teams that play under the name. A team that points to
 * an organisation counts first; the others belong to it by the name they play under.
 */
async function orgOf(
  r: Reader,
  id: string,
): Promise<{
  name: string;
  colors?: Organization["colors"];
  image?: string;
  teams: Team[];
  signed: number;
} | null> {
  const key = clubKey(id);
  const known = (await r.organizations()).find(
    (o) => o.id === id || (key && (clubKey(o.name) === key || clubKey(o.id) === key)),
  );
  const ownId = known?.id ?? id;
  const pointed = await r.ctx.db
    .query("competitors")
    .withIndex("by_doc_orgId", (q) => q.eq("doc.orgId", ownId))
    .take(40);
  const words = searchWords(known?.name ?? id);
  const found = words
    ? await r.ctx.db
        .query("competitors")
        .withSearchIndex("search_doc_name", (q) => q.search("doc.name", words))
        .take(40)
    : [];
  const keys = new Set([clubKey(known?.name ?? ""), key].filter(Boolean));
  const teams = new Map<string, Team>();
  for (const row of [...pointed, ...found]) {
    const c = row.doc as Competitor;
    if (c.kind !== "team") continue;
    if (c.orgId ? c.orgId === ownId : keys.has(clubKey(c.name))) teams.set(c.id, c);
  }
  const signed = pointed.filter((row) => (row.doc as Competitor).kind === "player").length;
  const list = [...teams.values()];
  const name =
    known?.name ??
    list
      .filter((t) => !t.orgId)
      .map((t) => t.name)
      .sort((x, y) => y.length - x.length)[0];
  if (!name || (!list.length && !signed && !known)) return null;
  return {
    name,
    colors: known?.colors,
    image: known?.image ?? known?.imageDark,
    teams: list,
    signed,
  };
}

async function orgCard(r: Reader, id: string): Promise<ShareCard | null> {
  const org = await orgOf(r, id);
  if (!org) return null;
  const order = (await r.disciplines()).map((d) => d.id as string);
  const teams = [...org.teams].sort(
    (x, y) =>
      order.indexOf(x.discipline) - order.indexOf(y.discipline) || x.name.localeCompare(y.name),
  );
  // One team a game: the first, which is the main one more often than not.
  const byGame = new Map<string, Team>();
  for (const t of teams) if (!byGame.has(t.discipline)) byGame.set(t.discipline, t);
  // The mark: the club's own, else its best-drawn team's, as the app draws the club.
  const flagship = [...teams].sort(
    (x, y) =>
      (y.image ? 2 : 0) + (y.imageDark ? 1 : 0) - ((x.image ? 2 : 0) + (x.imageDark ? 1 : 0)),
  )[0];
  const facts: ShareFact[] = [];
  const games: string[] = [];
  const ranked: string[] = [];
  for (const [game, team] of byGame) {
    const d = await r.discipline(game);
    const rank = (await r.rating(team.id))?.rank;
    games.push(d?.name ?? game);
    if (rank) ranked.push(`#${rank} in ${d?.short ?? game}`);
    facts.push({
      value: d?.short ?? game,
      label: rank ? `#${rank} Kiming rating` : (d?.name ?? game),
      image: markOf(team),
    });
  }
  if (org.signed && !byGame.has("chess")) {
    games.push("Chess");
    facts.push({
      value: "Chess",
      label: `${org.signed} ${org.signed === 1 ? "player" : "players"}`,
    });
  }
  const short = org.name
    .replace(/^Team /, "")
    .split(/[\s.]+/)
    .map((w) => w[0] ?? "")
    .join("")
    .slice(0, 3)
    .toUpperCase();
  return {
    kind: "org",
    title: `${org.name} · Club`,
    description: `${org.name}${games.length ? ` plays ${listed(games)}` : ""}${ranked.length ? ` (${ranked.join(", ")} in Kiming's rating)` : ""}.`,
    alt: `${org.name}${games.length ? `: ${listed(games)}` : ""}`,
    eyebrow: games.length > 1 ? `Club · ${games.length} games` : "Club",
    hero: {
      name: org.name,
      short,
      image: org.image ?? (flagship ? markOf(flagship) : undefined),
      color: hex(org.colors?.primary) ?? hex(flagship?.colors?.primary),
    },
    name: org.name,
    facts: facts.slice(0, 4),
  };
}

/** "T1 · Mid": the team a player is on now and their role, as far as the store knows. */
async function teamLine(
  r: Reader,
  c: Competitor & { kind: "player" },
): Promise<string | undefined> {
  const team = await r.teamNow(c.id);
  const name = team ? await r.competitor(team) : undefined;
  return said(name && plain(name), roleName(c.role)) || undefined;
}

/** `a~b`, or `org~a~b` for two clubs. */
export function compareIds(id: string): { a: string; b: string; org: boolean } | null {
  const parts = id.split("~");
  if (parts.length === 3 && parts[0] === "org") return { a: parts[1]!, b: parts[2]!, org: true };
  if (parts.length === 2) return { a: parts[0]!, b: parts[1]!, org: false };
  return null;
}

async function compareCard(r: Reader, id: string): Promise<ShareCard | null> {
  const ids = compareIds(id);
  if (!ids || !ids.a || !ids.b || ids.a === ids.b) return null;
  if (ids.org) {
    const [x, y] = await Promise.all([orgCard(r, ids.a), orgCard(r, ids.b)]);
    if (!x?.hero || !y?.hero) return null;
    const sides = [x.hero, y.hero].map((h) => ({ ...h, glow: [1, 0.8] as [number, number] }));
    return {
      kind: "compare",
      title: `${x.hero.name} vs ${y.hero.name} · Compare`,
      description: `${x.hero.name} and ${y.hero.name} side by side: their teams, players and places in every game.`,
      alt: `${x.hero.name} and ${y.hero.name}, side by side`,
      eyebrow: "Compare · Clubs",
      sides,
    };
  }
  const [a, b] = await Promise.all([r.competitor(ids.a), r.competitor(ids.b)]);
  if (!a || !b) return null;
  const sides = await Promise.all(
    [a, b].map(async (c) => ({
      ...faceOf(c),
      glow: [1, 0.8] as [number, number],
      // A player of a team game is told by their team and role, a chess player by title and rating.
      ...(c.kind === "player" && !c.rating ? { line: await teamLine(r, c) } : {}),
    })),
  );
  const games = await Promise.all([r.discipline(a.discipline), r.discipline(b.discipline)]);
  const game = games[0]?.id === games[1]?.id ? games[0]?.name : undefined;
  // What is on record between them, as the page shows it (`meetings.between`).
  const met = await stored(r.ctx, a.id, b.id);
  const wins = met.filter((m) => m.winner === 0).length;
  const losses = met.filter((m) => m.winner === 1).length;
  const record = wins + losses > 0;
  const series = a.kind === "team" ? "series" : "games";
  const [x, y] = sides as [ShareFace, ShareFace];
  return {
    kind: "compare",
    title: `${x.name} vs ${y.name} · Compare`,
    description: `${x.name} and ${y.name} side by side${game ? ` in ${game}` : ""}${
      record ? `. Head to head: ${x.name} ${wins}–${losses} ${y.name}` : ""
    }.`,
    alt: `${x.name} and ${y.name}, side by side${record ? `: ${wins}–${losses} head to head` : ""}`,
    eyebrow: said("Compare", game),
    sides,
    score: record ? [String(wins), String(losses)] : undefined,
    scoreLine: record ? `Head to head, ${wins + losses} ${series}` : undefined,
  };
}

/** A group of Kiming's rating by its name: "Tier A", or a league's own ("LCK"). */
async function groupName(r: Reader, key: string): Promise<string> {
  const tier = /^tier:(\w)$/.exec(key)?.[1];
  return tier ? `Tier ${tier.toUpperCase()}` : ((await r.league(key)) ?? "League");
}

/** `lol`, `lol~kiming`, `cs2~official`, `lol~ps-league-293`, `cs2~tier:a`. */
export function rankingIds(id: string): {
  game: string;
  by?: "kiming" | "official";
  league?: string;
} {
  const [game = "", rest] = id.split("~");
  if (rest === "kiming" || rest === "official") return { game, by: rest };
  if (rest && /^(tier:[a-e]|ps-league-\d+)$/.test(rest)) return { game, league: rest };
  return { game };
}

async function rankingCard(r: Reader, id: string): Promise<ShareCard | null> {
  const { game, by, league } = rankingIds(id);
  const d = await r.discipline(game);
  if (!d) return null;
  const theirs = await r.ranking(game);
  // The page opens on the ranking somebody else keeps, where there is one, unless it is asked
  // for Kiming's own or for one group of it (`ranking.tsx`).
  const own = league || by === "kiming" || !theirs;
  let places: { id: string; name: string; rank: number; value: string }[] = [];
  let name = "";
  let about = "";
  let asOf: string | undefined;
  let group: string | undefined;
  if (own) {
    const rows = league
      ? await r.ctx.db
          .query("ratings")
          .withIndex("by_game_and_league_and_rank", (q) =>
            q.eq("game", d.id).eq("league", league).gte("rank", 1),
          )
          .take(3)
      : await r.ctx.db
          .query("ratings")
          .withIndex("by_game_and_rank", (q) => q.eq("game", d.id).gte("rank", 1))
          .take(3);
    places = rows.map((x, i) => ({
      id: x.team,
      name: x.name,
      rank: x.rank ?? i + 1,
      value: `Rating ${x.rating}`,
    }));
    name = "Kiming rating";
    group = league ? await groupName(r, league) : undefined;
    about = "Kiming's own estimate from every map played";
  } else if (theirs) {
    places = theirs.entries.slice(0, 3).map((e, i) => ({
      id: e.competitorId,
      name: e.name ?? "",
      rank: e.rank ?? i + 1,
      value: `${e.points.toLocaleString("en")} points`,
    }));
    name = theirs.title.replace(/\s*·?\s*\d{4}-\d{2}-\d{2}$/, "");
    const dated = /(\d{4}-\d{2}-\d{2})$/.exec(theirs.title)?.[1];
    asOf = dated ? span(dated, dated) : undefined;
    about = asOf ? `As of ${asOf}` : "";
  }
  if (!places.length) return null;
  const podium: SharePlace[] = [];
  for (const p of places) {
    const c = p.id ? await r.competitor(p.id) : undefined;
    const face = c ? faceOf(c) : { name: p.name, short: p.name.slice(0, 2).toUpperCase() };
    podium.push({ rank: p.rank, face: { ...face, name: c ? face.name : p.name }, value: p.value });
  }
  const top = podium.map((p) => `${p.rank}. ${p.face.name}`).join(", ");
  return {
    kind: "ranking",
    title: `${name} · ${d.name}`,
    description: `${said(d.name, group, name)}${asOf ? `, as of ${asOf}` : ""}: ${top}.`,
    alt: `${[name, group, d.name].filter(Boolean).join(", ")}: ${top}`,
    eyebrow: said(d.name, group),
    name,
    sub: about || undefined,
    podium,
  };
}

/** Where a season stands at `now`: its step under way, else the next one, else over. */
function seasonNow(season: Season, now: number) {
  const steps = season.steps.filter((s) => !s.hidden);
  const at = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
  const current = steps.find((s) => at(s.start) <= now && now < at(s.end) + 86_400_000);
  const next = steps.find((s) => at(s.start) > now);
  return { steps, current, next };
}

async function seasonCard(r: Reader, id: string): Promise<ShareCard | null> {
  const season = seasonById(id, SEASONS);
  if (!season) return null;
  const { steps, current, next } = seasonNow(season, r.now);
  if (!steps.length) return null;
  const d = season.game === "multi" ? undefined : await r.discipline(season.game);
  const first = steps[0]!;
  const last = steps.at(-1)!;
  const when = (s: (typeof steps)[number]) => (s.roughly ? month(s.start) : day(s.start));
  const abroad = steps.filter((s) => s.international).length;
  const facts: ShareFact[] = [
    current ? { value: current.name, label: "Now" } : undefined,
    next ? { value: next.name, label: `Next · ${when(next)}` } : undefined,
    !current && !next ? { value: "Over", label: `Since ${day(last.end)}` } : undefined,
    { value: String(steps.length), label: steps.length === 1 ? "Step" : "Steps" },
    abroad
      ? {
          value: String(abroad),
          label: abroad === 1 ? "International event" : "International events",
        }
      : undefined,
  ].filter((f): f is ShareFact => !!f);
  const days =
    first.roughly || last.roughly
      ? `${month(first.start)} – ${month(last.end)}`
      : span(first.start, last.end);
  return {
    kind: "season",
    title: `${season.name} · Season`,
    description: `${said(
      season.name,
      days,
      current ? `Now: ${current.name}` : undefined,
      next ? `Next: ${next.name}, ${when(next)}` : undefined,
      !current && !next ? "Over" : undefined,
    )}.`,
    alt: `${season.name}${current ? `, now ${current.name}` : next ? `, next ${next.name}` : ", over"}`,
    // The region where the name does not say it already ("LCK 2026" is the LCK's).
    eyebrow: said(
      d?.name ?? "Season",
      season.region && !season.name.includes(season.region) ? season.region : undefined,
      days,
    ),
    hero: { name: season.name, short: season.short.slice(0, 3).toUpperCase() },
    name: season.name,
    facts: facts.slice(0, 3),
  };
}

export async function cardOf(r: Reader, kind: ShareKind, id: string): Promise<ShareCard | null> {
  switch (kind) {
    case "match":
      return matchCard(r, id);
    case "tournament":
      return tournamentCard(r, id);
    case "org":
      return orgCard(r, id);
    case "compare":
      return compareCard(r, id);
    case "ranking":
      return rankingCard(r, id);
    case "season":
      return seasonCard(r, id);
    default:
      return competitorCard(r, id);
  }
}

/** Every picture a card shows, by address: the faces, the marks beside facts, the podium. */
export function picturesOf(card: ShareCard): string[] {
  const all = [
    card.hero?.image,
    ...(card.sides ?? []).map((s) => s.image),
    ...(card.facts ?? []).map((f) => f.image),
    ...(card.podium ?? []).map((p) => p.face.image),
  ];
  return [...new Set(all.filter((x): x is string => !!x))];
}

/** A match as it is drawn before it begins: who plays and when, and nothing of how it went. */
export function waiting(card: ShareCard): ShareCard {
  return drawn({
    ...card,
    state: "upcoming",
    score: undefined,
    scoreLine: (card.bestOf ?? 1) > 1 ? `Best of ${card.bestOf}` : undefined,
    sides: card.sides?.map((s) => ({ ...s, lost: undefined, glow: [0.8, 0.5] })),
  });
}

/**
 * What a picture of a card shows. It is seen for days after it was drawn, so what holds for the
 * day only is left to the preview's words, which are read beside it: the score of what is being
 * played, a team's next match and its year so far.
 */
export function drawn(card: ShareCard): ShareCard {
  if (card.state === "live" && card.kind === "match") return waiting(card);
  const still = card.state === "live" ? { ...card, score: undefined, scoreLine: undefined } : card;
  return {
    ...still,
    facts: card.facts?.filter((f) => !f.today),
    title: "",
    description: "",
    alt: "",
  };
}

/** A short fingerprint of what a picture shows, so that it is drawn again only when that changes. */
export function fingerprint(picture: ShareCard): string {
  const text = LOOK + JSON.stringify(picture);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

/**
 * How long a preview may be kept, in seconds: briefly while something is on, a day once it is
 * over, and some hours for a page that is about nobody's match in particular.
 */
export function previewAge(card: ShareCard): number {
  if (card.state === "live") return card.kind === "match" ? 120 : 900;
  return card.state === "final" ? 86_400 : card.state === "upcoming" ? 1800 : 6 * 3600;
}

/**
 * What a preview of a page says, and its picture: the page's own (by the fingerprint it was
 * drawn under) where one has been drawn, else the standing one of its kind at `origin`.
 */
export function previewOf(card: ShareCard, origin: string, id: string, picture?: string) {
  // Typographic apostrophes in what previews read: some readers of these tags take a plain
  // one for the end of the attribute and cut "Kiming's rating" short.
  const curly = (text: string | undefined) => text?.replaceAll("'", "’");
  return {
    title: curly(card.title),
    description: curly(card.description),
    alt: curly(card.alt),
    type: card.type ?? "website",
    image: picture ? pictureUrl(card.kind, id, picture) : standingUrl(origin, card.kind),
    keep: previewAge(card),
  };
}
