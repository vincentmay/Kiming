import type { DisciplineId, Stint, World } from "../model.ts";
import { type Current, type Dated, type Played, type Tenure, mergeTenures } from "../rosters.ts";
import { SAMPLE_NOW } from "./kit.ts";

/**
 * The sample's roster history: what the sources would have said of the sample's teams over the
 * years, and the history the daily job works out from it (`mergeTenures`), so that the screens
 * that show careers and moves have something to show without a backend.
 *
 * The moves are modelled on real ones, but their days are approximate and unverified, like the
 * rest of the sample's rosters.
 */

/** Stretches the sample's stints do not have: earlier teams of players in the sample. */
interface Earlier {
  player: string;
  team: string;
  role: string;
  from: string;
  to: string;
  /** Where the wiki says they went, for a team the sample does not have. */
  next?: string;
}

const EARLIER: Earlier[] = [
  // Counter-Strike
  { player: "cs2-niko", team: "cs2-g2", role: "Rifler", from: "2020-11-02", to: "2023-12-18" },
  { player: "cs2-m0nesy", team: "cs2-g2", role: "AWPer", from: "2022-01-10", to: "2024-12-20" },
  {
    player: "cs2-hooxi",
    team: "cs2-g2",
    role: "In-game leader",
    from: "2022-01-10",
    to: "2024-02-05",
  },
  { player: "cs2-ropz", team: "cs2-mouz", role: "Lurker", from: "2017-01-16", to: "2021-12-31" },
  { player: "cs2-ropz", team: "cs2-faze", role: "Lurker", from: "2022-01-03", to: "2024-12-20" },
  { player: "cs2-frozen", team: "cs2-mouz", role: "Rifler", from: "2018-11-20", to: "2024-10-30" },
  { player: "cs2-elige", team: "cs2-liquid", role: "Rifler", from: "2015-01-12", to: "2024-12-20" },
  {
    player: "cs2-yekindar",
    team: "cs2-liquid",
    role: "Entry",
    from: "2022-07-04",
    to: "2024-12-20",
  },
  {
    player: "cs2-cadian",
    team: "cs2-liquid",
    role: "In-game leader",
    from: "2022-07-04",
    to: "2024-06-28",
  },
  // League of Legends
  {
    player: "lol-ruler",
    team: "lol-geng",
    role: "Bot",
    from: "2016-12-01",
    to: "2022-11-18",
    next: "JD Gaming",
  },
  { player: "lol-zeus", team: "lol-t1", role: "Top", from: "2021-01-04", to: "2024-11-19" },
  {
    player: "lol-lehends",
    team: "lol-geng",
    role: "Support",
    from: "2022-11-20",
    to: "2024-11-19",
  },
  { player: "lol-doran", team: "lol-hle", role: "Top", from: "2022-11-20", to: "2024-11-19" },
  { player: "lol-peyz", team: "lol-geng", role: "Bot", from: "2023-01-02", to: "2025-11-19" },
  { player: "lol-canyon", team: "lol-dk", role: "Jungle", from: "2019-11-25", to: "2024-11-19" },
];

/** Players the sample's rows date later than the wiki would: the day the wiki gives. */
const SIGNED: Record<string, string> = {
  "lol-showmaker|lol-dk": "2017-05-01",
  "lol-faker|lol-t1": "2013-02-12",
  "lol-ruler|lol-geng": "2025-11-20",
  "lol-zeus|lol-hle": "2024-11-20",
  "lol-peyz|lol-t1": "2025-11-20",
  "lol-doran|lol-t1": "2025-11-20",
};

const DAY = 86_400_000;
const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const ms = (d: string) => Date.parse(`${d}T00:00:00Z`);
/** Valve's ranking counts matches from early 2024 on. */
const VALVE_FROM = "2024-02-01";
const FIRST = "2016-01-01";

interface Spell {
  player: string;
  team: string;
  role: string;
  from: string;
  to?: string;
  next?: string;
}

/**
 * What each source would have said of one team: its events every two months (or, in
 * Counter-Strike from 2024 on, a match every nine days) with who was in the team that day, and
 * in League the wiki's dated stretches.
 */
function evidenceOf(
  team: string,
  game: DisciplineId,
  spells: Spell[],
  today: string,
): { played: Played[]; dated: Dated[] } {
  const playing = spells.filter((s) => !/coach|manager|analyst/i.test(s.role));
  const start = playing.reduce((min, s) => (s.from < min ? s.from : min), today);
  const played: Played[] = [];
  const on = (d: string) => playing.filter((s) => s.from <= d && (!s.to || s.to >= d));
  for (let t = ms(start < FIRST ? FIRST : start) + 10 * DAY; t <= ms(today);) {
    const d = day(t);
    const valve = game === "cs2" && d >= VALVE_FROM;
    const end = valve ? d : day(Math.min(t + 6 * DAY, ms(today)));
    const who = on(d);
    if (who.length)
      played.push({
        from: d,
        to: end,
        who: who.map((s) => s.player),
        roles: who.map((s) => s.role),
        src: valve ? "valve" : "events",
      });
    t += (valve ? 9 : 61) * DAY;
  }
  const dated: Dated[] =
    game === "lol"
      ? spells.map((s) => ({
          player: s.player,
          from: (s.to ? undefined : SIGNED[`${s.player}|${team}`]) ?? s.from,
          ...(s.to ? { to: s.to } : { open: true }),
          role: s.role,
          ...(s.next && { next: s.next }),
          src: "leaguepedia" as const,
        }))
      : [];
  return { played, dated };
}

/** The sample's roster history, as the daily job would have worked it out. */
export function sampleTenures(world: Pick<World, "stints" | "competitors">): Tenure[] {
  const today = SAMPLE_NOW.slice(0, 10);
  const known = new Map(world.competitors.map((c) => [c.id, c]));
  const spells: Spell[] = [
    ...world.stints
      .filter((s): s is Stint & { from: string } => !!s.from)
      .map((s) => ({ player: s.playerId, team: s.teamId, role: s.role, from: s.from, to: s.to })),
    ...EARLIER,
  ].filter((s) => known.has(s.player) && known.has(s.team));
  const out: Tenure[] = [];
  for (const team of new Set(spells.map((s) => s.team))) {
    const doc = known.get(team);
    if (doc?.kind !== "team") continue;
    const game = doc.discipline;
    const mine = spells.filter((s) => s.team === team);
    const { played, dated } = evidenceOf(team, game, mine, today);
    const by = game === "lol" ? "leaguepedia" : game === "cs2" ? "valve" : undefined;
    const current: Current[] = world.stints
      .filter((s) => s.teamId === team && !s.to)
      .map((s) => ({
        player: s.playerId,
        role: s.role,
        ...(s.from && by && { since: s.from, by }),
      }));
    out.push(...mergeTenures({ team, game, played, dated, current, today }));
  }
  return out;
}
