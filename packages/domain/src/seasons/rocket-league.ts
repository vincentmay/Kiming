import type { Season } from "./types.ts";

/**
 * Rocket League: the RLCS 2027 season, the "RLCS Club Championship", announced on 20 September
 * 2026 as a competition of its own beside the Majors and the World Championship.
 *
 * Read 2026-11-28 from BLAST's announcement and event page and from Wikipedia. rocketleague.com
 * refuses automated readers, so Psyonix's own post could not be read.
 * https://blast.tv/rl/news/rlcs-returns-to-london-club-championship-2026
 * https://blast.tv/rl/tournaments/rlcs-club-championship-kick-off-2027
 * https://en.wikipedia.org/wiki/Rocket_League_Championship_Series
 *
 * The Club Points every team earns at the Kick-Off, and the table they add up to, are published
 * only by BLAST, whose terms forbid copying them; Kiming does not show them, and so cannot say
 * where a team stands in the race for the Finale.
 */

const NEWS = "https://blast.tv/rl/news/rlcs-returns-to-london-club-championship-2026";
const KICKOFF = "https://blast.tv/rl/tournaments/rlcs-club-championship-kick-off-2027";
const SEASON = "rl-rlcs-2027";

/** One region's open qualifier: its winner plays the Kick-Off. */
function open(region: string, key: string, start: string, end: string, source: string) {
  return {
    key: `open-${key}`,
    name: `${region} Open`,
    hidden: true,
    start,
    end,
    format: "bracket" as const,
    names: [new RegExp(`kick.?off open.*\\b${key}\\b|\\b${key}\\b.*kick.?off open`, "i")],
    leads: [{ from: 1, to: 1, label: "Kick-Off", step: "kickoff", source }],
    source,
  };
}

export const RL_SEASONS: Season[] = [
  {
    id: SEASON,
    game: "rocket-league",
    name: "RLCS 2027",
    short: "RLCS",
    year: 2027,
    steps: [
      open(
        "EU",
        "eu",
        "2026-11-20",
        "2026-11-22",
        "https://blast.tv/rl/tournaments/rlcs-club-kick-off-open-eu-2027",
      ),
      {
        ...open("MENA", "mena", "2026-11-12", "2026-11-14", NEWS),
        uncertain: "The days come from press reports only",
      },
      {
        ...open("SAM", "sam", "2026-11-13", "2026-11-15", NEWS),
        uncertain: "The days come from press reports only",
      },
      {
        ...open("NA", "na", "2026-11-13", "2026-11-22", NEWS),
        roughly: true,
        uncertain: "The days of the North American open were not found",
      },
      {
        key: "opens",
        name: "Opens",
        start: "2026-11-12",
        end: "2026-11-22",
        format: "bracket",
        leads: [{ from: 1, to: 1, label: "Kick-Off", step: "kickoff", source: NEWS }],
        source: NEWS,
      },
      {
        key: "kickoff",
        name: "Kick-Off",
        start: "2026-12-09",
        end: "2026-12-13",
        format: "bracket",
        size: 24,
        names: [/club championship kick.?off(?!.*open)/i, /^rlcs.*kick.?off(?!.*open)/i],
        leads: [
          {
            from: 1,
            to: 1,
            label: "Finale slot for its region",
            note: "an extra one",
            step: "finale",
            source: NEWS,
          },
          {
            from: 1,
            to: 24,
            label: "Club Points",
            source: NEWS,
            uncertain: "Every place earns points on a sliding scale; BLAST keeps the table",
          },
        ],
        source: KICKOFF,
      },
      {
        key: "league",
        name: "Club League",
        roughly: true,
        start: "2027-01-11",
        end: "2027-02-28",
        format: "points",
        leads: [
          {
            from: 1,
            to: 16,
            label: "Finale",
            step: "finale",
            source: NEWS,
            uncertain: "The regions, their slots and how points carry over are not public",
          },
        ],
        source:
          "https://insider-gaming.com/rlcs-2027-to-expand-partnered-teams-and-pause-for-ue6-its-claimed/",
        uncertain: "Online league play in January and February, by press reports only",
      },
      {
        key: "finale",
        name: "Club Finale",
        roughly: true,
        start: "2027-03-15",
        end: "2027-03-21",
        format: "bracket",
        size: 16,
        names: [/club (championship )?finale/i],
        leads: [],
        source: NEWS,
        uncertain: "A sixteen-team LAN in 2027; date and venue not announced",
      },
    ],
    own: [
      {
        key: "kickoff",
        title: "Road to London",
        step: `${SEASON}/kickoff`,
        regions: [
          { key: "invited", name: "Invited" },
          { key: "eu", name: "EU" },
          { key: "na", name: "NA" },
          { key: "mena", name: "MENA" },
          { key: "sam", name: "SAM" },
        ],
        slots: [
          ...Array.from({ length: 20 }, () => ({
            region: "invited",
            fill: { text: "Invited by Psyonix" },
            label: "Invited",
            source: NEWS,
          })),
          ...(["eu", "na", "mena", "sam"] as const).map((key) => ({
            region: key,
            fill: { step: `${SEASON}/open-${key}`, place: 1 },
            label: "Open winner",
            source: NEWS,
          })),
        ],
        // The field as BLAST lists it on the event's page, read 2026-11-28.
        entrants: [
          ...[
            "Gentle Mates",
            "Shopify Rebellion",
            "Pioneers",
            "Team Falcons",
            "Twisted Minds",
            "Spacestation",
            "FUT Esports",
            "FaZe Clan",
            "All Gamers Global",
            "PWR",
            "Gen.G Mobil1 Racing",
            "Team Vitality",
            "Ninjas in Pyjamas",
            "Wolves Esports",
            "Karmine Corp",
            "Manchester City",
            "FURIA",
            "NRG",
            "Wildcard",
            "Team Heretics",
          ].map((name) => ({ region: "invited", name, source: KICKOFF })),
          { region: "eu", name: "Geekay Esports", source: KICKOFF },
          { region: "na", name: "M80", source: KICKOFF },
          { region: "mena", name: "NOT", source: KICKOFF },
          { region: "sam", name: "PCS Stride", source: KICKOFF },
        ],
      },
    ],
    boards: [`${SEASON}/kickoff`],
    unknown: [
      "Club Points by place, and the table they add up to: published by BLAST only, whose terms forbid copying.",
      "The Club League's regions, slots and dates.",
      "The Finale's date and venue, and the 2027 Majors and World Championship.",
    ],
    rules: NEWS,
  },
];
