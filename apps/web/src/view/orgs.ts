import type { Atlas, Colors, Player, Team } from "@bearing/domain";
import { CLUB_ORGS, SEASONS, clubKey } from "@bearing/domain/seasons";
import { useMemo } from "react";
import { useArchived, useFound } from "~/data/world/archive";
import { type SideView, inkOn, sideOf } from "./side";

/**
 * Organisations across games. The store knows a few by name (`organizations`: the clubs whose
 * chess players play at the Esports World Cup) and a team may point to one (`orgId`), but most
 * teams carry no such pointer. So a team belongs to the organisation whose name it plays under,
 * made plain the way the Club Championship reads it (`clubKey`): "Liquid" in Counter-Strike and
 * "Team Liquid" in League of Legends are one; "Vitality.Bee" and "Spirit Academy" are not.
 * Where a team does point to an organisation, that counts first.
 */

export interface Org {
  /** The known organisation's id, or the plain name as an address: "karmine-corp". */
  id: string;
  name: string;
  /** Only a known organisation has colours of its own; the others take their teams'. */
  colors?: Colors;
}

const NOISE = /\b(team|esports?|e-sports|gaming|club|estar|clan|gg)\b/g;

/** The address of an organisation known only by its teams' name: "Karmine Corp" is karmine-corp. */
export function orgSlug(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(NOISE, " ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** The organisations the store and the season rules know by name, each once. */
function known(atlas: Atlas): Org[] {
  const own = atlas.world.organizations;
  return [...own, ...CLUB_ORGS.filter((o) => !own.some((x) => x.id === o.id))];
}

/** The plain names an organisation answers to: its own, and its id. */
function keysOf(org: Org): Set<string> {
  return new Set([clubKey(org.name), clubKey(org.id)].filter(Boolean));
}

/** Whether a club's name, as an organiser writes it, is this organisation's. */
export function answersTo(org: Org, name: string): boolean {
  return keysOf(org).has(clubKey(name));
}

/** The address of the organisation a club's name belongs to: a known one's id, else its name. */
export function orgIdOfName(atlas: Atlas, name: string): string {
  return knownByKey(atlas, clubKey(name))?.id ?? orgSlug(name);
}

/** The known organisation a plain name belongs to. */
function knownByKey(atlas: Atlas, key: string): Org | undefined {
  return known(atlas).find((o) => keysOf(o).has(key));
}

/** The clubs of every Club Championship's final order: a club with no team in Kiming still has a place. */
function clubOf(key: string): string | undefined {
  for (const season of SEASONS)
    for (const f of season.clubs?.final ?? []) if (clubKey(f.club) === key) return f.club;
  return undefined;
}

/** The id of the organisation a team plays for; undefined for a name with nothing to go on. */
export function orgIdOfTeam(atlas: Atlas, team: Team): string | undefined {
  if (team.orgId) return team.orgId;
  const key = clubKey(team.name);
  if (!key) return undefined;
  return knownByKey(atlas, key)?.id ?? (orgSlug(team.name) || undefined);
}

/** Whether a team plays for this organisation. */
export function playsFor(team: Team, org: Org): boolean {
  if (team.orgId) return team.orgId === org.id;
  return keysOf(org).has(clubKey(team.name));
}

/** The teams of an organisation in the world at hand, in the order the games are listed. */
export function teamsOf(atlas: Atlas, org: Org): Team[] {
  const order = atlas.world.disciplines.map((d) => d.id);
  return atlas.world.competitors
    .filter((c): c is Team => c.kind === "team" && playsFor(c, org))
    .sort(
      (x, y) =>
        order.indexOf(x.discipline) - order.indexOf(y.discipline) || x.name.localeCompare(y.name),
    );
}

/** The chess players an organisation has signed, now. */
export function signedTo(atlas: Atlas, org: Org): Player[] {
  return atlas.world.competitors.filter(
    (c): c is Player => c.kind === "player" && c.orgId === org.id,
  );
}

/**
 * An organisation by its address: a known one, or one made of the teams that play under the
 * name, or a club with a place in a Club Championship. Its name is the longest its teams play
 * under, which is the whole one: "Team Vitality", not "Vitality".
 */
export function orgById(atlas: Atlas, id: string): Org | undefined {
  const own = known(atlas).find((o) => o.id === id) ?? knownByKey(atlas, clubKey(id));
  if (own) return own;
  const key = clubKey(id);
  if (!key) return undefined;
  const names = atlas.world.competitors
    .filter((c): c is Team => c.kind === "team" && !c.orgId && clubKey(c.name) === key)
    .map((t) => t.name);
  const name = names.sort((x, y) => y.length - x.length)[0] ?? clubOf(key);
  return name ? { id, name } : undefined;
}

/**
 * The team whose mark stands for the organisation, which has none of its own: one with a mark,
 * best one made for dark grounds too, in the first game listed.
 */
export function flagship(teams: Team[]): Team | undefined {
  const score = (t: Team) => (t.image ? 2 : 0) + (t.imageDark ? 1 : 0);
  return [...teams].sort((x, y) => score(y) - score(x))[0];
}

/** An organisation as a side to draw: its best team's mark, else its colour and its initials. */
export function orgSide(atlas: Atlas, org: Org, teams = teamsOf(atlas, org)): SideView {
  const best = flagship(teams);
  const short = org.name
    .replace(/^Team /, "")
    .split(/[\s.]+/)
    .map((w) => w[0] ?? "")
    .join("")
    .slice(0, 3)
    .toUpperCase();
  if (best) {
    const side = sideOf(atlas, best.id);
    const color = org.colors && !best.colors ? org.colors.primary : side.color;
    return { ...side, id: null, name: org.name, label: org.name, short, color, ink: inkOn(color) };
  }
  const color = org.colors?.primary ?? "var(--ink)";
  return {
    id: null,
    name: org.name,
    label: org.name,
    short,
    color,
    ink: inkOn(color),
    plural: true,
    // The organisation's own mark from the store, where it has no team in Kiming to lend one.
    image: "image" in org ? (org as { image?: string }).image : undefined,
  };
}

/** What to ask the store's search for, to find an organisation's teams in every game. */
function searchWords(org: Org | undefined, id: string): string {
  const plain = (org?.name ?? id.replace(/-/g, " ")).replace(NOISE, " ").replace(/\s+/g, " ");
  return plain.trim();
}

/**
 * The world with an organisation's teams in every game read in: the screens have only the teams
 * of the last few weeks at hand. Its teams are found by name (one search), those that point to
 * it by its id, and the teams found are read with their players now.
 */
export function useOrgWorld(
  base: Atlas,
  id: string | undefined,
): { atlas: Atlas; org: Org | undefined; teams: Team[]; loading: boolean } {
  const first = id ? orgById(base, id) : undefined;
  const isKnown = !!first?.colors;
  const pointed = useArchived(
    base,
    NONE,
    NONE,
    useMemo(() => (isKnown && id ? [id] : NONE), [isKnown, id]),
  );
  const found = useFound(pointed.atlas, id ? searchWords(first, id) : "");
  const org = id ? orgById(found, id) : undefined;
  const ids = useMemo(() => (org ? teamsOf(found, org).map((t) => t.id) : NONE), [found, org]);
  const whole = useArchived(found, NONE, ids);
  const teams = useMemo(() => (org ? teamsOf(whole.atlas, org) : []), [whole.atlas, org]);
  return { atlas: whole.atlas, org, teams, loading: pointed.loading || whole.loading };
}

const NONE: string[] = [];
