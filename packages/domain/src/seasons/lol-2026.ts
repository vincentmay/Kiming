import type { Board, Lead, Season, Slot, StepFormat, StepRule } from "./types.ts";

/**
 * League of Legends, 2026: every league's season and the international events between them,
 * with what each place earned.
 *
 * Leaguepedia (lol.fandom.com, CC BY-SA 3.0) has the steps and their days in its `Tournaments`
 * table, but its `TournamentResults.Qualified` column is empty for 2026, so what a place leads to
 * is written here by hand. Read 2026-11-28 from each event's Leaguepedia page (its Format
 * section), from Riot's announcements and from Wikipedia; the page each rule was read from is
 * next to it. Where Leaguepedia and Riot word a rule differently, Leaguepedia's wording is kept
 * and the rule is marked uncertain.
 *
 * Riot's rule for both international events, read the same day:
 * https://lolesports.com/en-US/news/msi-and-worlds-updates
 * - MSI: the top two of the LCK, LPL, LEC, LCS and LCP, and the champion of the CBLOL; a region's
 *   champion starts in the Bracket Stage, its second team in the Play-In.
 * - Worlds: three teams from each of the five big leagues and two from the CBLOL, one more for
 *   the region of the MSI champion and one more for the region that came second at MSI.
 *
 * 2027 is left out but for what was announced by 28 November 2026 (`lol-2027.ts`): Riot's
 * "LoL Esports 2027 and beyond" (13 November 2026) names the hosts of First Stand, MSI and Worlds
 * and says formats and qualification come in January 2027.
 */

const LP = (page: string) => `https://lol.fandom.com/wiki/${page.replaceAll(" ", "_")}`;
const RIOT = "https://lolesports.com/en-US/news/msi-and-worlds-updates";
const INTL = "lol-intl-2026";
const FIRST_STAND = `${INTL}/first-stand`;
const MSI = `${INTL}/msi`;
const EWC = `${INTL}/ewc`;
const WORLDS = `${INTL}/worlds`;

/** A band of places and what it leads to. */
function lead(
  from: number,
  to: number,
  label: string,
  source: string,
  more: Partial<Lead> = {},
): Lead {
  return { from, to, label, source, ...more };
}

/** A step of a league, with the page of the wiki it was read from. */
function step(
  key: string,
  name: string,
  page: string,
  days: [string, string],
  format: StepFormat,
  names: RegExp[],
  leads: Lead[],
  more: Partial<StepRule> = {},
): StepRule {
  return {
    key,
    name,
    start: days[0],
    end: days[1],
    format,
    names,
    leaguepedia: page,
    leads,
    source: LP(page),
    ...more,
  };
}

/** An international event as one league's path passes through it. */
function abroad(ref: string): StepRule {
  const rule = INTERNATIONAL.find((s) => `${INTL}/${s.key}` === ref)!;
  return { ...rule, ref, names: undefined, leaguepedia: undefined };
}

/** Words for a part of a league that is not its playoffs, and for its playoffs. */
const before = (words: string) => new RegExp(`^(?!.*play.?offs?).*${words}`, "i");
const playoffs = (words: string) => new RegExp(`${words}.*play.?offs?|play.?offs?.*${words}`, "i");

const INTERNATIONAL: StepRule[] = [
  {
    key: "first-stand",
    name: "First Stand",
    international: true,
    start: "2026-03-16",
    end: "2026-03-22",
    format: "bracket",
    size: 8,
    names: [/first stand/i],
    leaguepedia: "2026 First Stand",
    leads: [
      lead(1, 1, "MSI bye for its region", LP("2026 First Stand"), {
        note: "its 2nd team starts in the Bracket Stage",
        uncertain:
          "Riot promises the better region of the LCK and LPL advantageous seeding; the bye is Leaguepedia's wording",
      }),
    ],
    source: "https://lolesports.com/en-GB/news/fst-2026-primer",
  },
  {
    key: "msi",
    name: "MSI",
    international: true,
    start: "2026-06-28",
    end: "2026-07-12",
    format: "bracket",
    size: 11,
    names: [/mid.?season invitational|\bmsi\b(?!.*road)/i],
    leaguepedia: "2026 Mid-Season Invitational",
    leads: [
      lead(1, 1, "Worlds slot for its region", RIOT, {
        note: "kept if it reaches its home playoffs",
      }),
      lead(2, 2, "Worlds slot for its region", RIOT, {
        note: "for the region that came second",
      }),
    ],
    source: RIOT,
  },
  {
    // The online qualifiers of the World Cup, one per region: PandaScore's series by id.
    key: "ewc-qualifiers",
    name: "EWC qualifiers",
    hidden: true,
    start: "2026-03-27",
    end: "2026-06-14",
    format: "bracket",
    names: [/esports world cup.*qualif|ewc.*qualif/i],
    events: [
      "ps-serie-10432",
      "ps-serie-10526",
      "ps-serie-10552",
      "ps-serie-10565",
      "ps-serie-10589",
      "ps-serie-10666",
    ],
    leaguepedia: "Esports World Cup 2026",
    leads: [
      lead(1, 1, "EWC", LP("Esports World Cup 2026"), {
        step: EWC,
        uncertain: "Korea, China and EMEA send their two best; the others one",
      }),
    ],
    source: LP("Esports World Cup 2026"),
  },
  {
    key: "ewc",
    name: "Esports World Cup",
    international: true,
    start: "2026-07-15",
    end: "2026-07-19",
    format: "bracket",
    size: 16,
    names: [/esports world cup(?!.*qualif)/i],
    events: ["ps-serie-10765"],
    leaguepedia: "Esports World Cup 2026",
    leads: [lead(1, 1, "EWC 2027", LP("Esports World Cup 2026"))],
    source: LP("Esports World Cup 2026"),
  },
  {
    key: "worlds",
    name: "Worlds",
    international: true,
    start: "2026-10-15",
    end: "2026-11-14",
    format: "swiss",
    size: 19,
    names: [/world championship|\bworlds\b/i],
    leaguepedia: "2026 Season World Championship",
    leads: [],
    source: RIOT,
  },
];

const LCK: StepRule[] = [
  step(
    "cup",
    "Cup",
    "LCK/2026 Season/Cup",
    ["2026-01-14", "2026-03-01"],
    "groups",
    [/\bcup\b/i],
    [lead(1, 2, "First Stand", LP("LCK/2026 Season/Cup"), { step: FIRST_STAND })],
  ),
  abroad(FIRST_STAND),
  step(
    "rounds-1-2",
    "Rounds 1–2",
    "LCK/2026 Season/Rounds 1-2",
    ["2026-04-01", "2026-05-31"],
    "table",
    [/rounds? 1.?2/i],
    [
      lead(1, 5, "Road to MSI", LP("LCK/2026 Season/Rounds 1-2"), {
        step: "road-to-msi",
        note: "Legend group",
      }),
      lead(6, 6, "Road to MSI", LP("LCK/2026 Season/Rounds 1-2"), {
        step: "road-to-msi",
        note: "Rise group",
      }),
    ],
    { size: 10 },
  ),
  step(
    "road-to-msi",
    "Road to MSI",
    "LCK/2026 Season/Road to MSI",
    ["2026-06-06", "2026-06-14"],
    "bracket",
    [/road to msi/i],
    [
      lead(1, 1, "MSI", RIOT, { step: MSI, note: "Bracket Stage" }),
      lead(2, 2, "MSI", RIOT, { step: MSI, note: "Play-In" }),
    ],
    { size: 6 },
  ),
  abroad(MSI),
  abroad(EWC),
  step(
    "rounds-3-4",
    "Rounds 3–4",
    "LCK/2026 Season/Rounds 3-4",
    ["2026-07-29", "2026-08-23"],
    "groups",
    [/rounds? 3.?4/i],
    [
      lead(1, 4, "Playoffs", LP("LCK/2026 Season/Rounds 3-4"), {
        step: "playoffs",
        note: "Legend group 1st–4th",
      }),
      lead(5, 8, "Play-In", LP("LCK/2026 Season/Rounds 3-4"), {
        step: "play-in",
        note: "Legend 5th, Rise 1st–3rd",
      }),
    ],
    { size: 10 },
  ),
  step(
    "play-in",
    "Play-In",
    "LCK/2026 Season/Season Play-In",
    ["2026-08-26", "2026-08-28"],
    "bracket",
    [/play.?in/i],
    [lead(1, 2, "Playoffs", LP("LCK/2026 Season/Season Play-In"), { step: "playoffs" })],
    { size: 4 },
  ),
  step(
    "playoffs",
    "Playoffs",
    "LCK/2026 Season/Season Playoffs",
    ["2026-08-29", "2026-09-13"],
    "bracket",
    [playoffs("")],
    [
      lead(1, 3, "Worlds", RIOT, { step: WORLDS, note: "Swiss stage" }),
      lead(4, 4, "Worlds", LP("LCK/2026 Season/Season Playoffs"), {
        step: WORLDS,
        note: "the MSI champion's slot",
        uncertain:
          "Kept by the MSI champion's region; that the next team takes it is Leaguepedia's wording",
      }),
    ],
    { size: 6 },
  ),
  abroad(WORLDS),
];

const LPL: StepRule[] = [
  step(
    "split-1",
    "Split 1",
    "LPL/2026 Season/Split 1",
    ["2026-01-14", "2026-02-07"],
    "groups",
    [before("split 1")],
    [],
    { size: 14 },
  ),
  step(
    "split-1-playoffs",
    "Split 1 Playoffs",
    "LPL/2026 Season/Split 1 Playoffs",
    ["2026-02-09", "2026-03-08"],
    "bracket",
    [playoffs("split 1")],
    [lead(1, 2, "First Stand", LP("LPL/2026 Season/Split 1 Playoffs"), { step: FIRST_STAND })],
    { size: 12 },
  ),
  abroad(FIRST_STAND),
  step(
    "split-2",
    "Split 2",
    "LPL/2026 Season/Split 2",
    ["2026-04-04", "2026-05-17"],
    "groups",
    [before("split 2")],
    [],
    { size: 14 },
  ),
  step(
    "split-2-playoffs",
    "Split 2 Playoffs",
    "LPL/2026 Season/Split 2 Playoffs",
    ["2026-05-23", "2026-06-14"],
    "bracket",
    [playoffs("split 2")],
    [
      lead(1, 1, "MSI", RIOT, { step: MSI, note: "Bracket Stage" }),
      lead(2, 2, "MSI", LP("2026 First Stand"), {
        step: MSI,
        note: "Bracket Stage, won at First Stand",
      }),
    ],
    { size: 12 },
  ),
  abroad(MSI),
  abroad(EWC),
  step(
    "split-3",
    "Split 3",
    "LPL/2026 Season/Split 3",
    ["2026-07-22", "2026-08-23"],
    "groups",
    [before("split 3")],
    [],
    { size: 12 },
  ),
  step(
    "grand-finals",
    "Grand Finals",
    "LPL/2026 Season/Grand Finals",
    ["2026-08-28", "2026-09-13"],
    "bracket",
    [/grand finals?/i],
    [lead(1, 1, "Worlds", LP("LPL/2026 Season/Grand Finals"), { step: WORLDS, note: "seed 1" })],
    { size: 10 },
  ),
  step(
    "regional-finals",
    "Regional Finals",
    "LPL/2026 Season/Regional Finals",
    ["2026-09-17", "2026-09-19"],
    "bracket",
    [/regional finals?/i],
    [
      lead(1, 1, "Worlds", LP("LPL/2026 Season/Regional Finals"), { step: WORLDS, note: "seed 3" }),
      lead(2, 2, "Worlds", LP("LPL/2026 Season/Regional Finals"), {
        step: WORLDS,
        note: "seed 4, the slot for second at MSI",
      }),
    ],
    { size: 4 },
  ),
  abroad(WORLDS),
];

const LEC: StepRule[] = [
  step(
    "versus",
    "Versus",
    "LEC/2026 Season/Versus Season",
    ["2026-01-17", "2026-02-08"],
    "table",
    [before("versus")],
    [
      lead(1, 8, "Versus Playoffs", LP("LEC/2026 Season/Versus Season"), {
        step: "versus-playoffs",
      }),
    ],
    { size: 12 },
  ),
  step(
    "versus-playoffs",
    "Versus Playoffs",
    "LEC/2026 Season/Versus Playoffs",
    ["2026-02-16", "2026-03-01"],
    "bracket",
    [playoffs("versus")],
    [lead(1, 1, "First Stand", LP("LEC/2026 Season/Versus Playoffs"), { step: FIRST_STAND })],
    { size: 8 },
  ),
  abroad(FIRST_STAND),
  step(
    "spring",
    "Spring",
    "LEC/2026 Season/Spring Season",
    ["2026-03-28", "2026-05-10"],
    "table",
    [before("spring")],
    [
      lead(1, 6, "Spring Playoffs", LP("LEC/2026 Season/Spring Season"), {
        step: "spring-playoffs",
      }),
    ],
    { size: 10 },
  ),
  step(
    "spring-playoffs",
    "Spring Playoffs",
    "LEC/2026 Season/Spring Playoffs",
    ["2026-05-23", "2026-06-07"],
    "bracket",
    [playoffs("spring")],
    [
      lead(1, 1, "MSI", RIOT, { step: MSI, note: "Bracket Stage" }),
      lead(2, 2, "MSI", RIOT, { step: MSI, note: "Play-In" }),
    ],
    { size: 6 },
  ),
  abroad(MSI),
  abroad(EWC),
  step(
    "summer",
    "Summer",
    "LEC/2026 Season/Summer Season",
    ["2026-07-24", "2026-08-30"],
    "table",
    [before("summer")],
    [
      lead(1, 6, "Summer Playoffs", LP("LEC/2026 Season/Summer Season"), {
        step: "summer-playoffs",
      }),
    ],
    { size: 10 },
  ),
  step(
    "summer-playoffs",
    "Summer Playoffs",
    "LEC/2026 Season/Summer Playoffs",
    ["2026-09-05", "2026-09-20"],
    "bracket",
    [playoffs("summer")],
    [
      lead(1, 2, "Worlds", LP("LEC/2026 Season/Summer Playoffs"), {
        step: WORLDS,
        note: "Swiss stage",
      }),
      lead(3, 3, "Worlds", LP("LEC/2026 Season/Summer Playoffs"), {
        step: WORLDS,
        note: "Play-In",
      }),
    ],
    { size: 6 },
  ),
  abroad(WORLDS),
];

const LCS: StepRule[] = [
  step(
    "lock-in",
    "Lock-In",
    "LCS/2026 Season/Lock-In",
    ["2026-01-24", "2026-03-01"],
    "bracket",
    [/lock.?in/i],
    [
      lead(1, 1, "First Stand", LP("LCS/2026 Season/Lock-In"), { step: FIRST_STAND }),
      lead(2, 3, "Americas Cup", "https://lolesports.com/en-US/news/lcs-2026-updates"),
    ],
    { size: 8 },
  ),
  abroad(FIRST_STAND),
  step(
    "spring",
    "Spring",
    "LCS/2026 Season/Spring Season",
    ["2026-04-04", "2026-05-17"],
    "table",
    [before("spring")],
    [
      lead(1, 6, "Spring Playoffs", LP("LCS/2026 Season/Spring Season"), {
        step: "spring-playoffs",
      }),
    ],
    { size: 8 },
  ),
  step(
    "spring-playoffs",
    "Spring Playoffs",
    "LCS/2026 Season/Spring Playoffs",
    ["2026-05-23", "2026-06-14"],
    "bracket",
    [playoffs("spring")],
    [
      lead(1, 1, "MSI", RIOT, { step: MSI, note: "Bracket Stage" }),
      lead(2, 2, "MSI", RIOT, { step: MSI, note: "Play-In" }),
    ],
    { size: 6 },
  ),
  abroad(MSI),
  abroad(EWC),
  step(
    "summer",
    "Summer",
    "LCS/2026 Season/Summer Season",
    ["2026-07-25", "2026-09-06"],
    "table",
    [before("summer")],
    [
      lead(1, 6, "Summer Playoffs", LP("LCS/2026 Season/Summer Season"), {
        step: "summer-playoffs",
      }),
    ],
    { size: 8 },
  ),
  step(
    "summer-playoffs",
    "Summer Playoffs",
    "LCS/2026 Season/Summer Playoffs",
    ["2026-09-12", "2026-10-04"],
    "bracket",
    [playoffs("summer")],
    [
      lead(1, 2, "Worlds", LP("LCS/2026 Season/Summer Playoffs"), {
        step: WORLDS,
        note: "Swiss stage",
      }),
      lead(3, 3, "Worlds", LP("LCS/2026 Season/Summer Playoffs"), {
        step: WORLDS,
        note: "Play-In",
      }),
    ],
    { size: 6 },
  ),
  abroad(WORLDS),
];

const LCP: StepRule[] = [
  step(
    "split-1",
    "Split 1",
    "LCP/2026 Season/Split 1",
    ["2026-01-16", "2026-02-08"],
    "table",
    [before("split 1")],
    [lead(1, 6, "Split 1 Playoffs", LP("LCP/2026 Season/Split 1"), { step: "split-1-playoffs" })],
    { size: 8 },
  ),
  step(
    "split-1-playoffs",
    "Split 1 Playoffs",
    "LCP/2026 Season/Split 1 Playoffs",
    ["2026-02-12", "2026-03-01"],
    "bracket",
    [playoffs("split 1")],
    [lead(1, 1, "First Stand", LP("LCP/2026 Season/Split 1 Playoffs"), { step: FIRST_STAND })],
    { size: 6 },
  ),
  abroad(FIRST_STAND),
  step(
    "split-2",
    "Split 2",
    "LCP/2026 Season/Split 2",
    ["2026-04-04", "2026-05-17"],
    "table",
    [before("split 2")],
    [lead(1, 6, "Split 2 Playoffs", LP("LCP/2026 Season/Split 2"), { step: "split-2-playoffs" })],
    { size: 8 },
  ),
  step(
    "split-2-playoffs",
    "Split 2 Playoffs",
    "LCP/2026 Season/Split 2 Playoffs",
    ["2026-05-23", "2026-06-07"],
    "bracket",
    [playoffs("split 2")],
    [lead(1, 1, "MSI", RIOT, { step: MSI, note: "Bracket Stage" })],
    { size: 6 },
  ),
  abroad(MSI),
  abroad(EWC),
  step(
    "split-3",
    "Split 3",
    "LCP/2026 Season/Split 3",
    ["2026-07-25", "2026-08-30"],
    "bracket",
    [/split 3/i],
    [lead(1, 2, "Worlds", LP("LCP/2026 Season/Split 3"), { step: WORLDS, note: "Swiss stage" })],
    { size: 8 },
  ),
  abroad(WORLDS),
];

const CBLOL: StepRule[] = [
  step(
    "cup",
    "Cup",
    "CBLOL/2026 Season/Cup",
    ["2026-01-17", "2026-03-01"],
    "bracket",
    [/\bcup\b/i],
    [
      lead(1, 1, "First Stand", LP("CBLOL/2026 Season/Cup"), { step: FIRST_STAND }),
      lead(2, 3, "Americas Cup", LP("CBLOL/2026 Season/Cup")),
    ],
    { size: 8 },
  ),
  abroad(FIRST_STAND),
  step(
    "split-1",
    "Split 1",
    "CBLOL/2026 Season/Split 1",
    ["2026-03-28", "2026-05-03"],
    "table",
    [before("split 1")],
    [lead(1, 6, "Split 1 Playoffs", LP("CBLOL/2026 Season/Split 1"), { step: "split-1-playoffs" })],
    { size: 8 },
  ),
  step(
    "split-1-playoffs",
    "Split 1 Playoffs",
    "CBLOL/2026 Season/Split 1 Playoffs",
    ["2026-05-09", "2026-06-06"],
    "bracket",
    [playoffs("split 1")],
    [lead(1, 1, "MSI", RIOT, { step: MSI, note: "Bracket Stage" })],
    { size: 6 },
  ),
  abroad(MSI),
  abroad(EWC),
  step(
    "split-2",
    "Split 2",
    "CBLOL/2026 Season/Split 2",
    ["2026-07-25", "2026-08-30"],
    "table",
    [before("split 2")],
    [lead(1, 6, "Split 2 Playoffs", LP("CBLOL/2026 Season/Split 2"), { step: "split-2-playoffs" })],
    { size: 8 },
  ),
  step(
    "split-2-playoffs",
    "Split 2 Playoffs",
    "CBLOL/2026 Season/Split 2 Playoffs",
    ["2026-09-05", "2026-10-10"],
    "bracket",
    [playoffs("split 2")],
    [
      lead(1, 1, "Worlds", LP("CBLOL/2026 Season/Split 2 Playoffs"), {
        step: WORLDS,
        note: "Swiss stage",
      }),
      lead(2, 2, "Worlds", RIOT, { step: WORLDS, note: "Play-In, a slot added on 22 March" }),
    ],
    { size: 6 },
  ),
  abroad(WORLDS),
];

/** The six leagues, as the boards name their regions. */
export const LOL_REGIONS = [
  { key: "LCK", name: "LCK" },
  { key: "LPL", name: "LPL" },
  { key: "LEC", name: "LEC" },
  { key: "LCS", name: "LCS" },
  { key: "LCP", name: "LCP" },
  { key: "CBLOL", name: "CBLOL" },
];

/** Leaguepedia's regions for teams at an international event, as the boards name them. */
export function lolRegionOf(region: string): string | undefined {
  const r = region.trim().toLowerCase();
  if (["kr", "korea", "lck"].includes(r)) return "LCK";
  if (["cn", "china", "lpl"].includes(r)) return "LPL";
  if (["emea", "eu", "europe", "lec"].includes(r)) return "LEC";
  if (["na", "north america", "lcs", "lta north"].includes(r)) return "LCS";
  if (["apac", "asia pacific", "pcs", "vcs", "lcp", "vn", "vietnam", "jp", "japan"].includes(r))
    return "LCP";
  if (["br", "brazil", "cblol", "lta south"].includes(r)) return "CBLOL";
  return undefined;
}

/** One slot that a place in a league's step fills. */
function slot(
  region: string,
  league: string,
  key: string,
  place: number,
  source: string,
  more: Partial<Slot> = {},
): Slot {
  return { region, fill: { step: `lol-${league}-2026/${key}`, place }, source, ...more };
}

/** One slot filled some other way than by a place: the league's championship points. */
const points = (region: string, source: string, stage?: string): Slot => ({
  region,
  fill: { text: "Championship points" },
  label: "Points",
  source,
  stage,
});

const BOARDS: Board[] = [
  {
    key: "first-stand",
    title: "Road to First Stand",
    step: FIRST_STAND,
    regions: LOL_REGIONS,
    slots: [
      slot("LCK", "lck", "cup", 1, LP("LCK/2026 Season/Cup")),
      slot("LCK", "lck", "cup", 2, LP("LCK/2026 Season/Cup")),
      slot("LPL", "lpl", "split-1-playoffs", 1, LP("LPL/2026 Season/Split 1 Playoffs")),
      slot("LPL", "lpl", "split-1-playoffs", 2, LP("LPL/2026 Season/Split 1 Playoffs")),
      slot("LEC", "lec", "versus-playoffs", 1, LP("LEC/2026 Season/Versus Playoffs")),
      slot("LCS", "lcs", "lock-in", 1, LP("LCS/2026 Season/Lock-In")),
      slot("LCP", "lcp", "split-1-playoffs", 1, LP("LCP/2026 Season/Split 1 Playoffs")),
      slot("CBLOL", "cblol", "cup", 1, LP("CBLOL/2026 Season/Cup")),
    ],
  },
  {
    key: "msi",
    title: "Road to MSI",
    step: MSI,
    regions: LOL_REGIONS,
    slots: [
      slot("LCK", "lck", "road-to-msi", 1, RIOT, { stage: "Bracket" }),
      slot("LCK", "lck", "road-to-msi", 2, RIOT, { stage: "Play-In" }),
      slot("LPL", "lpl", "split-2-playoffs", 1, RIOT, { stage: "Bracket" }),
      slot("LPL", "lpl", "split-2-playoffs", 2, LP("2026 First Stand"), { stage: "Bracket" }),
      slot("LEC", "lec", "spring-playoffs", 1, RIOT, { stage: "Bracket" }),
      slot("LEC", "lec", "spring-playoffs", 2, RIOT, { stage: "Play-In" }),
      slot("LCS", "lcs", "spring-playoffs", 1, RIOT, { stage: "Bracket" }),
      slot("LCS", "lcs", "spring-playoffs", 2, RIOT, { stage: "Play-In" }),
      slot("LCP", "lcp", "split-2-playoffs", 1, RIOT, { stage: "Bracket" }),
      points("LCP", LP("LCP/2026 Season/Split 2 Playoffs"), "Play-In"),
      slot("CBLOL", "cblol", "split-1-playoffs", 1, RIOT, { stage: "Bracket" }),
    ],
  },
  {
    key: "worlds",
    title: "Road to Worlds",
    step: WORLDS,
    regions: LOL_REGIONS,
    slots: [
      ...[1, 2, 3].map((n) => slot("LCK", "lck", "playoffs", n, RIOT, { stage: "Swiss" })),
      slot("LCK", "lck", "playoffs", 4, LP("LCK/2026 Season/Season Playoffs"), {
        stage: "Swiss",
        uncertain: "The MSI champion's slot; Leaguepedia's wording",
      }),
      slot("LPL", "lpl", "grand-finals", 1, LP("LPL/2026 Season/Grand Finals"), { stage: "Swiss" }),
      points("LPL", LP("LPL/2026 Season/Championship Points"), "Swiss"),
      slot("LPL", "lpl", "regional-finals", 1, LP("LPL/2026 Season/Regional Finals"), {
        stage: "Swiss",
      }),
      slot("LPL", "lpl", "regional-finals", 2, LP("LPL/2026 Season/Regional Finals"), {
        stage: "Swiss",
      }),
      slot("LEC", "lec", "summer-playoffs", 1, LP("LEC/2026 Season/Summer Playoffs"), {
        stage: "Swiss",
      }),
      slot("LEC", "lec", "summer-playoffs", 2, LP("LEC/2026 Season/Summer Playoffs"), {
        stage: "Swiss",
      }),
      slot("LEC", "lec", "summer-playoffs", 3, LP("LEC/2026 Season/Summer Playoffs"), {
        stage: "Play-In",
      }),
      slot("LCS", "lcs", "summer-playoffs", 1, LP("LCS/2026 Season/Summer Playoffs"), {
        stage: "Swiss",
      }),
      slot("LCS", "lcs", "summer-playoffs", 2, LP("LCS/2026 Season/Summer Playoffs"), {
        stage: "Swiss",
      }),
      slot("LCS", "lcs", "summer-playoffs", 3, LP("LCS/2026 Season/Summer Playoffs"), {
        stage: "Play-In",
      }),
      slot("LCP", "lcp", "split-3", 1, LP("LCP/2026 Season/Split 3"), { stage: "Swiss" }),
      slot("LCP", "lcp", "split-3", 2, LP("LCP/2026 Season/Split 3"), { stage: "Swiss" }),
      points("LCP", LP("LCP/2026 Season/Split 3"), "Play-In"),
      slot("CBLOL", "cblol", "split-2-playoffs", 1, RIOT, { stage: "Swiss" }),
      slot("CBLOL", "cblol", "split-2-playoffs", 2, RIOT, { stage: "Play-In" }),
    ],
  },
];

const ROADS = [`${INTL}/first-stand`, `${INTL}/msi`, `${INTL}/worlds`];

/** One league's season. */
function league(key: string, name: string, pattern: RegExp, steps: StepRule[]): Season {
  return {
    id: `lol-${key}-2026`,
    game: "lol",
    name: `${name} 2026`,
    short: name,
    year: 2026,
    region: name,
    league: pattern,
    steps,
    boards: ROADS,
    rules: RIOT,
  };
}

export const LOL_SEASONS: Season[] = [
  league("lck", "LCK", /^lck\b/i, LCK),
  league("lpl", "LPL", /^lpl\b/i, LPL),
  league("lec", "LEC", /^lec\b/i, LEC),
  league("lcs", "LCS", /^(lcs|lta north)\b/i, LCS),
  league("lcp", "LCP", /^lcp\b/i, LCP),
  league("cblol", "CBLOL", /^(cblol|lta south)\b/i, CBLOL),
  {
    id: INTL,
    game: "lol",
    name: "International 2026",
    short: "International",
    year: 2026,
    steps: INTERNATIONAL,
    own: BOARDS,
    boards: ROADS,
    rules: RIOT,
    unknown: [
      "The LPL's and LCP's championship points: Kiming has the places they are counted from, not the table.",
    ],
  },
];

/**
 * The wiki's pages for the international events, by step: whose `TournamentRosters` say which
 * teams are there, which confirms a slot once the team is listed. Worlds keeps its Play-In and
 * its main event on two pages.
 */
export const LEAGUEPEDIA_EVENTS: { step: string; page: string }[] = [
  { step: FIRST_STAND, page: "2026 First Stand" },
  { step: MSI, page: "2026 Mid-Season Invitational" },
  { step: EWC, page: "Esports World Cup 2026" },
  { step: WORLDS, page: "2026 Season World Championship/Play-In" },
  { step: WORLDS, page: "2026 Season World Championship/Main Event" },
];
