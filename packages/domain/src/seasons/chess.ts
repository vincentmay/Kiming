import type { Season, Slot } from "./types.ts";

/**
 * Chess: the ways into the next Candidates tournaments (2028) and into the World Cup 2027, as
 * FIDE set them out. A "season" here is the cycle: the events whose places lead to the
 * Candidates, in the order they are played.
 *
 * Read 2026-11-28:
 * - The FIDE Council's decision on the 2028 Candidates, 14 July 2026:
 *   https://www.fide.com/fide-council-approves-qualification-paths-for-2028-candidates-tournaments/
 *   Open: Grand Swiss 2027 two, Total Chess World Championship Tour 2026–27 the top two of its
 *   final standings, World Cup 2027 the two finalists, FIDE Circuit 2026–27 the two best not
 *   already qualified. Women's: Grand Swiss, Grand Prix 2026–27, World Cup and Circuit, two each.
 *   The rating place of 2026 is gone, and the World Cup gives two places instead of three.
 * - The World Cup 2027 regulations (FIDE Council, 2026):
 *   https://doc.fide.com/docs/DOC/2026_2FC_decisions/CM2-2026_07.pdf
 * - The FIDE Circuit 2026 regulations:
 *   https://handbook.fide.com/files/handbook/Regulations_for_FIDE_Circuit_2026.pdf
 *
 * The Circuit's standings are published by FIDE as a web page with no data feed. fide.com says
 * "No part of this site may be reproduced [...] without the written permission of FIDE", so
 * Kiming links to the page and does not read it.
 */

const COUNCIL =
  "https://www.fide.com/fide-council-approves-qualification-paths-for-2028-candidates-tournaments/";
const WORLD_CUP_RULES = "https://doc.fide.com/docs/DOC/2026_2FC_decisions/CM2-2026_07.pdf";
const CIRCUIT_RULES =
  "https://handbook.fide.com/files/handbook/Regulations_for_FIDE_Circuit_2026.pdf";

/** The FIDE Circuit's standings, as FIDE publishes them: linked to, never read. */
export const CIRCUIT_STANDINGS = "https://www.fide.com/fide-circuit-2026-2027/";
export const WOMENS_CIRCUIT_STANDINGS = "https://www.fide.com/women-fide-circuit-2026-2027/";

const OPEN = "chess-candidates-2028";
const WOMEN = "chess-womens-candidates-2028";

/** Two places from each path, as the board draws them. */
function pairs(
  season: string,
  paths: { key: string; name: string; step?: string; text?: string }[],
): Slot[] {
  return paths.flatMap((path) =>
    [1, 2].map((place) => ({
      region: path.key,
      fill: path.step
        ? { step: `${season}/${path.step}`, place }
        : { text: path.text ?? path.name },
      label: path.text,
      source: COUNCIL,
    })),
  );
}

/** Not the women's event of the same name. */
const open = (words: string) => new RegExp(`^(?!.*wom[ae]n).*${words}`, "i");
const women = (words: string) => new RegExp(`wom[ae]n.*${words}|${words}.*wom[ae]n`, "i");

export const CHESS_SEASONS: Season[] = [
  {
    id: OPEN,
    game: "chess",
    name: "Road to the Candidates 2028",
    short: "Candidates 2028",
    year: 2028,
    steps: [
      {
        key: "tour",
        name: "Total Chess Tour",
        start: "2026-06-01",
        end: "2027-12-31",
        roughly: true,
        format: "points",
        names: [/total chess/i],
        leads: [
          {
            from: 1,
            to: 2,
            label: "Candidates",
            note: "top two of the tour's final standings",
            step: "candidates",
            source: COUNCIL,
          },
        ],
        source: COUNCIL,
        uncertain: "The tour's dates are not announced as a whole",
      },
      {
        key: "grand-swiss",
        name: "Grand Swiss",
        start: "2027-09-01",
        end: "2027-09-30",
        roughly: true,
        format: "table",
        size: 116,
        names: [open("grand swiss")],
        leads: [
          { from: 1, to: 2, label: "Candidates", step: "candidates", source: COUNCIL },
          {
            from: 3,
            to: 6,
            label: "World Cup",
            note: "four places",
            step: "chess-world-cup-2027/cup",
            source: WORLD_CUP_RULES,
            uncertain: "Four places go to the Grand Swiss; which ranks take them is not set out",
          },
        ],
        source: COUNCIL,
        uncertain: "Dates and venue of the 2027 Grand Swiss are not announced",
      },
      {
        key: "world-cup",
        name: "World Cup",
        ref: "chess-world-cup-2027/cup",
        start: "2027-10-01",
        end: "2027-12-15",
        roughly: true,
        format: "bracket",
        size: 224,
        leads: [
          {
            from: 1,
            to: 2,
            label: "Candidates",
            note: "the two finalists",
            step: "candidates",
            source: COUNCIL,
          },
        ],
        source: WORLD_CUP_RULES,
      },
      {
        key: "circuit",
        name: "FIDE Circuit",
        start: "2026-01-01",
        end: "2027-12-31",
        format: "points",
        leads: [
          {
            from: 1,
            to: 2,
            label: "Candidates",
            note: "the two best not already in",
            step: "candidates",
            source: COUNCIL,
          },
        ],
        source: CIRCUIT_RULES,
      },
      {
        key: "candidates",
        name: "Candidates",
        start: "2028-03-01",
        end: "2028-04-30",
        roughly: true,
        format: "table",
        size: 8,
        names: [open("candidates.*2028")],
        leads: [{ from: 1, to: 1, label: "World Championship match", source: COUNCIL }],
        source: COUNCIL,
        uncertain: "Dates and venue are not announced",
      },
    ],
    own: [
      {
        key: "candidates",
        title: "Road to the Candidates",
        step: `${OPEN}/candidates`,
        regions: [
          { key: "tour", name: "Total Chess Tour" },
          { key: "swiss", name: "Grand Swiss" },
          { key: "cup", name: "World Cup" },
          { key: "circuit", name: "FIDE Circuit" },
        ],
        slots: pairs(OPEN, [
          { key: "tour", name: "Total Chess Tour", text: "Tour standings" },
          { key: "swiss", name: "Grand Swiss", step: "grand-swiss" },
          { key: "cup", name: "World Cup", step: "world-cup" },
          { key: "circuit", name: "FIDE Circuit", text: "Circuit standings" },
        ]),
      },
    ],
    boards: [`${OPEN}/candidates`],
    unknown: [
      "Where players stand in the FIDE Circuit: FIDE publishes it on its site only, with no feed.",
      "Where players stand in the Total Chess Tour.",
      "What happens to a place whose player has already qualified another way, beyond the Circuit's.",
    ],
    rules: COUNCIL,
  },
  {
    id: WOMEN,
    game: "chess",
    name: "Road to the Women's Candidates 2028",
    short: "Women's Candidates 2028",
    year: 2028,
    steps: [
      {
        key: "grand-prix",
        name: "Women's Grand Prix",
        start: "2026-01-01",
        end: "2027-12-31",
        roughly: true,
        format: "points",
        names: [women("grand prix")],
        leads: [
          {
            from: 1,
            to: 2,
            label: "Candidates",
            note: "series standings",
            step: "candidates",
            source: COUNCIL,
          },
        ],
        source: COUNCIL,
      },
      {
        key: "grand-swiss",
        name: "Women's Grand Swiss",
        start: "2027-09-01",
        end: "2027-09-30",
        roughly: true,
        format: "table",
        names: [women("grand swiss")],
        leads: [{ from: 1, to: 2, label: "Candidates", step: "candidates", source: COUNCIL }],
        source: COUNCIL,
      },
      {
        key: "world-cup",
        name: "Women's World Cup",
        start: "2027-10-01",
        end: "2027-12-15",
        roughly: true,
        format: "bracket",
        size: 128,
        names: [women("world cup")],
        leads: [{ from: 1, to: 2, label: "Candidates", step: "candidates", source: COUNCIL }],
        source: COUNCIL,
      },
      {
        key: "circuit",
        name: "Women's Circuit",
        start: "2026-01-01",
        end: "2027-12-31",
        format: "points",
        leads: [
          {
            from: 1,
            to: 2,
            label: "Candidates",
            note: "the two best not already in",
            step: "candidates",
            source: COUNCIL,
          },
        ],
        source: COUNCIL,
      },
      {
        key: "candidates",
        name: "Women's Candidates",
        start: "2028-03-01",
        end: "2028-04-30",
        roughly: true,
        format: "table",
        size: 8,
        names: [women("candidates.*2028")],
        leads: [{ from: 1, to: 1, label: "World Championship match", source: COUNCIL }],
        source: COUNCIL,
        uncertain: "Dates and venue are not announced",
      },
    ],
    own: [
      {
        key: "candidates",
        title: "Road to the Candidates",
        step: `${WOMEN}/candidates`,
        regions: [
          { key: "gp", name: "Grand Prix" },
          { key: "swiss", name: "Grand Swiss" },
          { key: "cup", name: "World Cup" },
          { key: "circuit", name: "Circuit" },
        ],
        slots: pairs(WOMEN, [
          { key: "gp", name: "Grand Prix", text: "Grand Prix standings" },
          { key: "swiss", name: "Grand Swiss", step: "grand-swiss" },
          { key: "cup", name: "World Cup", step: "world-cup" },
          { key: "circuit", name: "Circuit", text: "Circuit standings" },
        ]),
      },
    ],
    boards: [`${WOMEN}/candidates`],
    unknown: ["Where players stand in the Women's Circuit and the Grand Prix series."],
    rules: COUNCIL,
  },
  {
    id: "chess-world-cup-2027",
    game: "chess",
    name: "Road to the World Cup 2027",
    short: "World Cup 2027",
    year: 2027,
    steps: [
      {
        key: "continental",
        name: "Continental and zonal",
        start: "2026-01-01",
        end: "2027-06-01",
        format: "points",
        leads: [
          {
            from: 1,
            to: 91,
            label: "World Cup",
            note: "91 places in all",
            step: "cup",
            source: WORLD_CUP_RULES,
          },
        ],
        source: WORLD_CUP_RULES,
      },
      {
        key: "circuit",
        name: "FIDE Circuit",
        start: "2026-01-01",
        end: "2027-06-01",
        format: "points",
        leads: [
          {
            from: 1,
            to: 6,
            label: "World Cup",
            note: "leaders on 1 June 2027",
            step: "cup",
            source: WORLD_CUP_RULES,
          },
        ],
        source: WORLD_CUP_RULES,
      },
      {
        key: "rating",
        name: "Rating list",
        start: "2027-07-01",
        end: "2027-07-01",
        format: "cut",
        leads: [
          {
            from: 1,
            to: 8,
            label: "World Cup",
            note: "July 2027 list",
            step: "cup",
            source: WORLD_CUP_RULES,
          },
        ],
        source: WORLD_CUP_RULES,
      },
      {
        key: "cup",
        name: "World Cup",
        start: "2027-10-01",
        end: "2027-12-15",
        roughly: true,
        format: "bracket",
        size: 224,
        names: [open("world cup")],
        leads: [
          { from: 1, to: 2, label: "Candidates", step: `${OPEN}/candidates`, source: COUNCIL },
        ],
        source: WORLD_CUP_RULES,
        uncertain: "The fourth quarter of 2027; venue not announced",
      },
    ],
    own: [
      {
        key: "cup",
        title: "Road to the World Cup",
        step: "chess-world-cup-2027/cup",
        regions: [
          { key: "continental", name: "Continental and zonal" },
          { key: "olympiad", name: "Olympiad 2026" },
          { key: "rating", name: "Rating" },
          { key: "circuit", name: "FIDE Circuit" },
          { key: "swiss", name: "Grand Swiss" },
          { key: "titles", name: "Titles" },
          { key: "nominees", name: "Nominees" },
        ],
        slots: (
          [
            ["continental", 91, "Continental and zonal events, to 1 June 2027"],
            ["olympiad", 100, "Top 100 federations"],
            ["rating", 8, "July 2027 rating list"],
            ["circuit", 6, "Leaders on 1 June 2027"],
            ["swiss", 4, "Grand Swiss 2027"],
            ["titles", 4, "World Cup 2025 semi-finalists"],
            ["titles", 5, "World, junior, senior and women's champions; Total Chess pilot winner"],
            ["nominees", 6, "FIDE President and organiser"],
          ] as const
        ).map(([region, count, text]) => ({
          region,
          count,
          fill: { text },
          source: WORLD_CUP_RULES,
        })),
      },
    ],
    boards: ["chess-world-cup-2027/cup"],
    rules: WORLD_CUP_RULES,
  },
];
