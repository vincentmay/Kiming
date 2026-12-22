/**
 * What a page of Kiming says of itself to something that reads it without running the app: a
 * search engine, a preview, a reader with scripts switched off.
 *
 * Two halves. The head (`headOf`): a page's title and description, worked out the same way by
 * the app in the browser and by the backend, so that both say the same. And the page written
 * out (`matchPage`, `teamPage`, …): the same facts the app's screen shows, as plain HTML with
 * links, and as schema.org data. The backend builds those from the store (`convex/seo.ts`) and
 * the site puts them into the page it answers with (`functions/_middleware.ts`).
 *
 * Nothing here reads a clock or a store: every function is given what it writes about.
 */
import { formatPoints, seriesScore, winnerOf } from "./derive.ts";
import type {
  Competitor,
  Discipline,
  Match,
  Organization,
  Player,
  Team,
  Tournament,
} from "./model.ts";
import { standingUrl } from "./share.ts";

export const BRAND = "Kiming";

/** Where the site is known to the world: the one host its pages' addresses are written with. */
export const SITE = "https://kiming.vincentmay.com";

/** A page's title and description. `noindex`: a page that is nobody's search result. */
export interface Head {
  title: string;
  description: string;
  noindex?: boolean;
}

/** A page written out for a reader that runs no script. */
export interface SeoPage {
  /** The page's own address, without the site: the one address it is to be known by. */
  path: string;
  head: Head;
  /** What a preview says, where it differs from the head. */
  share?: { title: string; description: string };
  /** The page's facts as HTML: headings, lists, tables and links. */
  html: string;
  /** schema.org descriptions of what the page is about. */
  data: Record<string, unknown>[];
  /** For how many seconds this may be kept before it is asked for again. */
  keep: number;
}

const branded = (title: string) => `${title} · ${BRAND}`;

/** A head with its spaces put right: a source's name may come with two in a row. */
function tidy(head: Head): Head {
  const clean = (text: string) => text.replace(/\s+/g, " ").trim();
  return { ...head, title: clean(head.title), description: clean(head.description) };
}

/** The games Kiming follows, as a sentence names them. */
const GAMES =
  "Counter-Strike 2, League of Legends, Valorant, Dota 2, Rainbow Six Siege, Rocket League, Trackmania and chess";

/** The pages that are the same whatever the store holds. */
export const STATIC_HEADS: Record<string, Head> = {
  "/": {
    title: `${BRAND} · Esports and chess: schedule, live scores and rankings`,
    description: `Live scores, schedules, brackets, results and rankings for ${GAMES}. Every match in your own time, in one place.`,
  },
  "/schedule": {
    title: branded("Esports and chess schedule: upcoming matches and events"),
    description: `What is played today and in the coming weeks in ${GAMES}: every match and event with its time in your time zone.`,
  },
  "/rankings": {
    title: branded("Esports and chess rankings"),
    description: `Team and player rankings for ${GAMES}: the official standings and Kiming's own ratings, side by side.`,
  },
  "/compare": {
    title: branded("Compare teams"),
    description: "Two teams side by side: ratings, form, head-to-head record and chances to win.",
    noindex: true,
  },
  "/watch": {
    title: branded("Multi-view: every live game at once"),
    description: `Every board of a chess round and every live match of ${GAMES}, side by side and live.`,
    noindex: true,
  },
  "/search": {
    title: branded("Search"),
    description: "Find a team, a player or an event.",
    noindex: true,
  },
  "/following": {
    title: branded("Following"),
    description: "The teams, players and events you follow.",
    noindex: true,
  },
  "/following/add": {
    title: branded("Follow"),
    description: "Pick the teams, players and events to follow.",
    noindex: true,
  },
  "/settings": { title: branded("Settings"), description: "Your settings.", noindex: true },
  "/sign-in": { title: branded("Sign in"), description: "Sign in to Kiming.", noindex: true },
  "/privacy": {
    title: branded("Privacy policy"),
    description: "What Kiming keeps about you, where, why and for how long, and your rights.",
  },
  "/imprint": { title: branded("Imprint"), description: "Who runs Kiming, and how to reach them." },
};

/** What `headOf` asks about the things a page names. The app's atlas answers; so does the store. */
export interface SeoLookup {
  discipline(id: string): Discipline | undefined;
  competitor(id: string): Competitor | undefined;
  tournament(id: string): Tournament | undefined;
  match(id: string): Match | undefined;
  organization(id: string): { name: string } | undefined;
  season?(id: string): { name: string } | undefined;
}

/** A team's or a player's name as a heading writes it. */
export function nameOfCompetitor(c: Competitor): string {
  if (c.kind === "team") return c.name;
  // A chess player is known by their name, a player of an esport by their handle.
  return c.discipline === "chess" ? (c.name ?? c.handle) : c.handle;
}

const noun = (d: Discipline | undefined) => (d?.competitor === "player" ? "player" : "team");
const game = (d: Discipline | undefined) => d?.short ?? d?.name ?? "";

export function teamHead(team: Team, d: Discipline | undefined): Head {
  const g = game(d);
  return tidy({
    title: branded(`${team.name} – ${g} team: matches, results and roster`.replace("–  ", "– ")),
    description:
      `${team.name}${team.region ? ` (${team.region})` : ""}: upcoming ${d?.name ?? ""} matches, latest results, the current line-up, roster history, rating and events.`.replace(
        /\s+/g,
        " ",
      ),
  });
}

export function playerHead(player: Player, d: Discipline | undefined, team?: string): Head {
  const name = nameOfCompetitor(player);
  if (player.discipline === "chess") {
    const rating = player.rating ? `, ${player.rating.system} ${player.rating.value}` : "";
    return tidy({
      title: branded(`${name} – chess player: rating, games and results`),
      description: `${[player.title, name].filter(Boolean).join(" ")}${rating}: live and recent games move by move, tournaments, results and head-to-head records.`,
    });
  }
  const real = player.name && player.name !== player.handle ? ` (${player.name})` : "";
  return tidy({
    title: branded(`${name} – ${game(d)} player: team, matches and career`),
    description:
      `${name}${real}${team ? `, ${player.role ? `${player.role} for ` : "plays for "}${team}` : ""}: upcoming ${d?.name ?? ""} matches, results, teams played for and career.`.replace(
        /\s+/g,
        " ",
      ),
  });
}

export function eventHead(t: Tournament, d: Discipline | undefined): Head {
  const bracket = t.stages.some((s) => s.format === "single-elim" || s.format === "double-elim");
  const where = placeOf(t);
  return tidy({
    title: branded(
      `${t.name} – ${game(d)}: schedule, ${bracket ? "bracket" : "standings"} and results`,
    ),
    description: `${t.name} (${d?.name ?? ""}), ${span(t.start, t.end)}${where ? `, ${where}` : ""}: every stage, match and result${
      t.participantIds.length ? `, ${t.participantIds.length} ${noun(d)}s` : ""
    }${t.prize ? `, ${money(t.prize)} prize pool` : ""}.`,
  });
}

/** A match's two names where both are known. */
function versus(match: Match, look: SeoLookup): [string, string] | null {
  if (match.sides.length !== 2) return null;
  const names = match.sides.map((s) => {
    const c = s.competitorId ? look.competitor(s.competitorId) : undefined;
    return c ? nameOfCompetitor(c).replace(/^Team /, "") : undefined;
  });
  return names[0] && names[1] ? [names[0], names[1]] : null;
}

/** "Quarterfinals" or "Group A · Round 3": where in its event a match is played. */
function placeInEvent(match: Match, event: Tournament): string {
  const stage = event.stages.find((s) => s.id === match.stageId);
  const round = stage?.rounds.find((r) => r.id === match.roundId);
  return [stage?.name, round?.name && round.name !== stage?.name ? round.name : undefined]
    .filter(Boolean)
    .join(" · ");
}

/**
 * A match's head. The title names who plays and where, never the score: the app shows it in the
 * browser's tab, where a viewer who keeps results back would read it.
 */
export function matchHead(match: Match, event: Tournament, look: SeoLookup): Head {
  const d = look.discipline(event.discipline);
  const names = versus(match, look);
  const where = placeInEvent(match, event);
  const title = names
    ? `${names[0]} vs ${names[1]} – ${event.name} (${game(d)})`
    : `${event.name}${where ? `: ${where}` : ""} (${game(d)})`;
  const who = names ? `${names[0]} vs ${names[1]}` : where || "Match";
  const best = match.bestOf > 1 ? `, best of ${match.bestOf}` : "";
  let lead: string;
  // A result the viewer keeps back is not said here either.
  if (match.status === "finished" && names && !match.withdrawn && !match.veiled) {
    const s = seriesScore(match);
    lead = `Result: ${names[0]} ${formatPoints(s[0] ?? 0)}–${formatPoints(s[1] ?? 0)} ${names[1]}`;
  } else if (match.status === "live") lead = `Live now: ${who}${best}`;
  else lead = `${who}, ${utc(match.scheduledAt)}${best}`;
  return tidy({
    title: branded(title),
    description: `${lead}. ${[d?.name, event.name, where].filter(Boolean).join(" · ")}: score, ${
      d?.unit.many ?? "games"
    }, ${d?.competitor === "player" ? "" : "line-ups, "}head-to-head and where to watch.`,
    // A pairing nobody is in yet says nothing a search could look for.
    noindex: !names || match.withdrawn ? true : undefined,
  });
}

export function rankingHead(d: Discipline): Head {
  const who = noun(d);
  return tidy({
    title: branded(`${d.name} ${who} rankings${d.short !== d.name ? ` (${d.short})` : ""}`),
    description: `The best ${d.name} ${who}s right now: the official ranking and Kiming's own rating, updated daily, with every ${who}'s matches and results.`,
  });
}

export function orgHead(org: { name: string }): Head {
  return tidy({
    title: branded(`${org.name} – esports organisation: teams and players`),
    description: `${org.name} across every game: its teams, players, matches and results.`,
  });
}

export function seasonHead(season: { name: string }): Head {
  return tidy({
    title: branded(`${season.name}: format, events and qualification`),
    description: `${season.name}: how the season works, its events in order, the standings, and what each place leads to.`,
  });
}

/** The address without what follows a `?` or a trailing slash. */
export function cleanPath(path: string): string {
  const bare = path.split(/[?#]/)[0] ?? "/";
  return bare.length > 1 ? bare.replace(/\/+$/, "") : "/";
}

/** A page's kind and the id it names, from its address. */
export function partsOf(path: string): { kind: string; id: string } {
  const [, kind = "", raw = ""] = cleanPath(path).split("/");
  let id = raw;
  try {
    id = decodeURIComponent(raw);
  } catch {
    // An address that is not written properly names nothing.
  }
  return { kind, id };
}

/**
 * The one address a page is known by, without the site: the address without its noise, a name
 * in it written the one way an address writes it. The app and the site come to the same.
 */
export function addressOf(path: string): string {
  const clean = cleanPath(path);
  const { kind, id } = partsOf(clean);
  return id && clean.split("/").length === 3 ? `/${kind}/${encodeURIComponent(id)}` : clean;
}

/**
 * The head of the page at `path`. Null where the page names something `look` does not have
 * (not loaded yet, or not there at all): the caller keeps what it had.
 */
export function headOf(path: string, look: SeoLookup): Head | null {
  const clean = cleanPath(path);
  const fixed = STATIC_HEADS[clean];
  if (fixed) return fixed;
  const { kind, id } = partsOf(clean);
  if (kind === "team" || kind === "player") {
    const c = look.competitor(id);
    if (!c) return null;
    const d = look.discipline(c.discipline);
    return c.kind === "team" ? teamHead(c, d) : playerHead(c, d);
  }
  if (kind === "tournament") {
    const t = look.tournament(id);
    return t ? eventHead(t, look.discipline(t.discipline)) : null;
  }
  if (kind === "match") {
    const m = look.match(id);
    const t = m ? look.tournament(m.tournamentId) : undefined;
    return m && t ? matchHead(m, t, look) : null;
  }
  if (kind === "ranking") {
    const d = look.discipline(id);
    return d ? rankingHead(d) : null;
  }
  if (kind === "org") {
    const org = look.organization(id);
    return org ? orgHead(org) : null;
  }
  if (kind === "season") {
    const season = look.season?.(id);
    return season ? seasonHead(season) : null;
  }
  return null;
}

// ---- Writing ----

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Sun 29 Nov 2026, 07:00 UTC": what is written out has no viewer's clock to follow. */
export function utc(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${hh}:${mm} UTC`;
}

/** "29 Nov 2026". */
export function day(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** "24 Nov – 11 Dec 2026". */
export function span(start: string, end: string): string {
  const a = new Date(start);
  const b = new Date(end);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return "";
  const short = (d: Date) => `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
  if (a.toISOString().slice(0, 10) === b.toISOString().slice(0, 10)) return day(start);
  return a.getUTCFullYear() === b.getUTCFullYear()
    ? `${short(a)} – ${short(b)} ${b.getUTCFullYear()}`
    : `${day(start)} – ${day(end)}`;
}

function money(prize: { amount: number; currency: string }): string {
  try {
    return new Intl.NumberFormat("en", {
      style: "currency",
      currency: prize.currency,
      maximumFractionDigits: 0,
    }).format(prize.amount);
  } catch {
    return `${prize.amount} ${prize.currency}`;
  }
}

function placeOf(t: Tournament): string {
  if (!t.location) return "";
  return [t.location.venue, t.location.city, countryName(t.location.country)]
    .filter(Boolean)
    .join(", ");
}

/** A country's name: from its two letters where the runtime knows them, or as the source wrote it. */
export function countryName(code: string | undefined): string {
  if (!code) return "";
  // Some sources write the country out ("Hungary", "Hrvatska"): it is then already its name.
  if (!/^[A-Za-z]{2}$/.test(code)) return code.trim();
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(code.toUpperCase()) ?? "";
  } catch {
    return "";
  }
}

/** Text as HTML holds it. */
export function esc(text: string | number | undefined | null): string {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const href = (kind: string, id: string) => `/${kind}/${encodeURIComponent(id)}`;
const a = (to: string, text: string) => `<a href="${esc(to)}">${esc(text)}</a>`;
const when = (iso: string, text = utc(iso)) => `<time datetime="${esc(iso)}">${esc(text)}</time>`;

function linkTo(c: Competitor | undefined, fallback = "To be decided"): string {
  if (!c) return esc(fallback);
  return a(href(c.kind, c.id), nameOfCompetitor(c));
}

function section(title: string, body: string): string {
  return body ? `<section><h2>${esc(title)}</h2>${body}</section>` : "";
}

function list(items: string[], ordered = false): string {
  if (!items.length) return "";
  const tag = ordered ? "ol" : "ul";
  return `<${tag}>${items.map((i) => `<li>${i}</li>`).join("")}</${tag}>`;
}

function facts(rows: [string, string | undefined][]): string {
  const kept = rows.filter((r): r is [string, string] => !!r[1]);
  if (!kept.length) return "";
  return `<dl>${kept.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join("")}</dl>`;
}

/** The way back up from a page, as links and as schema.org's list of them. */
function trail(origin: string, steps: { name: string; path: string }[]) {
  const all = [{ name: BRAND, path: "/" }, ...steps];
  return {
    html: `<nav aria-label="Breadcrumb">${all
      .map((s, i) => (i === all.length - 1 ? esc(s.name) : a(s.path, s.name)))
      .join(" › ")}</nav>`,
    data: {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: all.map((s, i) => ({
        "@type": "ListItem",
        position: i + 1,
        name: s.name,
        item: `${origin}${s.path}`,
      })),
    },
  };
}

/** The app's main places, under every page written out: a way on for a reader and a crawler. */
function ways(disciplines: Discipline[]): string {
  return `<nav aria-label="Kiming">${list([
    a("/", "Live scores"),
    a("/schedule", "Schedule"),
    a("/rankings", "Rankings"),
    ...disciplines.map((d) => a(href("ranking", d.id), `${d.name} rankings`)),
  ])}</nav>`;
}

function article(parts: string[]): string {
  return `<article>${parts.filter(Boolean).join("")}</article>`;
}

/** One match as a line of a list: who, when, in which event, and how it stands. */
export interface SeoRow {
  id: string;
  at: string;
  /** The sides' names, in order; a side still open is named as its source names it. */
  names: string[];
  event?: { id: string; name: string };
  game?: string;
  bestOf?: number;
  /** "2–1", once there is one. */
  score?: string;
  live?: boolean;
}

function rowHtml(row: SeoRow, withEvent = true): string {
  const title = row.names.length === 2 ? row.names.join(" vs ") : row.names.join(", ");
  return [
    row.live ? "<strong>Live</strong> " : "",
    a(href("match", row.id), title || "Match"),
    row.score ? ` ${esc(row.score)}` : "",
    row.live ? "" : ` · ${when(row.at)}`,
    row.bestOf && row.bestOf > 1 ? ` · Best of ${row.bestOf}` : "",
    withEvent && row.event
      ? ` · ${a(href("tournament", row.event.id), row.event.name)}${row.game ? ` (${esc(row.game)})` : ""}`
      : "",
  ].join("");
}

/** Where a page written out for one team or player has its coming matches put in. */
export const UPCOMING_MARK = "<!--kiming:upcoming-->";

/** The coming matches of a team or a player, to stand in for `UPCOMING_MARK`. */
export function upcomingSection(rows: SeoRow[], title = "Upcoming matches"): string {
  return section(title, list(rows.map((r) => rowHtml(r))));
}

function sportsTeam(origin: string, c: Competitor): Record<string, unknown> {
  return c.kind === "team"
    ? {
        "@type": "SportsTeam",
        name: c.name,
        url: `${origin}${href("team", c.id)}`,
        ...(c.image ? { logo: c.image } : {}),
      }
    : {
        "@type": "Person",
        name: c.name ?? c.handle,
        ...(c.name && c.name !== c.handle ? { alternateName: c.handle } : {}),
        url: `${origin}${href("player", c.id)}`,
      };
}

/**
 * Where an event is held, as far as its source says. An event with no place given is not
 * said to be played online, and one with only a country is not said to be played in a hall:
 * its source has not said either.
 */
function eventPlace(t: Tournament): Record<string, unknown> {
  const l = t.location;
  const country = countryName(l?.country);
  if (!l || !(l.city || l.venue || country)) return {};
  return {
    ...(l.city || l.venue
      ? { eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode" }
      : {}),
    location: {
      "@type": "Place",
      name: l.venue ?? (l.city || country),
      address: {
        "@type": "PostalAddress",
        ...(l.city ? { addressLocality: l.city } : {}),
        ...(country
          ? { addressCountry: /^[A-Za-z]{2}$/.test(l.country) ? l.country.toUpperCase() : country }
          : {}),
      },
    },
  };
}

/**
 * An event is described as one only with its place: the search engines that show events ask
 * for where one is held, and count an event without a place as a mistake in the page. Most
 * matches are played online or their source names no place; they are then described by the
 * page's words alone.
 */
function placed(data: Record<string, unknown>[]): Record<string, unknown>[] {
  return data.filter((d) => d["@type"] !== "SportsEvent" || !!d.location);
}

// ---- Pages ----

export interface MatchData {
  match: Match;
  event: Tournament;
  disciplines: Discipline[];
  /** The sides' competitors, in the order of the match's sides. */
  sides: (Competitor | undefined)[];
  /** Each team's players now, in the same order; empty for a side that is a player. */
  rosters: Player[][];
  /** Earlier series between the two, the latest first. */
  meetings: { id: string; at: string; event: string; score: number[]; winner?: number }[];
}

export function matchPage(origin: string, data: MatchData): SeoPage {
  const { match, event, sides, rosters, meetings } = data;
  const path = href("match", match.id);
  const byId = new Map(sides.flatMap((c) => (c ? [[c.id, c] as const] : [])));
  const look: SeoLookup = {
    discipline: (id) => data.disciplines.find((d) => d.id === id),
    competitor: (id) => byId.get(id),
    tournament: (id) => (id === event.id ? event : undefined),
    match: (id) => (id === match.id ? match : undefined),
    organization: () => undefined,
  };
  const d = look.discipline(event.discipline);
  const head = matchHead(match, event, look);
  const names = match.sides.map((s, i) =>
    sides[i] ? nameOfCompetitor(sides[i]!) : (s.placeholder ?? "To be decided"),
  );
  const where = placeInEvent(match, event);
  const score = seriesScore(match);
  const won = winnerOf(match);
  const two = match.sides.length === 2;
  const over = match.status === "finished" && !match.withdrawn;
  const state = match.withdrawn
    ? "Withdrawn"
    : match.status === "live"
      ? "Live"
      : over
        ? "Final"
        : "Upcoming";
  const heading = two ? names.join(" vs ") : `${event.name}${where ? `: ${where}` : ""}`;
  const unit = d?.unit.one ?? "game";
  const played = match.games.filter((g) => g.status !== "scheduled");

  const result =
    two && (over || match.status === "live")
      ? `<p><strong>${esc(state)}:</strong> ${linkTo(sides[0], names[0])} ${esc(formatPoints(score[0] ?? 0))}–${esc(
          formatPoints(score[1] ?? 0),
        )} ${linkTo(sides[1], names[1])}${
          typeof won === "number" && sides[won] ? `. ${esc(names[won]!)} won.` : ""
        }</p>`
      : `<p><strong>${esc(state)}.</strong> ${match.sides.map((_, i) => linkTo(sides[i], names[i])).join(two ? " vs " : ", ")}</p>`;

  const games = played.map((g) => {
    const s =
      g.scores && g.scores.length >= 2 ? ` ${g.scores.map((n) => formatPoints(n)).join("–")}` : "";
    const who =
      typeof g.winner === "number"
        ? ` · ${esc(names[g.winner] ?? "")} won`
        : g.winner === "draw"
          ? " · Draw"
          : g.status === "live"
            ? " · Live"
            : "";
    const said = `${s}${who}`.replace(/^ · /, " ");
    return `${esc(g.label)}${g.detail ? ` (${esc(g.detail)})` : ""}${said ? `:${said}` : ""}`;
  });

  const lineups = match.sides
    .map((_, i) => {
      const players = rosters[i] ?? [];
      if (!players.length) return "";
      return `<h3>${esc(names[i]!)}</h3>${list(
        players.map((p) => `${linkTo(p)}${p.role ? ` · ${esc(p.role)}` : ""}`),
      )}`;
    })
    .join("");

  const h2h = meetings.slice(0, 12).map((m) => {
    const s = `${formatPoints(m.score[0] ?? 0)}–${formatPoints(m.score[1] ?? 0)}`;
    // Not a link: the record reaches back further than the matches the store keeps a page for.
    return `${esc(`${names[0]} ${s} ${names[1]}`)} · ${when(m.at, day(m.at))}${m.event ? ` · ${esc(m.event)}` : ""}`;
  });
  const tally =
    meetings.length && two
      ? `<p>${esc(names[0]!)} ${meetings.filter((m) => m.winner === 0).length} – ${
          meetings.filter((m) => m.winner === 1).length
        } ${esc(names[1]!)} in ${meetings.length} series on record.</p>`
      : "";
  const watch = (match.streams ?? (match.stream ? [{ ...match.stream, language: undefined }] : []))
    // Only an address on the web is a link.
    .filter((s) => /^https?:\/\//i.test(s.url))
    .slice(0, 8)
    .map(
      (s) =>
        `<a href="${esc(s.url)}" rel="nofollow noopener">${esc(s.label)}</a>${s.language ? ` (${esc(s.language)})` : ""}`,
    );

  const crumbs = trail(origin, [
    { name: event.name, path: href("tournament", event.id) },
    { name: heading, path },
  ]);
  const html = article([
    crumbs.html,
    `<h1>${esc(heading)}</h1>`,
    `<p>${[esc(d?.name), a(href("tournament", event.id), event.name), esc(where)].filter(Boolean).join(" · ")}</p>`,
    result,
    facts([
      ["When", when(match.scheduledAt)],
      ["Format", match.bestOf > 1 ? `Best of ${match.bestOf}` : `One ${esc(unit)}`],
      ["Event", a(href("tournament", event.id), event.name)],
      ["Stage", where ? esc(where) : undefined],
      ["Place", placeOf(event) ? esc(placeOf(event)) : undefined],
    ]),
    section(d?.unit.many ? `${cap(d.unit.many)}` : "Games", list(games, true)),
    section("Line-ups", lineups),
    section("Head to head", tally + list(h2h)),
    section("Where to watch", list(watch)),
    ways(data.disciplines),
  ]);

  const status = match.withdrawn
    ? "https://schema.org/EventCancelled"
    : "https://schema.org/EventScheduled";
  const event_ = {
    "@context": "https://schema.org",
    "@type": "SportsEvent",
    name: `${heading} – ${event.name}`,
    description: head.description,
    url: `${origin}${path}`,
    startDate: match.scheduledAt,
    eventStatus: status,
    sport: d?.name,
    // Search engines ask an event for a picture. Where the page has one of its own, the backend
    // puts it in this one's place (`convex/seoHttp.ts`).
    image: standingUrl(origin, "match"),
    ...eventPlace(event),
    ...(event.organizer ? { organizer: { "@type": "Organization", name: event.organizer } } : {}),
    competitor: sides.flatMap((c) => (c ? [sportsTeam(origin, c)] : [])),
    // The event the match is part of is an event of its own to a search engine, and is asked
    // for the same fields: its place (the match's, as it is only described with one), status,
    // picture and words.
    superEvent: {
      "@type": "SportsEvent",
      name: event.name,
      description: `${event.name}${d?.name ? `, ${d.name}` : ""}.`,
      url: `${origin}${href("tournament", event.id)}`,
      startDate: event.start,
      endDate: event.end,
      eventStatus: "https://schema.org/EventScheduled",
      image: event.image ?? standingUrl(origin, "tournament"),
      ...eventPlace(event),
    },
  };
  return {
    path,
    head,
    html,
    data: placed([event_, crumbs.data]),
    // A match being played changes by the minute; one still to come may be moved; one that is
    // over stays as it is.
    keep: match.status === "live" ? 120 : over ? 86_400 : 1800,
  };
}

const cap = (text: string) => (text ? `${text[0]!.toUpperCase()}${text.slice(1)}` : text);

export interface TeamData {
  team: Team;
  disciplines: Discipline[];
  org?: Organization;
  /** The players in the team now. */
  players: Player[];
  /** Its latest finished series, the newest first. */
  history: {
    id: string;
    at: string;
    event: string;
    opponentId: string;
    opponent: string;
    score: number[];
    won?: boolean;
  }[];
  /** Kiming's own rating of the team, and its place in its game. */
  rating?: { rating: number; rank?: number };
  /** Its place in a ranking somebody else keeps. */
  ranked?: { title: string; rank: number; points: number };
  /** Events it plays in or played in, the latest first. */
  events: { id: string; name: string; start: string; end: string }[];
}

export function teamPage(origin: string, data: TeamData): SeoPage {
  const { team, players, history } = data;
  const d = data.disciplines.find((x) => x.id === team.discipline);
  const path = href("team", team.id);
  const head = teamHead(team, d);
  const crumbs = trail(origin, [
    ...(d ? [{ name: `${d.name} rankings`, path: href("ranking", d.id) }] : []),
    { name: team.name, path },
  ]);
  const wins = history.filter((h) => h.won === true).length;
  const losses = history.filter((h) => h.won === false).length;
  const html = article([
    crumbs.html,
    `<h1>${esc(team.name)}</h1>`,
    `<p>${esc([d?.name ? `${d.name} team` : "", team.region, countryName(team.country)].filter(Boolean).join(" · "))}</p>`,
    facts([
      ["Game", d ? a(href("ranking", d.id), d.name) : undefined],
      ["Region", team.region ? esc(team.region) : undefined],
      ["Country", countryName(team.country) ? esc(countryName(team.country)) : undefined],
      ["Founded", team.founded ? esc(team.founded) : undefined],
      ["Organisation", data.org ? a(href("org", data.org.id), data.org.name) : undefined],
      [
        "Kiming rating",
        data.rating
          ? `${Math.round(data.rating.rating)}${data.rating.rank ? ` (#${data.rating.rank})` : ""}`
          : undefined,
      ],
      [
        data.ranked?.title ?? "Ranking",
        data.ranked ? `#${data.ranked.rank} · ${esc(data.ranked.points)} points` : undefined,
      ],
    ]),
    section(
      "Roster",
      list(
        players.map(
          (p) =>
            `${linkTo(p)}${p.name && p.name !== p.handle ? ` (${esc(p.name)})` : ""}${p.role ? ` · ${esc(p.role)}` : ""}${
              countryName(p.country) ? ` · ${esc(countryName(p.country))}` : ""
            }`,
        ),
      ),
    ),
    UPCOMING_MARK,
    section(
      "Latest results",
      (wins + losses
        ? `<p>${wins} won, ${losses} lost in the last ${wins + losses} series.</p>`
        : "") +
        list(
          history.slice(0, 25).map((h) => {
            const s = `${formatPoints(h.score[0] ?? 0)}–${formatPoints(h.score[1] ?? 0)}`;
            const other = h.opponentId
              ? a(href("team", h.opponentId), h.opponent)
              : esc(h.opponent);
            return `${h.won === true ? "Won" : h.won === false ? "Lost" : "Drew"} ${esc(s)} against ${other} · ${when(h.at, day(h.at))}${h.event ? ` · ${esc(h.event)}` : ""}`;
          }),
        ),
    ),
    section(
      "Events",
      list(
        data.events
          .slice(0, 15)
          .map((e) => `${a(href("tournament", e.id), e.name)} · ${esc(span(e.start, e.end))}`),
      ),
    ),
    ways(data.disciplines),
  ]);
  return {
    path,
    head,
    html,
    data: [
      {
        "@context": "https://schema.org",
        "@type": "SportsTeam",
        name: team.name,
        alternateName: team.short,
        url: `${origin}${path}`,
        sport: d?.name,
        ...(team.image ? { logo: team.image, image: team.image } : {}),
        ...(team.founded ? { foundingDate: team.founded } : {}),
        ...(data.org
          ? { parentOrganization: { "@type": "Organization", name: data.org.name } }
          : {}),
        athlete: players.map((p) => sportsTeam(origin, p)),
      },
      crumbs.data,
    ],
    keep: 6 * 3600,
  };
}

export interface PlayerData {
  player: Player;
  disciplines: Discipline[];
  org?: Organization;
  /** The teams the player is or was in, the present one first. */
  teams: { team: Team; role?: string; from?: string; to?: string }[];
  /** Events they play in or played in, the latest first. */
  events: { id: string; name: string; start: string; end: string }[];
}

export function playerPage(origin: string, data: PlayerData): SeoPage {
  const { player, teams } = data;
  const d = data.disciplines.find((x) => x.id === player.discipline);
  const path = href("player", player.id);
  const name = nameOfCompetitor(player);
  const now = teams.find((t) => !t.to);
  const head = playerHead(player, d, now?.team.name);
  const crumbs = trail(origin, [
    ...(now ? [{ name: now.team.name, path: href("team", now.team.id) }] : []),
    { name, path },
  ]);
  const html = article([
    crumbs.html,
    `<h1>${esc(name)}</h1>`,
    `<p>${esc(
      [
        player.title,
        player.name && player.name !== name ? player.name : undefined,
        d ? `${d.name} player` : undefined,
        countryName(player.country),
      ]
        .filter(Boolean)
        .join(" · "),
    )}</p>`,
    facts([
      ["Name", player.name ? esc(player.name) : undefined],
      ["Handle", player.handle !== name ? esc(player.handle) : undefined],
      ["Game", d ? a(href("ranking", d.id), d.name) : undefined],
      ["Team", now ? a(href("team", now.team.id), now.team.name) : undefined],
      ["Role", player.role ? esc(player.role) : undefined],
      ["Title", player.title ? esc(player.title) : undefined],
      [
        player.rating ? `${player.rating.system} rating` : "Rating",
        player.rating ? esc(player.rating.value) : undefined,
      ],
      ["Country", countryName(player.country) ? esc(countryName(player.country)) : undefined],
      ["Born", player.born ? esc(player.born) : undefined],
      ["Organisation", data.org ? a(href("org", data.org.id), data.org.name) : undefined],
    ]),
    UPCOMING_MARK,
    section(
      "Teams",
      list(
        teams.map(
          (t) =>
            `${a(href("team", t.team.id), t.team.name)}${t.role ? ` · ${esc(t.role)}` : ""}${
              t.from || t.to
                ? ` · ${esc(t.from ? day(t.from) : "")} – ${esc(t.to ? day(t.to) : "now")}`
                : ""
            }`,
        ),
      ),
    ),
    section(
      "Events",
      list(
        data.events
          .slice(0, 15)
          .map((e) => `${a(href("tournament", e.id), e.name)} · ${esc(span(e.start, e.end))}`),
      ),
    ),
    ways(data.disciplines),
  ]);
  return {
    path,
    head,
    html,
    data: [
      {
        "@context": "https://schema.org",
        "@type": "Person",
        name: player.name ?? player.handle,
        ...(player.name && player.name !== player.handle ? { alternateName: player.handle } : {}),
        url: `${origin}${path}`,
        ...(player.image ? { image: player.image } : {}),
        ...(player.born ? { birthDate: player.born } : {}),
        ...(countryName(player.country)
          ? { nationality: { "@type": "Country", name: countryName(player.country) } }
          : {}),
        ...(now ? { memberOf: sportsTeam(origin, now.team) } : {}),
      },
      crumbs.data,
    ],
    keep: 6 * 3600,
  };
}

export interface EventData {
  event: Tournament;
  disciplines: Discipline[];
  /** Who plays, as far as they are read; `more` says how many are not. */
  participants: Competitor[];
  more: number;
  /** The event's matches as far as they are read, with the names of their sides. */
  matches: Match[];
  names: Record<string, string>;
  /** Whether the event is over, under way or still to come, by the reader's clock. */
  state: "upcoming" | "live" | "final";
}

/** A match as a line: its names from `names`, its score once it has one. */
export function rowOf(
  match: Match,
  names: Record<string, string>,
  event?: { id: string; name: string },
  gameName?: string,
): SeoRow {
  const s = seriesScore(match);
  const scored = match.status !== "scheduled" && match.sides.length === 2 && !match.withdrawn;
  return {
    id: match.id,
    at: match.scheduledAt,
    names: match.sides.map((side) =>
      side.competitorId
        ? (names[side.competitorId] ?? "To be decided")
        : (side.placeholder ?? "To be decided"),
    ),
    event,
    game: gameName,
    bestOf: match.bestOf,
    score: scored ? `${formatPoints(s[0] ?? 0)}–${formatPoints(s[1] ?? 0)}` : undefined,
    live: match.status === "live",
  };
}

export function eventPage(origin: string, data: EventData): SeoPage {
  const { event, participants, matches, names } = data;
  const d = data.disciplines.find((x) => x.id === event.discipline);
  const path = href("tournament", event.id);
  const head = eventHead(event, d);
  const crumbs = trail(origin, [
    ...(d ? [{ name: `${d.name} rankings`, path: href("ranking", d.id) }] : []),
    { name: event.name, path },
  ]);
  const byId = new Map(matches.map((m) => [m.id, m]));
  const nameOf = (id: string) => {
    const c = participants.find((p) => p.id === id);
    return c ? linkTo(c) : esc(names[id] ?? "");
  };
  const stages = event.stages
    .map((stage) => {
      const rounds = stage.rounds
        .map((round) => {
          const rows = round.matchIds.flatMap((id) => {
            const m = byId.get(id);
            return m ? [rowHtml(rowOf(m, names), false)] : [];
          });
          return rows.length
            ? `${round.name && round.name !== stage.name ? `<h4>${esc(round.name)}</h4>` : ""}${list(rows)}`
            : "";
        })
        .join("");
      return `<h3>${esc(stage.name)}</h3><p>${esc(
        [formatName(stage.format), span(stage.start, stage.end)].filter(Boolean).join(" · "),
      )}</p>${stage.explainer ? `<p>${esc(stage.explainer)}</p>` : ""}${rounds}`;
    })
    .join("");
  const places = (event.placements ?? [])
    .filter((p) => p.competitorIds.length)
    .slice(0, 16)
    .map(
      (p) =>
        `${esc(p.place)}: ${p.competitorIds.map(nameOf).join(", ")}${
          p.prize && event.prize
            ? ` · ${esc(money({ amount: p.prize, currency: event.prize.currency }))}`
            : ""
        }${p.leadsTo ? ` · ${esc(p.leadsTo)}` : ""}`,
    );
  const table = (event.standings ?? [])
    .slice(0, 40)
    .map(
      (s, i) =>
        `${s.rank ?? i + 1}. ${nameOf(s.competitorId)} · ${esc(formatPoints(s.score))} / ${s.played}`,
    );
  const html = article([
    crumbs.html,
    `<h1>${esc(event.name)}</h1>`,
    `<p>${esc([d?.name, span(event.start, event.end), placeOf(event)].filter(Boolean).join(" · "))}</p>`,
    event.blurb ? `<p>${esc(event.blurb)}</p>` : "",
    facts([
      ["Game", d ? a(href("ranking", d.id), d.name) : undefined],
      ["Dates", esc(span(event.start, event.end))],
      ["Place", placeOf(event) ? esc(placeOf(event)) : undefined],
      ["Organiser", event.organizer ? esc(event.organizer) : undefined],
      ["Prize pool", event.prize ? esc(money(event.prize)) : undefined],
      [
        cap(`${noun(d)}s`),
        event.participantIds.length ? String(event.participantIds.length) : undefined,
      ],
      ["Time control", event.timeControl?.text ? esc(event.timeControl.text) : undefined],
      ["Tier", esc(event.tier)],
    ]),
    section("Final places", list(places)),
    section("Standings", list(table)),
    section("Stages and matches", stages),
    section(
      cap(`${noun(d)}s`),
      list(participants.map((c) => linkTo(c))) +
        (data.more > 0 ? `<p>And ${data.more} more.</p>` : ""),
    ),
    ways(data.disciplines),
  ]);
  return {
    path,
    head,
    html,
    data: placed([
      {
        "@context": "https://schema.org",
        "@type": "SportsEvent",
        name: event.name,
        description: head.description,
        url: `${origin}${path}`,
        startDate: event.start,
        endDate: event.end,
        eventStatus: "https://schema.org/EventScheduled",
        sport: d?.name,
        image: event.image ?? standingUrl(origin, "tournament"),
        ...eventPlace(event),
        ...(event.organizer
          ? { organizer: { "@type": "Organization", name: event.organizer } }
          : {}),
        competitor: participants.slice(0, 40).map((c) => sportsTeam(origin, c)),
      },
      crumbs.data,
    ]),
    keep: data.state === "live" ? 900 : data.state === "final" ? 86_400 : 3600,
  };
}

function formatName(format: string): string {
  return (
    {
      swiss: "Swiss system",
      "single-elim": "Single elimination",
      "double-elim": "Double elimination",
      "round-robin": "Round robin",
      cup: "Cup",
      rounds: "",
    }[format] ?? ""
  );
}

export interface RankingData {
  discipline: Discipline;
  disciplines: Discipline[];
  tables: {
    title: string;
    unit: string;
    rows: { rank: number; name: string; id?: string; kind: "team" | "player"; points: number }[];
  }[];
}

export function rankingPage(origin: string, data: RankingData): SeoPage {
  const d = data.discipline;
  const path = href("ranking", d.id);
  const head = rankingHead(d);
  const crumbs = trail(origin, [
    { name: "Rankings", path: "/rankings" },
    { name: d.name, path },
  ]);
  const html = article([
    crumbs.html,
    `<h1>${esc(d.name)} ${noun(d)} rankings</h1>`,
    `<p>${esc(head.description)}</p>`,
    ...data.tables.map((t) =>
      section(
        t.title,
        list(
          t.rows.map(
            (r) =>
              `${r.rank}. ${r.id ? a(href(r.kind, r.id), r.name) : esc(r.name)} · ${esc(Math.round(r.points))} ${esc(t.unit)}`,
          ),
        ),
      ),
    ),
    ways(data.disciplines),
  ]);
  const first = data.tables[0];
  return {
    path,
    head,
    html,
    data: [
      ...(first
        ? [
            {
              "@context": "https://schema.org",
              "@type": "ItemList",
              name: `${d.name}: ${first.title}`,
              numberOfItems: first.rows.length,
              itemListElement: first.rows.slice(0, 50).map((r) => ({
                "@type": "ListItem",
                position: r.rank,
                name: r.name,
                ...(r.id ? { url: `${origin}${href(r.kind, r.id)}` } : {}),
              })),
            },
          ]
        : []),
      crumbs.data,
    ],
    keep: 6 * 3600,
  };
}

export interface FrontData {
  disciplines: Discipline[];
  live: SeoRow[];
  /** What is still to come, in order of time. */
  upcoming: SeoRow[];
  /** The events under way or about to begin. */
  events: { id: string; name: string; start: string; end: string; game?: string }[];
}

/** The matches of each day under the day's name. */
function byDay(rows: SeoRow[]): string {
  const days = new Map<string, SeoRow[]>();
  for (const row of rows) {
    const key = row.at.slice(0, 10);
    days.set(key, [...(days.get(key) ?? []), row]);
  }
  return [...days]
    .map(([key, list_]) => `<h3>${when(key, day(key))}</h3>${list(list_.map((r) => rowHtml(r)))}`)
    .join("");
}

function eventLines(events: FrontData["events"]): string {
  return list(
    events.map(
      (e) =>
        `${a(href("tournament", e.id), e.name)}${e.game ? ` (${esc(e.game)})` : ""} · ${esc(span(e.start, e.end))}`,
    ),
  );
}

/** The first page: what is on now and next. */
export function homePage(origin: string, data: FrontData): SeoPage {
  const head = STATIC_HEADS["/"]!;
  const html = article([
    `<h1>${BRAND}: esports and chess, in your time</h1>`,
    `<p>${esc(head.description)}</p>`,
    section("Live now", list(data.live.map((r) => rowHtml(r)))),
    section("Coming up", byDay(data.upcoming)),
    section("Events", eventLines(data.events)),
    ways(data.disciplines),
  ]);
  return {
    path: "/",
    head,
    html,
    data: [
      {
        "@context": "https://schema.org",
        "@type": "WebSite",
        name: BRAND,
        url: `${origin}/`,
        description: head.description,
        inLanguage: "en",
      },
    ],
    keep: 1800,
  };
}

export function schedulePage(origin: string, data: FrontData): SeoPage {
  const head = STATIC_HEADS["/schedule"]!;
  const crumbs = trail(origin, [{ name: "Schedule", path: "/schedule" }]);
  const html = article([
    crumbs.html,
    "<h1>Esports and chess schedule</h1>",
    `<p>${esc(head.description)}</p>`,
    section("Live now", list(data.live.map((r) => rowHtml(r)))),
    section("Upcoming matches", byDay(data.upcoming)),
    section("Events", eventLines(data.events)),
    ways(data.disciplines),
  ]);
  return { path: "/schedule", head, html, data: [crumbs.data], keep: 1800 };
}

export interface RankingsData {
  disciplines: Discipline[];
  /** Each game's best few, by the table it is best known by. */
  tops: { discipline: Discipline; title: string; rows: RankingData["tables"][number]["rows"] }[];
}

export function rankingsPage(origin: string, data: RankingsData): SeoPage {
  const head = STATIC_HEADS["/rankings"]!;
  const crumbs = trail(origin, [{ name: "Rankings", path: "/rankings" }]);
  const html = article([
    crumbs.html,
    "<h1>Esports and chess rankings</h1>",
    `<p>${esc(head.description)}</p>`,
    ...data.tops.map(
      (t) =>
        `<section><h2>${a(href("ranking", t.discipline.id), `${t.discipline.name} rankings`)}</h2><p>${esc(t.title)}</p>${list(
          t.rows.map((r) => `${r.rank}. ${r.id ? a(href(r.kind, r.id), r.name) : esc(r.name)}`),
        )}</section>`,
    ),
    ways(data.disciplines),
  ]);
  return { path: "/rankings", head, html, data: [crumbs.data], keep: 6 * 3600 };
}

export interface OrgData {
  org: Organization;
  disciplines: Discipline[];
  teams: Team[];
  players: Player[];
}

export function orgPage(origin: string, data: OrgData): SeoPage {
  const { org } = data;
  const path = href("org", org.id);
  const head = orgHead(org);
  const crumbs = trail(origin, [{ name: org.name, path }]);
  const gameOf = (id: string) => data.disciplines.find((d) => d.id === id)?.name ?? "";
  const html = article([
    crumbs.html,
    `<h1>${esc(org.name)}</h1>`,
    `<p>${esc(head.description)}</p>`,
    section("Teams", list(data.teams.map((t) => `${linkTo(t)} · ${esc(gameOf(t.discipline))}`))),
    section(
      "Players",
      list(data.players.map((p) => `${linkTo(p)} · ${esc(gameOf(p.discipline))}`)),
    ),
    ways(data.disciplines),
  ]);
  return {
    path,
    head,
    html,
    data: [
      {
        "@context": "https://schema.org",
        "@type": "SportsOrganization",
        name: org.name,
        url: `${origin}${path}`,
        ...(org.image ? { logo: org.image } : {}),
        subOrganization: data.teams.map((t) => sportsTeam(origin, t)),
      },
      crumbs.data,
    ],
    keep: 86_400,
  };
}

export interface SeasonData {
  season: { id: string; name: string; year: number; steps: { name: string }[]; rules?: string };
  disciplines: Discipline[];
  events: { id: string; name: string; start: string; end: string }[];
}

export function seasonPage(origin: string, data: SeasonData): SeoPage {
  const { season } = data;
  const path = href("season", season.id);
  const head = seasonHead(season);
  const crumbs = trail(origin, [{ name: season.name, path }]);
  const html = article([
    crumbs.html,
    `<h1>${esc(season.name)}</h1>`,
    `<p>${esc(head.description)}</p>`,
    section(
      "Steps",
      list(
        season.steps.map((s) => esc(s.name)),
        true,
      ),
    ),
    section("Events", eventLines(data.events)),
    ways(data.disciplines),
  ]);
  return { path, head, html, data: [crumbs.data], keep: 86_400 };
}

/** A page that is the same for everyone and says nothing the store holds. */
export function plainPage(path: string): SeoPage | null {
  const head = STATIC_HEADS[path];
  return head ? { path, head, html: "", data: [], keep: 86_400 } : null;
}

// ---- Sitemaps ----

/** A sitemap of addresses, as sitemaps.org writes one. */
export function sitemapOf(origin: string, paths: string[]): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${paths
    .map((p) => `<url><loc>${esc(`${origin}${p}`)}</loc></url>`)
    .join("\n")}\n</urlset>\n`;
}

/** The list of the sitemaps. */
export function sitemapIndexOf(origin: string, names: string[]): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${names
    .map((n) => `<sitemap><loc>${esc(`${origin}/sitemaps/${n}.xml`)}</loc></sitemap>`)
    .join("\n")}\n</sitemapindex>\n`;
}

/**
 * The writing of the pages, by number: part of the name a written page is kept under at the
 * edge, for up to two weeks. Raise it when what the pages say, or how, changes.
 */
export const WRITING = 1;

/** The address of one thing, for a sitemap. */
export function pathOf(kind: "match" | "team" | "player" | "tournament", id: string): string {
  return href(kind, id);
}
