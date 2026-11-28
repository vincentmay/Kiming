import type { Organization, Player } from "../model.ts";

/**
 * Chess players signed to esports organisations: Team Liquid, Team Falcons and others field
 * players at the Esports World Cup, where a player's place counts for the club's points.
 *
 * A player's organisation is kept on the player (`orgId`, and `orgs` with the days where they
 * are known), not as a stint: a stint is a place in a team Kiming has, and these clubs have no
 * chess team in Kiming's data, only the organisation (`organizations`, the same one a club's
 * teams in other games point to with their own `orgId`).
 *
 * Two sources, read once a day by the backend (`convex/seasons.ts`):
 * - Wikidata's "member of sports team" (P54) for chess players, found by their FIDE number
 *   (P1440), where the team is an esports organisation; with its start and end (P580, P582).
 *   It knew three such players on 28 November 2026.
 * - This list: who played for which club at EWC 2026, from Wikipedia's article on the event
 *   (CC BY-SA), https://en.wikipedia.org/wiki/2026_Esports_World_Cup_–_Chess. It says the club
 *   a player represented in August 2026, not since or until when.
 */

const EWC_CHESS = "https://en.wikipedia.org/wiki/2026_Esports_World_Cup_–_Chess";

/** The organisations of those players, as the other games' teams know them where they do. */
export const CLUB_ORGS: Organization[] = (
  [
    ["liquid", "Team Liquid", "#3ea6ff", "#0b2e5c"],
    ["falcons", "Team Falcons", "#00c26e", "#0b1a12"],
    ["agal", "AG.AL", "#d6b56d", "#1b1712"],
    ["navi", "Natus Vincere", "#ffe14d", "#0f1730"],
    ["s8ul", "S8UL Esports", "#e8352e", "#140707"],
    ["godlike", "GodLike Esports", "#f5c400", "#141006"],
    ["geng", "Gen.G Esports", "#b8952c", "#141414"],
    ["spirit", "Team Spirit", "#d9d9de", "#18181b"],
    ["vp", "Virtus.pro", "#ff8a00", "#121212"],
    ["aurora", "Aurora Gaming", "#9b7bff", "#140f24"],
    ["weibo", "Weibo Gaming", "#e4002b", "#140507"],
    ["fnatic", "Fnatic", "#ff5900", "#111111"],
    ["flash", "Team Flash", "#f7d117", "#111111"],
    ["nemesis", "Team Nemesis", "#c03be6", "#120818"],
  ] as const
).map(([id, name, primary, secondary]) => ({ id, name, colors: { primary, secondary } }));

export interface Membership {
  /** The player's full name as Kiming writes it ("Magnus Carlsen"). */
  name: string;
  /** The player's FIDE number, where it is certain. */
  fide?: number;
  orgId: string;
  from?: string;
  to?: string;
  source: string;
}

/** Who played for which club at EWC 2026 (Wikipedia). */
export const CHESS_MEMBERS: Membership[] = (
  [
    ["Magnus Carlsen", 1503014, "liquid"],
    ["Hikaru Nakamura", 2016192, "falcons"],
    ["Alireza Firouzja", 12573981, "falcons"],
    ["Denis Lazavik", undefined, "agal"],
    ["Nodirbek Abdusattorov", 14204118, "navi"],
    ["Nihal Sarin", 25092340, "s8ul"],
    ["Aravindh Chithambaram", 5072786, "s8ul"],
    ["Pranesh M", undefined, "s8ul"],
    ["Hans Niemann", 2093596, "godlike"],
    ["Arjun Erigaisi", 35009192, "geng"],
    ["Vladislav Artemiev", 24101605, "spirit"],
    ["Andrey Esipenko", 24175439, "vp"],
    ["Ian Nepomniachtchi", 4168119, "aurora"],
    ["Jan-Krzysztof Duda", 1170546, "weibo"],
    ["Alexey Sarana", 24133795, "fnatic"],
    ["Lê Quang Liêm", 12401137, "flash"],
    ["Wei Yi", 8603405, "nemesis"],
  ] as const
).map(([name, fide, orgId]) => ({
  name,
  ...(fide && { fide }),
  orgId,
  from: "2026-08-11",
  source: EWC_CHESS,
}));

const folded = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

/** The FIDE number in a player's id: `fide-1503014`. */
export function fideOf(id: string): number | undefined {
  const found = /^fide-(\d+)$/.exec(id);
  return found ? Number(found[1]) : undefined;
}

/** The memberships this list knows for a player: by FIDE number, or by name where it has none. */
export function listedClubs(player: Pick<Player, "id" | "name" | "handle">): Membership[] {
  const fide = fideOf(player.id);
  const name = folded(player.name ?? player.handle);
  return CHESS_MEMBERS.filter((m) => (m.fide && fide ? m.fide === fide : folded(m.name) === name));
}

/**
 * The organisation a player played for on a day: what the store has on the player, else this
 * list's. Without a day, the latest.
 */
export function orgOfPlayer(
  player: Pick<Player, "id" | "name" | "handle" | "orgId" | "orgs">,
  day?: string,
): string | undefined {
  const all = [
    ...(player.orgs ?? []),
    ...listedClubs(player).map(({ orgId, from, to }) => ({ orgId, from, to })),
  ];
  if (!day) return player.orgId ?? all.at(-1)?.orgId;
  // A membership known only from one event is taken to hold for that year.
  const held = all.filter(
    (m) =>
      (!m.from || m.from.slice(0, 4) <= day.slice(0, 4)) && (!m.to || m.to >= day.slice(0, 10)),
  );
  return held.at(-1)?.orgId ?? (all.length ? undefined : player.orgId);
}
