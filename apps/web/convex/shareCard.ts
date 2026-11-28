// What the picture and the preview of a shared page say: a match, a team, a player or an event,
// read from the store into a few lines. Drawn by shareDraw.ts.
import {
  type Competitor,
  type Discipline,
  type Match,
  type Tournament,
  formatPoints,
  seriesScore,
  winnerOf,
} from "@bearing/domain";
import type { QueryCtx } from "./_generated/server";

export type ShareKind = "match" | "team" | "player" | "tournament";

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

export interface ShareCard {
  kind: ShareKind;
  /** For the page's title and description in a preview. */
  title: string;
  description: string;
  /** The line over the card: game, event, stage. */
  eyebrow: string;
  state?: "live" | "final" | "upcoming";
  /** For what is still to come: its day and time, in UTC. */
  when?: string;
  sides?: ShareFace[];
  score?: [string, string];
  scoreLine?: string;
  hero?: ShareFace;
  name?: string;
  sub?: string;
  facts?: { label: string; value: string }[];
}

/** The entity stored under `key` in one of the three tables, or nothing. */
async function row(
  ctx: QueryCtx,
  table: "competitors" | "tournaments" | "matches",
  key: string,
): Promise<{ doc: unknown } | null> {
  if (table === "competitors")
    return ctx.db
      .query("competitors")
      .withIndex("by_key", (q) => q.eq("key", key))
      .first();
  if (table === "tournaments")
    return ctx.db
      .query("tournaments")
      .withIndex("by_key", (q) => q.eq("key", key))
      .first();
  return ctx.db
    .query("matches")
    .withIndex("by_key", (q) => q.eq("key", key))
    .first();
}

async function disciplineOf(ctx: QueryCtx, id: string): Promise<Discipline | undefined> {
  const all = await ctx.db.query("disciplines").take(20);
  return all.find((d) => d.doc.id === id)?.doc as Discipline | undefined;
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Sun 29 Nov, 07:00 UTC": a picture has no viewer's clock to follow. */
function utc(iso: string): string {
  const d = new Date(iso);
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}, ${hh}:${mm} UTC`;
}

/** "24 Nov – 11 Dec 2026". */
function span(start: string, end: string): string {
  const a = new Date(start);
  const b = new Date(end);
  const day = (d: Date) => `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
  return a.toISOString().slice(0, 10) === b.toISOString().slice(0, 10)
    ? `${day(a)} ${a.getUTCFullYear()}`
    : `${day(a)} – ${day(b)} ${b.getUTCFullYear()}`;
}

function plain(c: Competitor): string {
  return c.kind === "team" ? c.name.replace(/^Team /, "") : c.handle;
}

function faceOf(c: Competitor): ShareFace {
  const color = c.colors?.primary;
  return {
    name: plain(c),
    short: c.kind === "team" ? c.short : c.handle.slice(0, 2).toUpperCase(),
    color: color && /^#[0-9a-f]{6}$/i.test(color) ? color : undefined,
    person: c.kind === "player",
    image: c.kind === "team" ? (c.imageDark ?? c.image) : c.image,
    line:
      c.kind === "player" && (c.title || c.rating)
        ? [c.title, c.rating?.value].filter(Boolean).join(" · ")
        : undefined,
  };
}

async function matchCard(ctx: QueryCtx, id: string): Promise<ShareCard | null> {
  const found = await row(ctx, "matches", id);
  if (!found) return null;
  const match = found.doc as Match;
  const event = (await row(ctx, "tournaments", match.tournamentId))?.doc as Tournament | undefined;
  if (!event) return null;
  const discipline = await disciplineOf(ctx, event.discipline);
  const stage = event.stages.find((s) => s.id === match.stageId);
  const round = stage?.rounds.find((r) => r.id === match.roundId);
  const sides: ShareFace[] = [];
  for (const side of match.sides.slice(0, 2)) {
    const c = side.competitorId
      ? ((await row(ctx, "competitors", side.competitorId))?.doc as Competitor | undefined)
      : undefined;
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
    description: `${result}. ${[discipline?.name, event.name, where].filter(Boolean).join(" · ")}.`,
    eyebrow: [discipline?.short ?? discipline?.name, event.name, where].filter(Boolean).join(" · "),
    state,
    when: state === "upcoming" ? utc(match.scheduledAt) : undefined,
    sides,
    score,
    scoreLine,
  };
}

async function competitorCard(ctx: QueryCtx, id: string): Promise<ShareCard | null> {
  const c = (await row(ctx, "competitors", id))?.doc as Competitor | undefined;
  if (!c) return null;
  const discipline = await disciplineOf(ctx, c.discipline);
  const hero = faceOf(c);
  const game = discipline?.name ?? "";
  if (c.kind === "team") {
    const sub = c.region;
    return {
      kind: "team",
      title: `${hero.name} · ${game}`,
      description: `${hero.name}: matches, results, line-up and events, in your time.`,
      eyebrow: game,
      hero: { ...hero, line: undefined },
      sub,
    };
  }
  const facts = c.rating
    ? [{ label: `${c.rating.system} rating`, value: String(c.rating.value) }]
    : [];
  const sub = [c.name && c.name !== c.handle ? c.name : undefined, c.title, c.role]
    .filter(Boolean)
    .join(" · ");
  return {
    kind: "player",
    title: `${hero.name} · ${game}`,
    description: `${hero.name}: games, results and events, in your time.`,
    eyebrow: game,
    hero: { ...hero, line: undefined },
    sub,
    facts,
  };
}

async function tournamentCard(ctx: QueryCtx, id: string): Promise<ShareCard | null> {
  const t = (await row(ctx, "tournaments", id))?.doc as Tournament | undefined;
  if (!t) return null;
  const discipline = await disciplineOf(ctx, t.discipline);
  const now = Date.now();
  const state =
    now < Date.parse(t.start)
      ? "upcoming"
      : now > Date.parse(t.end) + 86_400_000
        ? "final"
        : "live";
  const place = t.location ? [t.location.city, t.location.country].filter(Boolean).join(", ") : "";
  const who = discipline?.competitor === "player" ? "players" : "teams";
  const facts = [
    t.participantIds.length ? { label: who, value: String(t.participantIds.length) } : undefined,
    t.prize
      ? {
          label: "Prize money",
          value: new Intl.NumberFormat("en", {
            style: "currency",
            currency: t.prize.currency,
            notation: "compact",
          }).format(t.prize.amount),
        }
      : undefined,
  ].filter((f): f is { label: string; value: string } => !!f);
  return {
    kind: "tournament",
    title: `${t.name} · ${discipline?.name ?? ""}`,
    description: `${t.name}, ${span(t.start, t.end)}${place ? `, ${place}` : ""}: every stage, match and result, in your time.`,
    eyebrow: [discipline?.name, span(t.start, t.end), place].filter(Boolean).join(" · "),
    state,
    when: state === "upcoming" ? span(t.start, t.end) : undefined,
    hero: {
      name: t.name,
      short: (discipline?.short ?? t.short).slice(0, 3).toUpperCase(),
      image: t.image,
      color:
        t.colors?.primary && /^#[0-9a-f]{6}$/i.test(t.colors.primary)
          ? t.colors.primary
          : undefined,
    },
    name: t.name,
    facts,
  };
}

export async function cardOf(
  ctx: QueryCtx,
  kind: ShareKind,
  id: string,
): Promise<ShareCard | null> {
  if (kind === "match") return matchCard(ctx, id);
  if (kind === "tournament") return tournamentCard(ctx, id);
  return competitorCard(ctx, id);
}

/** A short fingerprint of what a card says, so that a picture is drawn again only when it changes. */
export function fingerprint(card: ShareCard): string {
  const text = JSON.stringify(card);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}
