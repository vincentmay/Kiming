import type { Season, StepRule } from "./types.ts";

/**
 * League of Legends, 2027, as far as it had been announced on 28 November 2026.
 *
 * Riot's "LoL Esports 2027 and beyond" (13 November 2026) names the hosts and says the formats
 * and the qualification follow in January 2027:
 * https://lolesports.com/en-GB/lolesports/news/lol-esports-2027-and-beyond
 * - First Stand 2027 is a one-off, larger "First Stand: All In", held in China.
 * - MSI 2027 is in Valencia, Spain (Feria de Valencia).
 * - Worlds 2027 is in Japan (Swiss stage, Nagoya) and Korea (knockouts in Suwon, the final in
 *   Seoul). How many teams each region sends has not been decided.
 *
 * Of the leagues, only the LEC has announced its 2027 season (16 November 2026): three splits,
 * Winter, Spring and Summer, each ten teams in a single round robin, the top six to the playoffs;
 * Winter begins on 15 January.
 * https://lolesports.com/en-GB/lolesports/news/2027-lec-a-look-at-the-year-ahead
 * What the LEC's places lead to abroad is not announced, so its playoffs lead nowhere here yet.
 *
 * The LCK, LPL, LCS, LCP and CBLOL had announced nothing about 2027 beyond their promotion
 * events, so they are left out. The months of every step below but Winter's start are guesses
 * from 2026 and are marked as such.
 */

const PLAN = "https://lolesports.com/en-GB/lolesports/news/lol-esports-2027-and-beyond";
const LEC_2027 = "https://lolesports.com/en-GB/lolesports/news/2027-lec-a-look-at-the-year-ahead";
const INTL = "lol-intl-2027";

const UNANNOUNCED = "Format, days and qualification are announced in January 2027";

const INTERNATIONAL: StepRule[] = [
  {
    key: "first-stand",
    name: "First Stand: All In",
    international: true,
    roughly: true,
    start: "2027-03-15",
    end: "2027-03-28",
    format: "bracket",
    names: [/first stand/i],
    leaguepedia: "2027 First Stand: All In",
    leads: [],
    source: PLAN,
    uncertain: UNANNOUNCED,
  },
  {
    key: "msi",
    name: "MSI",
    international: true,
    roughly: true,
    start: "2027-06-25",
    end: "2027-07-11",
    format: "bracket",
    names: [/mid.?season invitational|\bmsi\b(?!.*road)/i],
    leaguepedia: "2027 Mid-Season Invitational",
    leads: [],
    source: PLAN,
    uncertain: UNANNOUNCED,
  },
  {
    key: "worlds",
    name: "Worlds",
    international: true,
    roughly: true,
    start: "2027-10-01",
    end: "2027-11-14",
    format: "swiss",
    names: [/world championship|\bworlds\b/i],
    leaguepedia: "2027 Season World Championship",
    leads: [],
    source: PLAN,
    uncertain: "How many teams each region sends has not been decided",
  },
];

/** One split of the LEC: a single round robin of ten, the top six to its playoffs. */
function split(key: string, name: string, days: [string, string], rough: boolean): StepRule[] {
  const words = name.toLowerCase();
  return [
    {
      key,
      name,
      roughly: rough,
      start: days[0],
      end: days[1],
      format: "table",
      size: 10,
      names: [new RegExp(`^(?!.*play.?offs?).*${words}`, "i")],
      leads: [
        { from: 1, to: 6, label: `${name} Playoffs`, step: `${key}-playoffs`, source: LEC_2027 },
      ],
      source: LEC_2027,
    },
    {
      key: `${key}-playoffs`,
      name: `${name} Playoffs`,
      roughly: true,
      start: days[1],
      end: days[1],
      format: "bracket",
      size: 6,
      names: [new RegExp(`${words}.*play.?offs?|play.?offs?.*${words}`, "i")],
      leads: [],
      source: LEC_2027,
      uncertain: "What its places lead to is not announced",
    },
  ];
}

const abroad = (key: string): StepRule => {
  const rule = INTERNATIONAL.find((s) => s.key === key)!;
  return { ...rule, ref: `${INTL}/${key}`, names: undefined, leaguepedia: undefined };
};

export const LOL_2027_SEASONS: Season[] = [
  {
    id: "lol-lec-2027",
    game: "lol",
    name: "LEC season 2027",
    short: "LEC",
    year: 2027,
    region: "LEC",
    league: /^lec\b/i,
    steps: [
      ...split("winter", "Winter", ["2027-01-15", "2027-02-21"], true),
      abroad("first-stand"),
      ...split("spring", "Spring", ["2027-03-27", "2027-05-30"], true),
      abroad("msi"),
      ...split("summer", "Summer", ["2027-07-24", "2027-09-19"], true),
      abroad("worlds"),
    ],
    unknown: [
      "What the LEC's places lead to in 2027: First Stand, MSI and Worlds qualification are announced in January 2027.",
    ],
    rules: LEC_2027,
  },
  {
    id: INTL,
    game: "lol",
    name: "LoL international season 2027",
    short: "International",
    year: 2027,
    steps: INTERNATIONAL,
    unknown: ["Formats, days and slots by region: announced in January 2027."],
    rules: PLAN,
  },
];
