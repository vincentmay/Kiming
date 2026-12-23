import { nameOfPlace } from "~/parts/ratings/places";
import type { Board } from "~/view/board";
import { type Place, placedOnly, type System } from "~/view/ranking/system";
import type { Beside } from "./columns";

/** The id a team goes by at Kiming where Valve lists it under one it had before. */
export type Into = (id: string) => string | undefined;

/** A team's name with the words that differ between sources taken out, to match it by. */
const keyOf = (name: string) =>
  name
    .toLowerCase()
    .replace(/\b(team|esports?|gaming|club|gg)\b/g, "")
    .replace(/[^a-z0-9]/g, "");

/** A list somebody else keeps, with Kiming's own ids: a team it knows by name alone is the one
    Kiming rates under that name. */
export function withKimingIds(
  official: System,
  kiming: System | undefined,
  board: Board,
  into: Into,
): System {
  const named = new Map(
    (kiming?.places ?? []).map((p) => [keyOf(nameOfPlace(board, p)), p.id] as const),
  );
  return {
    ...official,
    places: official.places.map((p) => ({
      ...p,
      id: into(p.id) ?? (p.id || named.get(keyOf(p.name)) || ""),
    })),
  };
}

/**
 * Where a game's other ranking puts the teams of this one, by their ids or else by their names:
 * two sources do not always agree on which of a team's ids is the one.
 */
function placesIn(other: System, board: Board, into: Into) {
  const byId = new Map<string, number>();
  const byName = new Map<string, number>();
  for (const p of placedOnly(other).places) {
    if (p.id) for (const id of [p.id, into(p.id)]) if (id) byId.set(id, p.rank);
    for (const name of [p.name, nameOfPlace(board, p)]) if (name) byName.set(keyOf(name), p.rank);
  }
  return (p: Place): number | undefined =>
    (p.id ? (byId.get(p.id) ?? byId.get(into(p.id) ?? "")) : undefined) ??
    byName.get(keyOf(nameOfPlace(board, p))) ??
    byName.get(keyOf(p.name));
}

/** The place in the game's other ranking as a column of this one: Kiming's beside the one
    somebody else keeps by points, and that beside Kiming's. */
export function besideOf(
  shown: System,
  systems: System[],
  board: Board,
  into: Into,
): Beside | undefined {
  const official = systems.find((s) => s.id === "official");
  const other =
    shown.id === "official"
      ? systems.find((s) => s.id === "kiming")
      : shown.id === "kiming"
        ? official
        : undefined;
  if (!other || official?.unit !== "points") return undefined;
  return {
    name: other.tab.replace(/\s*(ranking|rating)$/i, ""),
    known: other === official ? official.places.length : undefined,
    of: placesIn(other, board, into),
  };
}
