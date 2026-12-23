import {
  type Atlas,
  type Colors,
  type Competitor,
  inkFor,
  type Player,
  wornWith,
} from "@bearing/domain";
import type { MatchView } from "./match";

export interface SideView {
  id: string | null;
  /** The everyday name: "Vitality", not "Team Vitality". */
  name: string;
  /** The name where room is tight: the short tag when the name is long. */
  label: string;
  /** Short name for the disc. */
  short: string;
  color: string;
  /** Text colour that reads on `color`. */
  ink: string;
  /** Teams take a plural verb ("Vitality win"), players a singular one. */
  plural: boolean;
  /** A team's mark or a player's picture, where a source has one. */
  image?: string;
  /** The same mark made for a dark ground, where its source has one. */
  imageDark?: string;
  /** The picture is of a person, and is cropped to the face; a mark is shown whole. */
  person?: boolean;
  /**
   * A player's own colour, drawn as a ring round their picture. Among a team's players it is
   * the second tone beside the team's colour.
   */
  own?: string;
  /**
   * The colour of a person's monogram (`monogramOf` in the domain): their initials on a soft
   * gradient of it, drawn where there is no picture of them.
   */
  mono?: string;
  /** A person's whole name, where it is more than `name`: what their initials are taken from. */
  full?: string;
}

/**
 * Where a competitor stands in a field of more than two: their place once they are out or the
 * match is over, and in a heat by points their place so far. Undefined while they still race
 * in a knockout, or are not in it.
 */
export function fieldPlace(view: MatchView, id: string): number | undefined {
  const index = view.match.sides.findIndex((s) => s.competitorId === id);
  if (index < 0 || view.veiled || view.match.status === "scheduled") return undefined;
  const order = view.match.ranking ?? [];
  const at = order.indexOf(index);
  // A knockout being raced lists only those already out, below everyone still in.
  if (at >= 0) return view.match.sides.length - order.length + at + 1;
  if (view.race === "knockout") return undefined;
  const place = view.standings.findIndex((s) => s.index === index);
  return place >= 0 ? place + 1 : undefined;
}

function rgb(hex: string): [number, number, number] | undefined {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex);
  if (!m?.[1]) return undefined;
  const h =
    m[1].length === 3
      ? m[1]
          .split("")
          .map((c) => c + c)
          .join("")
      : m[1];
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

/** Black or white, whichever reads better on the colour. */
export function inkOn(color: string): string {
  const c = rgb(color);
  if (!c) return color === "var(--ink)" ? "var(--surface)" : "var(--ink)";
  return (c[0] * 299 + c[1] * 587 + c[2] * 114) / 1000 > 150 ? "#000" : "#fff";
}

/** Two team colours too close to tell apart as dots. */
export function alike(a: string, b: string): boolean {
  const x = rgb(a);
  const y = rgb(b);
  if (!x || !y) return false;
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]) < 70;
}

/** Too close to black or to white to stand on both a light and a dark page. */
export function extreme(color: string): boolean {
  const c = rgb(color);
  if (!c) return false;
  const light = (c[0] * 299 + c[1] * 587 + c[2] * 114) / 1000;
  // Pale and nearly without colour (a cream, a light grey) counts too: on white it is a ghost.
  const chroma = Math.max(...c) - Math.min(...c);
  return light < 48 || light > 236 || (light > 195 && chroma < 45);
}

/** "Team Vitality" is "Vitality" in running text. */
export function plainName(atlas: Atlas, id: string | null | undefined): string {
  return atlas.name(id).replace(/^Team /, "");
}

function tag(c: Competitor | undefined): string {
  if (!c) return "";
  return c.kind === "team" ? c.short : c.handle.slice(0, 2).toUpperCase();
}

/**
 * A team or player on its own, outside a match: a team's colour, or ink when it has none; a
 * player's signature, which every player has (`signature.ts` in the domain).
 */
export function sideOf(atlas: Atlas, id: string): SideView {
  const c = atlas.competitor(id);
  const name = plainName(atlas, id);
  if (c?.kind === "player") {
    const own = atlas.signature(c).primary;
    return {
      id,
      name,
      label: name,
      short: tag(c),
      color: own,
      ink: inkFor(own),
      plural: false,
      image: c.image,
      person: true,
      own,
      mono: own,
      // A chess player is known by their name, a gamer by their handle.
      ...(c.discipline === "chess" && c.name && { full: c.name }),
    };
  }
  // A colour that is nearly white or nearly black disappears on one of the two grounds, so a
  // team known by such a colour is drawn in ink, which is always the opposite of the ground.
  const given = c?.colors?.primary;
  const color = given && !extreme(given) ? given : "var(--ink)";
  return {
    id,
    name,
    label: c && name.length > 10 ? c.short : name,
    short: tag(c),
    color,
    ink: inkOn(color),
    plural: !!c,
    image: c?.image,
    imageDark: c?.imageDark,
  };
}

/**
 * The colours of the house a player plays for: the team named, else the team they are in now,
 * else the organisation they are signed to (a chess player can be signed to an esports
 * organisation). Undefined where there is none, or its colour would not stand on both grounds.
 */
function houseOf(atlas: Atlas, playerId: string, teamId?: string): Colors | undefined {
  const team =
    atlas.team(teamId ?? "") ??
    atlas.team(atlas.world.stints.find((s) => s.playerId === playerId && !s.to)?.teamId ?? "");
  const player = atlas.player(playerId) as (Player & { orgId?: string }) | undefined;
  const orgId = team?.orgId ?? player?.orgId;
  const colors =
    team?.colors ?? atlas.world.organizations.find((o) => o.id === orgId)?.colors ?? undefined;
  return colors && !extreme(colors.primary) ? colors : undefined;
}

/**
 * A player as one of a team or an organisation: in its colour, so that the team reads as one,
 * with their own as the second tone (`wornWith`). With no house, or one whose colour does not
 * stand on both grounds, the player is in their own.
 */
export function memberOf(atlas: Atlas, playerId: string, teamId?: string): SideView {
  const side = sideOf(atlas, playerId);
  const player = atlas.player(playerId);
  const house = houseOf(atlas, playerId, teamId);
  if (!player || !house) return side;
  const pair = wornWith(house, atlas.signature(player));
  return {
    ...side,
    color: pair.primary,
    ink: inkFor(pair.primary),
    own: pair.secondary,
    mono: pair.primary,
  };
}

/**
 * A side for someone or something Bearing has no record of: only a name, and perhaps a
 * picture. An earlier opponent, a chess player in no event, an event's own mark. Drawn in
 * ink like every side without a colour; `bare` leaves the ground out, for a mark alone.
 */
export function standIn(of: {
  name: string;
  short?: string;
  image: string | undefined;
  person: boolean;
  bare?: boolean;
}): SideView {
  return {
    id: null,
    name: of.name,
    label: of.name,
    short: of.short ?? "",
    color: of.bare ? "transparent" : "var(--ink)",
    ink: of.bare ? "var(--ink)" : "var(--ground)",
    plural: !of.person,
    image: of.image,
    person: of.person,
  };
}
