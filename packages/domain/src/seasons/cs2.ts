import type { Board, Season, Slot, StepRule } from "./types.ts";

/**
 * Counter-Strike 2 has no league seasons. What a season is elsewhere is, here, the road to each
 * Major: Valve invites all thirty-two teams by its regional standings (VRS) as they stood on a
 * set day, region by region, each to the stage its rank earns. So a "season" here is one Major:
 * the standings that invited its field, then the Major itself.
 *
 * Valve's rules for the Major, read 2026-11-28:
 * https://raw.githubusercontent.com/ValveSoftware/counter-strike_rules_and_regs/main/major-supplemental-rulebook.md
 *   "The Major features 32 teams: 16 teams are invited to Stage 1 from the Valve Regional
 *   Standing. 8 teams are invited to Stage 2 [...]. 8 teams are invited to Stage 3 [...]."
 *   "One Stage 2 invitation is assigned to the region for every team of that region that reached
 *   Stage 3 of the previous Major." "One Stage 3 invitation is assigned to the region for every
 *   team of that region that reached the Playoffs of the previous Major."
 *   "The three VRS regions are EU, Americas, and Asia, and these three lists are used for the
 *   purposes of invitation." "If a roster declines an invitation [...] the next-highest ranked
 *   roster receives their invitation."
 * The rulebook's own table of slots is still the one of the Austin Major (2025), so the slots
 * of each 2026 Major are taken from its Wikipedia article instead.
 *
 * The standings each Major used are published under `invitation/<year>/` in Valve's repository
 * (github.com/ValveSoftware/counter-strike_regional_standings), one file per region and day.
 * The daily job reads them by name (`convex/seasons.ts`).
 *
 * Other circuits: no published rule makes a place at ESL Pro League, BLAST or IEM earn a slot at
 * another top event; their invitations are by VRS too (Valve's tournament operation
 * requirements, rule 3.7). The one route that is published, ESL Challenger League's regional
 * finals winners going to the next ESL Pro League season, is played below the events Kiming
 * follows, so it is left out.
 * https://pro.eslgaming.com/tour/2025/11/esl-pro-league-season-24-additional-information/
 */

const RULEBOOK =
  "https://raw.githubusercontent.com/ValveSoftware/counter-strike_rules_and_regs/main/major-supplemental-rulebook.md";
const REGIONS = [
  { key: "europe", name: "Europe" },
  { key: "americas", name: "Americas" },
  { key: "asia", name: "Asia" },
];

/** A region's standings on the invitation day, with the ranks that earn each stage. */
function invitations(
  region: "europe" | "americas" | "asia",
  day: string,
  slots: [stage3: number, stage2: number, stage1: number],
  source: string,
  uncertain?: string,
): StepRule {
  const [s3, s2, s1] = slots;
  const leads = [
    { from: 1, to: s3, label: "Stage 3", step: "major" },
    { from: s3 + 1, to: s3 + s2, label: "Stage 2", step: "major" },
    { from: s3 + s2 + 1, to: s3 + s2 + s1, label: "Stage 1", step: "major" },
  ]
    .filter((lead) => lead.to >= lead.from)
    .map((lead) => ({
      ...lead,
      source,
      uncertain:
        uncertain ??
        "A rank earns the stage only if the teams above it accept: a declined invitation passes down the list",
    }));
  const name = REGIONS.find((r) => r.key === region)!.name;
  return {
    key: `vrs-${region}`,
    name: `${name} VRS`,
    hidden: true,
    start: day,
    end: day,
    format: "cut",
    leads,
    source,
  };
}

/** The slots of a Major's board, region by region, stage by stage, from the ranks that earn them. */
function slotsOf(season: string, rules: StepRule[]): Slot[] {
  return rules.flatMap((rule) => {
    const region = rule.key.replace("vrs-", "");
    return rule.leads.flatMap((lead) =>
      Array.from({ length: lead.to - lead.from + 1 }, (_, i) => ({
        region,
        stage: lead.label,
        fill: { step: `${season}/${rule.key}`, place: lead.from + i },
        label: `VRS ${lead.from + i}`,
        source: lead.source,
        uncertain: lead.uncertain,
      })),
    );
  });
}

/**
 * The Major itself: one event, three Swiss stages of sixteen (eight go on from each) and a
 * playoff of eight. Kiming draws the stages on the event's own page.
 */
function major(start: string, end: string, names: RegExp[], source: string): StepRule {
  return {
    key: "major",
    name: "Major",
    start,
    end,
    format: "swiss",
    size: 32,
    names,
    leads: [],
    source,
  };
}

const COLOGNE = "cs2-major-cologne-2026";
const COLOGNE_WIKI = "https://en.wikipedia.org/wiki/IEM_Cologne_Major_2026";
const cologneVrs = [
  invitations("europe", "2026-04-06", [6, 5, 6], COLOGNE_WIKI),
  invitations("americas", "2026-04-06", [1, 3, 6], COLOGNE_WIKI),
  invitations("asia", "2026-04-06", [1, 0, 4], COLOGNE_WIKI),
];

const SINGAPORE = "cs2-major-singapore-2026";
const SINGAPORE_WIKI = "https://en.wikipedia.org/wiki/PGL_Major_Singapore_2026";
const singaporeVrs = [
  invitations("europe", "2026-11-02", [6, 6, 6], SINGAPORE_WIKI),
  invitations("americas", "2026-11-02", [2, 1, 6], SINGAPORE_WIKI),
  invitations("asia", "2026-11-02", [0, 1, 4], SINGAPORE_WIKI),
];

const board = (season: string, title: string, rules: StepRule[]): Board => ({
  key: "invited",
  title,
  step: `${season}/major`,
  regions: REGIONS,
  slots: slotsOf(season, rules),
});

const MAJORS_2027 =
  "https://dotesports.com/counter-strike/news/2027-cs2-majors-buenos-aires-shanghai";

/** The share of the 2027 invitations that is still to be settled, said once for both Majors. */
const TO_BE_SET = [
  "Which region gets how many Stage 2 and Stage 3 invitations follows from how far each region's teams got at the Major before (Valve's rulebook).",
  "The day of the standings that will invite the field has not been announced.",
];

export const CS2_SEASONS: Season[] = [
  {
    id: COLOGNE,
    game: "cs2",
    name: "IEM Cologne Major 2026",
    short: "Cologne Major",
    year: 2026,
    steps: [
      ...cologneVrs,
      {
        key: "invites",
        name: "Invitations",
        start: "2026-04-06",
        end: "2026-04-07",
        format: "cut",
        leads: [],
        // ESL confirmed the invitations the day after the standings were published.
        source: COLOGNE_WIKI,
      },
      major("2026-06-02", "2026-06-21", [/cologne/i], COLOGNE_WIKI),
    ],
    own: [board(COLOGNE, "Road to Cologne", cologneVrs)],
    boards: [`${COLOGNE}/invited`],
    rules: RULEBOOK,
  },
  {
    id: SINGAPORE,
    game: "cs2",
    name: "PGL Major Singapore 2026",
    short: "Singapore Major",
    year: 2026,
    steps: [
      ...singaporeVrs,
      {
        key: "invites",
        name: "Invitations",
        start: "2026-11-02",
        end: "2026-11-09",
        format: "cut",
        leads: [],
        // The standings of 2 November; PGL confirmed the invitations on 9 November.
        source: SINGAPORE_WIKI,
      },
      major("2026-11-24", "2026-12-13", [/singapore/i], SINGAPORE_WIKI),
    ],
    own: [board(SINGAPORE, "Road to Singapore", singaporeVrs)],
    boards: [`${SINGAPORE}/invited`],
    unknown: [
      "Four teams play under other names in Singapore because of local gambling rules: BetBoom as BB Team, 1win as THE ONE, PARIVISION as PVISION, BC.Game as GOSH (Wikipedia).",
    ],
    rules: RULEBOOK,
  },
  {
    id: "cs2-major-buenos-aires-2027",
    game: "cs2",
    name: "Buenos Aires Major 2027",
    short: "Buenos Aires Major",
    year: 2027,
    steps: [
      {
        key: "invites",
        name: "Invitations",
        roughly: true,
        start: "2027-04-05",
        end: "2027-04-12",
        format: "cut",
        leads: [],
        source: RULEBOOK,
        uncertain: "Not announced; about eight weeks before the Major, as for Cologne 2026",
      },
      major("2027-05-31", "2027-06-20", [/buenos aires/i], MAJORS_2027),
    ],
    unknown: TO_BE_SET,
    rules: RULEBOOK,
  },
  {
    id: "cs2-major-shanghai-2027",
    game: "cs2",
    name: "Shanghai Major 2027",
    short: "Shanghai Major",
    year: 2027,
    steps: [
      {
        key: "invites",
        name: "Invitations",
        roughly: true,
        start: "2027-10-04",
        end: "2027-10-11",
        format: "cut",
        leads: [],
        source: RULEBOOK,
        uncertain: "Not announced; about three weeks before the Major, as for Singapore 2026",
      },
      major(
        "2027-11-22",
        "2027-12-12",
        [/shanghai/i],
        "https://insider-gaming.com/perfect-world-confirm-shanghai-major-2027/",
      ),
    ],
    unknown: TO_BE_SET,
    rules: RULEBOOK,
  },
];

/**
 * The standings files a Major's invitations were made from, by region: what the daily job asks
 * Valve's repository for. Only Majors whose invitation day is known are listed.
 */
export const INVITATION_FILES: { season: string; day: string }[] = [
  { season: COLOGNE, day: "2026-04-06" },
  { season: SINGAPORE, day: "2026-11-02" },
];
