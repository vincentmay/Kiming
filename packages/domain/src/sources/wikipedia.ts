import type { GameResult, MatchStatus } from "../model.ts";
import { DAY } from "../days.ts";

/**
 * Wikipedia's articles on the Counter-Strike Majors, read for what PandaScore's free plan
 * leaves out: the name of each map and its score in rounds. Nothing here fetches anything, so
 * it can be tested against a saved article.
 *
 * Every match of a Major's article is written as an `{{Esports match}}` template: the two
 * teams, the series score, and `map1`..`map5` with each map's score per team. Volunteers fill
 * them in as the event goes on, so a template may still be empty. The article's text is
 * CC BY-SA 4.0; the results themselves are facts, and Wikipedia is credited where they are
 * shown.
 */

/** One map of a match as the article gives it. */
export interface WikiMap {
  name: string;
  /** Rounds won by the article's first and second team; absent until the map is played. */
  scores?: [number, number];
}

/** One `{{Esports match}}` of an article. */
export interface WikiMatch {
  /** The teams as the article names them, links and notes taken away. */
  teams: [string, string];
  /** The series score, or absent while the template is not filled in yet. */
  score?: [number, number];
  /** True while nothing about the result is filled in. */
  pending: boolean;
  maps: WikiMap[];
  /** The day the match is played, `YYYY-MM-DD`, where the article says. */
  day?: string;
}

/** A match of the store, with what is needed to pair it with the article's. */
export interface StoredMatch {
  id: string;
  scheduledAt: string;
  status: MatchStatus;
  /** Each side's name and short name, in the store's order. */
  sides: { name: string; short?: string }[];
  /** Its games as the store has them; a drawn game has no winner here. */
  games: (Pick<GameResult, "label" | "status" | "scores"> & { winner?: number })[];
}

/** What the article adds to one game of a stored match, aligned with the store's sides. */
export interface GameFill {
  index: number;
  label: string;
  scores: number[];
  /** Who won it, by the store's side index: the store must still say the same when written. */
  winner: number;
}

export interface Fill {
  id: string;
  games: GameFill[];
}

export interface Plan {
  fills: Fill[];
  /** Matches both have but whose results do not agree, in words, for the log. */
  disagreements: string[];
  /** How many of the store's matches were found in the article. */
  paired: number;
}

// ---------------------------------------------------------------------------------------------
// Reading the article

/**
 * Every template of the given name, whole, from its opening braces to its closing ones. A
 * template may hold others (a note on a team's name), so the braces are counted.
 */
export function templates(wikitext: string, name: string): string[] {
  const out: string[] = [];
  const open = new RegExp(`\\{\\{\\s*${name}\\s*[|}\\n]`, "gi");
  for (let found = open.exec(wikitext); found; found = open.exec(wikitext)) {
    let depth = 0;
    let i = found.index;
    for (; i < wikitext.length - 1; i++) {
      const two = wikitext.slice(i, i + 2);
      const step = two === "{{" ? 1 : two === "}}" ? -1 : 0;
      if (!step) continue;
      depth += step;
      i++;
      if (depth === 0) break;
    }
    out.push(wikitext.slice(found.index, i + 1));
    open.lastIndex = i + 1;
  }
  return out;
}

/**
 * A template's named fields. A bar splits fields only outside links and inner templates:
 * `[[Heroic (esports)|HEROIC]]` is one value.
 */
export function fieldsOf(template: string): Record<string, string> {
  const body = template.replace(/^\{\{/, "").replace(/\}\}$/, "");
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < body.length; i++) {
    const two = body.slice(i, i + 2);
    const step = two === "{{" || two === "[[" ? 1 : two === "}}" || two === "]]" ? -1 : 0;
    if (step) {
      depth += step;
      i++;
    } else if (body[i] === "|" && depth === 0) {
      parts.push(body.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(body.slice(start));
  const fields: Record<string, string> = {};
  for (const part of parts.slice(1)) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    fields[part.slice(0, eq).trim().toLowerCase()] = part.slice(eq + 1).trim();
  }
  return fields;
}

/**
 * A value as it reads on the page: "[[Heroic (esports)|HEROIC]]" is "HEROIC", "GOSH{{efn|…}}"
 * is "GOSH", "''TBD''" is "TBD". A link with no other words keeps its title, less what the
 * title says in brackets to tell it apart from other articles: "Eternal Fire (esports)".
 */
export function plain(value: string | undefined): string {
  let text = value ?? "";
  // Inner templates are notes and flags; comments and references are not part of the value.
  for (let before = ""; before !== text;) {
    before = text;
    text = text.replace(/\{\{[^{}]*\}\}/g, "");
  }
  return text
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<ref[^>]*\/>/gi, "")
    .replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, "")
    .replace(/<[^>]+>/g, "")
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1")
    .replace(/'{2,}/g, "")
    .replace(/\s*\([^)]*\)\s*$/, "")
    .replace(/\s+/g, " ")
    .trim();
}

const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];

/** "November 24" in 2026, or "24 November 2026", as `2026-11-24`. */
export function dayOf(date: string | undefined, year: string | undefined): string | undefined {
  const text = plain(date).toLowerCase();
  const month = MONTHS.findIndex((m) => text.includes(m));
  const day = /\b(\d{1,2})\b/.exec(text.replace(/\b\d{4}\b/, ""))?.[1];
  const y = /\b(\d{4})\b/.exec(text)?.[1] ?? /\b(\d{4})\b/.exec(year ?? "")?.[1];
  if (month < 0 || !day || !y) return undefined;
  return `${y}-${String(month + 1).padStart(2, "0")}-${day.padStart(2, "0")}`;
}

/** A score as a whole number; a dash, a blank or anything else is no score. */
const number = (text: string | undefined): number | undefined => {
  const t = plain(text);
  return /^\d+$/.test(t) ? Number(t) : undefined;
};

/** A map's name as it is said in the game: "de_mirage" and "[[Mirage]]" are "Mirage". */
function mapName(text: string | undefined): string {
  const name = plain(text).replace(/^de_/i, "");
  if (!name || /^(tbd|tba|—|–|-|\?)$/i.test(name)) return "";
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** Every match of an article with both teams named. */
export function readArticle(wikitext: string): WikiMatch[] {
  return templates(wikitext, "Esports match").flatMap((template): WikiMatch[] => {
    const f = fieldsOf(template);
    const teams: [string, string] = [plain(f.team1), plain(f.team2)];
    if (teams.some((t) => !t || /^tb[da]$/i.test(t))) return [];
    const maps: WikiMap[] = [];
    for (let i = 1; i <= 7; i++) {
      const name = mapName(f[`map${i}`]);
      if (!name) continue;
      const a = number(f[`map${i}team1score`]);
      const b = number(f[`map${i}team2score`]);
      // Nought to nought is a map whose score nobody has entered yet.
      const played = a !== undefined && b !== undefined && a + b > 0;
      maps.push(played ? { name, scores: [a, b] } : { name });
    }
    const a = number(f.team1score);
    const b = number(f.team2score);
    const score: [number, number] | undefined =
      a !== undefined && b !== undefined ? [a, b] : undefined;
    // A template whose series score is nought to nought and whose maps have no score says
    // nothing about the result yet.
    const pending = !(score && score[0] + score[1] > 0) && !maps.some((m) => m.scores);
    return [
      { teams, score: pending ? undefined : score, pending, maps, day: dayOf(f.date, f.year) },
    ];
  });
}

// ---------------------------------------------------------------------------------------------
// Pairing with the store

/**
 * The same team is written differently by each source: "Ninjas in Pyjamas" and "NIP", "Made in
 * Brazil" and "MIBR". These are the names no rule below can tell are one.
 */
const ALIAS: Record<string, string> = {
  ninjasinpyjamas: "nip",
  natusvincere: "navi",
  madeinbrazil: "mibr",
  pvision: "parivision",
  themongolz: "mongolz",
  mongolz: "mongolz",
};

/**
 * A team's name as a key two sources' spellings can be compared by: lower case, letters and
 * digits only, and without the words that some sources add and others leave out ("Team
 * Liquid", "FUT Esports", "BetBoom Team").
 */
export function teamKey(name: string): string {
  const key = plain(name)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .replace(/^team(?=.{3})/, "")
    .replace(/(?<=.{2})(esports|gaming|team|clan)$/, "");
  return ALIAS[key] ?? key;
}

/**
 * Whether two keys name the same team. "heroic" and "heroic" are; so are "dendele" and
 * "dendelecs", where one is the start of the other and both are long enough to mean something.
 */
export function sameTeam(a: string, b: string): boolean {
  if (!a || !b) return false;
  return a === b || (a.length >= 3 && b.length >= 3 && (a.startsWith(b) || b.startsWith(a)));
}

/** Whether a side of the store is the team the article names. Short names must be exact. */
function isSide(wiki: string, side: { name: string; short?: string }): boolean {
  const key = teamKey(wiki);
  return sameTeam(key, teamKey(side.name)) || (!!side.short && key === teamKey(side.short));
}

/** How far apart the article's day and the store's time may be: a day either way, for zones. */
const SLACK = 1;

/** Which side won a pair of scores: 0, 1, or undefined when level. */
const ahead = (s: readonly number[]) => (s[0]! > s[1]! ? 0 : s[1]! > s[0]! ? 1 : undefined);

/** The side that won a stored series, by games won; undefined when level or unknown. */
function storedWinner(m: StoredMatch): number | undefined {
  const wins = [0, 1].map((i) => m.games.filter((g) => g.winner === i).length);
  return ahead(wins);
}

/**
 * Pairs the article's matches with the store's matches of the same event, and says what the
 * article adds to each: the name and score of every map it has, turned to the store's order of
 * sides. A match is paired by its two teams, either way round, on the same day give or take
 * one. Where the article and the store disagree on who won a map or the series, nothing is
 * taken from the article for that match: one of them is wrong, and it is not known which.
 */
export function plan(article: WikiMatch[], stored: StoredMatch[]): Plan {
  const used = new Set<WikiMatch>();
  const fills: Fill[] = [];
  const disagreements: string[] = [];
  let paired = 0;
  const ordered = [...stored].sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
  for (const m of ordered) {
    if (m.sides.length !== 2 || m.sides.some((s) => !s.name)) continue;
    const at = Date.parse(m.scheduledAt);
    const candidates = article
      .filter((w) => !used.has(w))
      .flatMap((w) => {
        const straight = isSide(w.teams[0], m.sides[0]!) && isSide(w.teams[1], m.sides[1]!);
        const flipped = isSide(w.teams[0], m.sides[1]!) && isSide(w.teams[1], m.sides[0]!);
        if (!straight && !flipped) return [];
        // Two teams can meet twice in one event: the day tells the meetings apart.
        const apart = w.day
          ? Math.abs(Math.floor(at / DAY) - Math.floor(Date.parse(`${w.day}T00:00:00Z`) / DAY))
          : 0;
        return apart > SLACK ? [] : [{ w, flipped: !straight, apart }];
      })
      .sort((a, b) => a.apart - b.apart);
    const found = candidates[0];
    if (!found) continue;
    used.add(found.w);
    paired++;
    const { w, flipped } = found;
    if (w.pending) continue;
    const turn = (s: readonly number[]) => (flipped ? [s[1]!, s[0]!] : [s[0]!, s[1]!]);
    const said = `${m.sides.map((s) => s.name).join(" vs ")} (${m.id})`;

    // The series: compared where the store has it finished and the article has a winner.
    const theirs = w.score ? ahead(turn(w.score)) : undefined;
    const ours = storedWinner(m);
    if (m.status === "finished" && theirs !== undefined && theirs !== ours) {
      disagreements.push(
        `${said}: Wikipedia ${turn(w.score!).join("-")}, the store ${ours === undefined ? "no winner" : `side ${ours}`}`,
      );
      continue;
    }
    const games: GameFill[] = [];
    let clash = "";
    w.maps.forEach((map, index) => {
      if (!map.scores || clash) return;
      const game = m.games[index];
      if (!game || game.status !== "finished" || typeof game.winner !== "number") return;
      const scores = turn(map.scores);
      if (ahead(scores) !== game.winner) {
        clash = `${said}: map ${index + 1} ${map.name} ${scores.join("-")} on Wikipedia, won by side ${game.winner} in the store`;
        return;
      }
      games.push({ index, label: map.name, scores, winner: game.winner });
    });
    if (clash) {
      disagreements.push(clash);
      continue;
    }
    if (games.length) fills.push({ id: m.id, games });
  }
  return { fills, disagreements, paired };
}

// ---------------------------------------------------------------------------------------------
// Finding the article

/**
 * Whether a search result can be the article on an event: a Major of the event's year, sharing
 * a word with the event's name beyond "Major" and the year ("Singapore", "PGL").
 */
export function titleFits(title: string, eventName: string, year: string): boolean {
  if (!title.includes(year) || !/\bmajor\b/i.test(title)) return false;
  const words = (s: string) =>
    s
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 3 && w !== "major" && !/^\d+$/.test(w));
  const own = new Set(words(eventName));
  return words(title).some((w) => own.has(w));
}

/**
 * Whether an article's matches are played within the event's days, a day either way. An
 * article that names no day at all is not ruled out by this.
 */
export function daysFit(article: WikiMatch[], start: string, end: string): boolean {
  const days = article.flatMap((m) => (m.day ? [Date.parse(`${m.day}T00:00:00Z`)] : []));
  if (!days.length) return true;
  const from = Date.parse(`${start}T00:00:00Z`) - SLACK * DAY;
  const to = Date.parse(`${end}T00:00:00Z`) + SLACK * DAY;
  return days.some((d) => d >= from && d <= to);
}

const API = "https://en.wikipedia.org/w/api.php";

/** The address that searches Wikipedia's articles for an event's name. */
export function searchUrl(query: string): string {
  return `${API}?action=query&list=search&srsearch=${encodeURIComponent(query)}&srnamespace=0&srlimit=5&format=json&formatversion=2`;
}

/** The address of an article's wikitext and revision. */
export function articleUrl(title: string): string {
  return `${API}?action=parse&page=${encodeURIComponent(title)}&prop=wikitext%7Crevid&redirects=1&format=json&formatversion=2`;
}
