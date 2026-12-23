import type { ClubRules, Season, StepRule } from "./types.ts";

/**
 * The Esports World Cup: one event of many games, each with its own tournament, and a Club
 * Championship across them in which a club earns points for its places in every game.
 *
 * Read 2026-11-28:
 * - Wikipedia, "2026 Esports World Cup" (CC BY-SA): the events, the winners, the points by place
 *   ("Point distribution per event") and the Club Championship's final prize order.
 *   https://en.wikipedia.org/wiki/2026_Esports_World_Cup
 * - The organiser's pages for each game's dates:
 *   https://esportsworldcup.com/en/competitions/2026/rocket-league (and /cs2, /chess, /trackmania)
 *
 * EWC 2026 was held in Paris, not Riyadh as first planned: the Esports Foundation moved it on
 * 20 May 2026. The organiser's standings of the Club Championship, with every club's points, are
 * on its own site, whose terms Kiming has not been given leave under; Kiming links to them, and
 * takes only the final order and prize money from Wikipedia.
 *
 * The Esports Nations Cup, planned for November 2026 in Riyadh, did not take place: it was
 * postponed to November 2027 on 18 August 2026.
 * https://esportsnationscup.com/en/news/esports-foundation-postpones-enc-to-november-2027
 */

const WIKI = "https://en.wikipedia.org/wiki/2026_Esports_World_Cup";
const OFFICIAL = "https://esportsworldcup.com/en/club-championship-ranking/2026";
const COMPETITIONS = "https://esportsworldcup.com/en/competitions/2026";

/** Points for 1st to 8th of every event; the same table for every game. */
const POINTS = [1000, 750, 500, 300, 200, 150, 100, 50];

/** What a game's top eight earn towards the Club Championship. */
const clubLeads = () => [{ from: 1, to: 8, label: "Club points", source: WIKI }];

/** One game's tournament at the World Cup. */
function game(
  key: string,
  name: string,
  discipline: StepRule["game"],
  days: [string, string],
  more: Partial<StepRule> = {},
): StepRule {
  const source = `${COMPETITIONS}/${key}`;
  return {
    key,
    name,
    game: discipline,
    international: true,
    start: days[0],
    end: days[1],
    format: "bracket",
    names: [/esports world cup(?!.*qualif)|\bewc\b(?!.*qualif)/i],
    leads: clubLeads(),
    source,
    ...more,
  };
}

const CLUBS_2026: ClubRules = {
  points: POINTS,
  needs: "Two top-eight finishes; one win to take the title",
  standings: OFFICIAL,
  source: WIKI,
  // The twenty-five events, in the order they finished (Wikipedia's calendar).
  events: [
    { name: "Valorant", game: "valorant" },
    { name: "Apex Legends" },
    { name: "Fatal Fury" },
    { name: "Dota 2", game: "dota2" },
    { name: "League of Legends", game: "lol" },
    { name: "MLBB Women" },
    { name: "Free Fire" },
    { name: "TFT" },
    { name: "PUBG: Battlegrounds" },
    { name: "EA FC 26" },
    { name: "MLBB" },
    { name: "Street Fighter 6" },
    { name: "Overwatch" },
    { name: "Warzone" },
    { name: "Honor of Kings" },
    { name: "Tekken 8" },
    { name: "Black Ops 7" },
    { name: "Chess", game: "chess" },
    { name: "Rainbow Six Siege", game: "r6siege" },
    { name: "PUBG Mobile" },
    { name: "Rocket League", game: "rocket-league" },
    { name: "CrossFire" },
    { name: "Fortnite" },
    { name: "Trackmania", game: "trackmania" },
    { name: "Counter-Strike 2", game: "cs2" },
  ],
  // Wikipedia's "Club Championship prize money distribution": ties share a place and the money.
  final: (
    [
      [1, "AG.AL", 7_000_000],
      [2, "Team Falcons", 5_000_000],
      [3, "Team Vitality", 4_000_000],
      [4, "Natus Vincere", 3_000_000],
      [5, "Team Liquid", 2_000_000],
      [6, "Team Spirit", 1_275_000],
      [6, "Virtus.pro", 1_275_000],
      [8, "Aurora Gaming", 950_000],
      [9, "Twisted Minds", 800_000],
      [10, "T1", 650_000],
      [11, "Team Vision", 550_000],
      [12, "100 Thieves", 475_000],
      [12, "ZETA DIVISION", 475_000],
      [14, "Nongshim RedForce", 400_000],
      [15, "BIG", 308_333],
      [15, "FaZe Clan", 308_333],
      [15, "G2 Esports", 308_333],
      [18, "Weibo Gaming", 250_000],
      [19, "FURIA", 212_500],
      [19, "Karmine Corp", 212_500],
      [21, "REJECT", 175_000],
      [22, "Kiwoom DRX", 125_000],
      [22, "Spacestation Gaming", 125_000],
      [22, "Team Heretics", 125_000],
    ] as const
  ).map(([rank, club, prize]) => ({ rank, club, prize })),
  finalSource: WIKI,
};

export const EWC_SEASONS: Season[] = [
  {
    id: "ewc-2026",
    game: "multi",
    name: "Esports World Cup 2026",
    short: "EWC 2026",
    year: 2026,
    steps: [
      {
        key: "lol-qualifiers",
        name: "League qualifiers",
        game: "lol",
        ref: "lol-intl-2026/ewc-qualifiers",
        start: "2026-03-27",
        end: "2026-06-14",
        format: "bracket",
        leads: [],
        source: "https://lol.fandom.com/wiki/Esports_World_Cup_2026",
      },
      game("valorant", "Valorant", "valorant", ["2026-07-02", "2026-07-12"], {
        events: ["ps-serie-10741"],
        source: WIKI,
      }),
      game("dota2", "Dota 2", "dota2", ["2026-07-07", "2026-07-19"], {
        events: ["ps-serie-10728"],
        source: WIKI,
      }),
      {
        key: "lol",
        name: "League of Legends",
        game: "lol",
        ref: "lol-intl-2026/ewc",
        international: true,
        start: "2026-07-15",
        end: "2026-07-19",
        format: "bracket",
        leads: clubLeads(),
        source: "https://en.wikipedia.org/wiki/2026_Esports_World_Cup_–_League_of_Legends",
      },
      game("r6siege", "Rainbow Six Siege", "r6siege", ["2026-08-04", "2026-08-15"], {
        events: ["ps-serie-10826"],
        source: WIKI,
      }),
      game("chess", "Chess", "chess", ["2026-08-11", "2026-08-15"]),
      game("rocket-league", "Rocket League", "rocket-league", ["2026-08-12", "2026-08-16"], {
        events: ["ps-serie-10850"],
      }),
      game("cs2", "Counter-Strike 2", "cs2", ["2026-08-12", "2026-08-23"]),
      game("trackmania", "Trackmania", "trackmania", ["2026-08-19", "2026-08-22"], {
        names: undefined,
      }),
    ],
    clubs: CLUBS_2026,
    rules: WIKI,
  },
  {
    id: "ewc-2027",
    game: "multi",
    name: "Esports World Cup 2027",
    short: "EWC 2027",
    year: 2027,
    steps: [
      game("lol", "League of Legends", "lol", ["2027-07-01", "2027-08-31"], {
        roughly: true,
        names: undefined,
        source: "https://esportsworldcup.com/en/news/league-of-legends-returns-to-ewc27",
        uncertain: "Days not announced; the World Cup runs in July and August 2027",
      }),
      game("chess", "Chess", "chess", ["2027-07-01", "2027-08-31"], {
        roughly: true,
        names: undefined,
        source: "https://esportsworldcup.com/en/competitions/2027/chess",
        uncertain: "Days not announced",
      }),
      game("cs2", "Counter-Strike 2", "cs2", ["2027-07-01", "2027-08-31"], {
        roughly: true,
        names: undefined,
        source: "https://esportsworldcup.com/en/news/counter-strike-2-returns-to-ewc27-and-2028",
        uncertain: "Days not announced",
      }),
    ],
    unknown: [
      "The host city and the days within July and August 2027.",
      "Whether Rocket League and Trackmania return: not announced.",
      "The prize pool and any change to the Club Championship.",
    ],
    rules: "https://esportsworldcup.com/en/news/ewc-2027-qualifier-program",
  },
  {
    id: "enc-2027",
    game: "multi",
    name: "Esports Nations Cup 2027",
    short: "Nations Cup",
    year: 2027,
    steps: (
      [
        ["lol", "League of Legends", "lol"],
        ["cs2", "Counter-Strike 2", "cs2"],
        ["rocket-league", "Rocket League", "rocket-league"],
        ["chess", "Chess", "chess"],
        ["trackmania", "Trackmania", "trackmania"],
      ] as const
    ).map(([key, name, discipline]) => ({
      key,
      name,
      game: discipline,
      international: true,
      roughly: true,
      start: "2027-11-01",
      end: "2027-12-15",
      format: "bracket" as const,
      leads: [],
      source: "https://en.wikipedia.org/wiki/Esports_Nations_Cup",
      uncertain: "Planned for 2026; which games are played in 2027 is not announced",
    })),
    unknown: [
      "Postponed from November 2026 to November 2027, in Riyadh: there are no 2026 results.",
      "The players who qualified in 2026 keep their places; the nations' ranking is not yet published.",
    ],
    rules: "https://esportsnationscup.com/en/news/road-to-enc-2027",
  },
];
