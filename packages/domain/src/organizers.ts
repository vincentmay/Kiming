import type { DisciplineId, Tournament } from "./model.ts";

/**
 * Who runs an event: Kiming's own list of organisers and the rules that tie events to them.
 *
 * No source Kiming reads names an event's organiser: PandaScore and Lichess leave it out, and
 * only Trackmania's own rules (`sources/nadeo.ts`) say it. So the list is written by hand, the
 * way Liquipedia keeps it: one organiser per brand (ESL and DreamHack apart, each naming its
 * owner), and an event may have several (Valve and PGL ran The International 2025). An event is
 * tied to an organiser by the series the source files it under, its game and its year, never by
 * a guess: what no rule names has no organiser. Each rule says where it was checked.
 */

export interface Organizer {
  /** The page's address: `/organizer/pgl`. */
  id: string;
  name: string;
  /** The company's own name, where it differs from the brand: "PGL Esports". */
  full?: string;
  /** The company that owns it, in words. */
  parent?: string;
  country?: string;
  city?: string;
  /** The year it began. */
  founded?: number;
  site?: string;
  /**
   * The series whose events carry the organiser's own mark ("PGL" for PGL): the page shows
   * that mark. Without one, the page draws the organiser's letters.
   */
  markSeries?: string;
  /** Where the facts above were read. */
  source?: string;
}

/** One rule: the events it covers, and who runs them. */
export interface HostRule {
  hosts: string[];
  /** Only events of this game. */
  game?: DisciplineId;
  /** The series' names as the source files them, matched whole, ignoring case. */
  series?: string[];
  /** Or a pattern on the series' name (or, without one, the event's name). */
  pattern?: RegExp;
  /** Or what the source itself names as the organiser (Trackmania's rules). */
  said?: string[];
  /** The first and last year it holds for, by the event's first day. */
  from?: number;
  to?: number;
  /** Where it was checked. */
  source: string;
}

const LQ = "https://liquipedia.net";

export const ORGANIZERS: Organizer[] = [
  {
    id: "pgl",
    name: "PGL",
    full: "PGL Esports",
    country: "Romania",
    city: "Bucharest",
    founded: 2002,
    site: "https://www.pglesports.com",
    markSeries: "PGL",
    source: `${LQ}/counterstrike/PGL`,
  },
  {
    id: "esl",
    name: "ESL",
    full: "ESL Gaming",
    parent: "ESL FACEIT Group",
    country: "Germany",
    city: "Cologne",
    founded: 2000,
    site: "https://eslgaming.com",
    source: `${LQ}/counterstrike/ESL`,
  },
  {
    id: "blast",
    name: "BLAST",
    country: "Denmark",
    city: "Copenhagen",
    founded: 2016,
    site: "https://blast.tv",
    source: `${LQ}/counterstrike/BLAST`,
  },
  {
    id: "dreamhack",
    name: "DreamHack",
    full: "DreamHack AB",
    country: "Sweden",
    city: "Stockholm",
    founded: 1994,
    site: "https://dreamhack.com",
    source: `${LQ}/counterstrike/DreamHack`,
  },
  {
    id: "esea",
    name: "ESEA",
    parent: "ESL",
    country: "United States",
    founded: 2003,
    site: "https://play.esea.net",
    markSeries: "ESEA",
    source: `${LQ}/counterstrike/ESEA`,
  },
  {
    id: "starladder",
    name: "StarLadder",
    parent: "NODWIN Gaming",
    country: "Ukraine",
    city: "Kyiv",
    founded: 2011,
    site: "https://starladder.com",
    markSeries: "StarLadder",
    source: `${LQ}/counterstrike/StarLadder`,
  },
  {
    id: "perfect-world",
    name: "Perfect World",
    country: "China",
    city: "Shanghai",
    founded: 2004,
    site: "https://www.pwesports.cn",
    markSeries: "Perfect World",
    source: `${LQ}/counterstrike/Perfect_World`,
  },
  {
    id: "weplay",
    name: "WePlay",
    full: "WePlay Esports",
    markSeries: "WePlay",
  },
  {
    id: "fissure",
    name: "FISSURE",
    country: "Serbia",
    city: "Belgrade",
    founded: 2022,
    site: "https://fissure.pro",
    source: `${LQ}/dota2/FISSURE`,
  },
  { id: "grid", name: "GRID", full: "GRID Esports" },
  { id: "riot-games", name: "Riot Games", country: "United States", city: "Los Angeles" },
  { id: "tj-sports", name: "TJ Sports", country: "China", site: "https://www.tjsports.com" },
  { id: "valve", name: "Valve", country: "United States", city: "Bellevue" },
  { id: "ubisoft", name: "Ubisoft", country: "France" },
  { id: "epic-games", name: "Epic Games", country: "United States" },
  {
    id: "ewc-foundation",
    name: "Esports World Cup Foundation",
    country: "Saudi Arabia",
    city: "Riyadh",
    markSeries: "Esports World Cup",
  },
  { id: "nadeo", name: "Nadeo", country: "France" },
  { id: "overdrive", name: "OverDrive" },
  { id: "tm-summit", name: "TM Summit" },
  {
    id: "fide",
    name: "FIDE",
    full: "International Chess Federation",
    country: "Switzerland",
    city: "Lausanne",
    founded: 1924,
    site: "https://www.fide.com",
  },
  { id: "grand-chess-tour", name: "Grand Chess Tour", site: "https://grandchesstour.org" },
  { id: "norway-chess", name: "Norway Chess", country: "Norway" },
  { id: "tata-steel-chess", name: "Tata Steel Chess", country: "Netherlands" },
  { id: "freestyle-chess", name: "Freestyle Chess" },
  { id: "chess-com", name: "Chess.com" },
  { id: "lichess", name: "Lichess" },
];

const LOL_RIOT = [
  "Worlds",
  "Mid-Season Invitational",
  "Mid-Season Cup",
  "First Stand",
  "All-Star",
  "LEC",
  "EU LCS",
  "LCS",
  "NA LCS",
  "LTA",
  "LTA North",
  "LTA South",
  "CBLOL",
  "EMEA Masters",
  "European Masters",
];

export const HOST_RULES: HostRule[] = [
  { hosts: ["pgl"], pattern: /^PGL\b/i, source: `${LQ}/counterstrike/PGL/2025/Astana` },
  {
    hosts: ["esl"],
    pattern: /^(ESL\b(?! ESEA)|IEM$|Intel Extreme Masters\b)/i,
    source: `${LQ}/counterstrike/Intel_Extreme_Masters/2025/Cologne`,
  },
  {
    hosts: ["esl"],
    game: "dota2",
    series: ["DreamLeague"],
    from: 2025,
    source: `${LQ}/dota2/DreamLeague/27`,
  },
  { hosts: ["blast"], pattern: /^BLAST\b/i, source: `${LQ}/counterstrike/BLAST/Major/2025/Austin` },
  { hosts: ["dreamhack"], pattern: /^DreamHack\b/i, source: `${LQ}/counterstrike/DreamHack` },
  { hosts: ["esea"], pattern: /^(ESL )?ESEA\b/i, source: `${LQ}/counterstrike/ESEA` },
  {
    hosts: ["starladder"],
    pattern: /^(StarLadder|StarSeries)\b/i,
    source: `${LQ}/counterstrike/StarLadder`,
  },
  {
    hosts: ["perfect-world"],
    pattern: /^Perfect World\b/i,
    source: `${LQ}/counterstrike/Perfect_World`,
  },
  { hosts: ["weplay"], pattern: /^WePlay\b/i, source: "the series' own name" },
  { hosts: ["fissure"], pattern: /^FISSURE\b/i, source: `${LQ}/dota2/FISSURE` },
  {
    hosts: ["grid"],
    pattern: /^CCT\b/i,
    source: `${LQ}/counterstrike/Champion_of_Champions_Tour`,
  },
  {
    hosts: ["riot-games"],
    game: "lol",
    series: LOL_RIOT,
    source: `${LQ}/leagueoflegends/World_Championship/2025`,
  },
  {
    hosts: ["riot-games"],
    game: "valorant",
    series: ["VCT"],
    source: `${LQ}/valorant/VCT/2025/Champions`,
  },
  {
    hosts: ["tj-sports"],
    game: "lol",
    series: ["LPL"],
    source: `${LQ}/leagueoflegends/LPL/2026/Split_1`,
  },
  {
    hosts: ["valve"],
    game: "dota2",
    series: ["The International"],
    source: `${LQ}/dota2/The_International/2025`,
  },
  {
    hosts: ["pgl"],
    game: "dota2",
    series: ["The International"],
    from: 2025,
    to: 2025,
    source: `${LQ}/dota2/The_International/2025`,
  },
  {
    hosts: ["epic-games", "blast"],
    game: "rocket-league",
    pattern: /^RLCS\b/i,
    from: 2024,
    source: `${LQ}/rocketleague/Rocket_League_Championship_Series/2024`,
  },
  {
    hosts: ["ubisoft"],
    game: "r6siege",
    series: ["Six Invitational"],
    source: `${LQ}/rainbowsix/Six_Invitational/2026`,
  },
  {
    hosts: ["blast"],
    game: "r6siege",
    series: ["Six Invitational"],
    from: 2026,
    source: `${LQ}/rainbowsix/Six_Invitational/2026`,
  },
  {
    hosts: ["ewc-foundation"],
    series: ["Esports World Cup"],
    source: `${LQ}/counterstrike/Esports_World_Cup/2025`,
  },
  {
    hosts: ["esl"],
    game: "cs2",
    series: ["Esports World Cup"],
    from: 2025,
    to: 2025,
    source: `${LQ}/counterstrike/Esports_World_Cup/2025`,
  },
  {
    hosts: ["ewc-foundation"],
    said: ["Esports World Cup", "Esports World Cup Foundation"],
    source: "sources/nadeo.ts",
  },
  { hosts: ["nadeo"], said: ["Nadeo"], source: "sources/nadeo.ts" },
  { hosts: ["overdrive"], said: ["OverDrive"], source: "sources/nadeo.ts" },
  { hosts: ["tm-summit"], said: ["TM Summit"], source: "sources/nadeo.ts" },
  { hosts: ["riot-games"], said: ["Riot Games"], source: "the source's own word" },
  { hosts: ["fide"], game: "chess", pattern: /\bFIDE\b/, source: "the event's own name" },
  {
    hosts: ["grand-chess-tour"],
    game: "chess",
    pattern: /\bGrand Chess Tour\b/i,
    source: "the event's own name",
  },
  {
    hosts: ["norway-chess"],
    game: "chess",
    pattern: /^Norway Chess\b/i,
    source: "the event's own name",
  },
  {
    hosts: ["tata-steel-chess"],
    game: "chess",
    pattern: /\bTata Steel Chess\b/i,
    source: "the event's own name",
  },
  {
    hosts: ["freestyle-chess"],
    game: "chess",
    pattern: /\bFreestyle Chess\b/i,
    source: "the event's own name",
  },
  {
    hosts: ["chess-com"],
    game: "chess",
    pattern: /\b(Chess\.com|Champions Chess Tour|Titled Tuesday)\b/i,
    source: "the event's own name",
  },
  { hosts: ["lichess"], game: "chess", pattern: /\bLichess\b/i, source: "the event's own name" },
];

/** The organiser's letters, where no mark of its own is shown: "PGL", "EWC" for the EWC Foundation. */
export function lettersOf(o: Pick<Organizer, "name">): string {
  if (o.name.length <= 4) return o.name.toUpperCase();
  return o.name
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 3)
    .toUpperCase();
}

const BY_ID = new Map(ORGANIZERS.map((o) => [o.id, o]));

export function organizerById(id: string): Organizer | undefined {
  return BY_ID.get(id);
}

type Hosted = Pick<Tournament, "discipline" | "name" | "series" | "organizer" | "start">;

function fits(rule: HostRule, t: Hosted, said: string): boolean {
  if (rule.game && rule.game !== t.discipline) return false;
  const year = Number(t.start.slice(0, 4));
  if (rule.from && !(year >= rule.from)) return false;
  if (rule.to && !(year <= rule.to)) return false;
  const series = (t.series ?? "").trim();
  if (rule.series) return rule.series.some((s) => s.toLowerCase() === series.toLowerCase());
  if (rule.pattern) return rule.pattern.test(series || t.name);
  if (rule.said) return rule.said.some((s) => s.toLowerCase() === said.toLowerCase());
  return false;
}

/**
 * The organisers of an event, by id, in the order the rules name them; none where no rule
 * covers it. `said` is what the source itself named, kept apart from Kiming's own word.
 */
export function hostsOf(t: Hosted, said = t.organizer): string[] {
  const ids: string[] = [];
  for (const rule of HOST_RULES)
    if (fits(rule, t, said ?? "")) for (const id of rule.hosts) if (!ids.includes(id)) ids.push(id);
  return ids;
}

/**
 * The part of an event its organisers decide: their ids, and their names as the event's
 * organiser. An event no rule covers keeps the organiser its source named.
 */
export function hostsPart(
  t: Hosted & Pick<Tournament, "hosts">,
): Pick<Tournament, "hosts" | "organizer"> {
  const ids = hostsOf(t);
  // An event that had Kiming's word and no longer fits a rule loses it: what stands there is
  // Kiming's, not the source's.
  if (!ids.length) return { organizer: t.hosts?.length ? "" : t.organizer };
  return {
    hosts: ids,
    organizer: ids.map((id) => BY_ID.get(id)!.name).join(", "),
  };
}

/** One event as an organiser's page lists it: small, so that hundreds can be read at once. */
export interface HostedEvent {
  id: string;
  name: string;
  discipline: DisciplineId;
  series?: string;
  tier: Tournament["tier"];
  start: string;
  end: string;
  country?: string;
  city?: string;
  prize?: { amount: number; currency: string };
  image?: string;
  /** Who won it, where that is known. */
  winners?: string[];
  /** How many took part. */
  field: number;
}

/**
 * The country an event is played in. PandaScore files some held in Seoul under North Korea,
 * where none of the games has an event.
 */
export function hostCountry(code: string | undefined): string | undefined {
  return code === "KP" ? "KR" : code;
}

export function hostedEvent(t: Tournament): HostedEvent {
  const won = t.placements?.find((p) => p.rank === 1)?.competitorIds;
  return {
    id: t.id,
    name: t.name,
    discipline: t.discipline,
    ...(t.series && { series: t.series }),
    tier: t.tier,
    start: t.start,
    end: t.end,
    ...(t.location?.country && { country: t.location.country }),
    ...(t.location?.city && { city: t.location.city }),
    ...(t.prize && { prize: { amount: t.prize.amount, currency: t.prize.currency } }),
    ...(t.image && { image: t.image }),
    ...(won?.length && { winners: won }),
    field: t.participantIds.length,
  };
}
