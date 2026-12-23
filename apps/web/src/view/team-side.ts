import type { Atlas } from "@bearing/domain";
import { sideOf, type SideView } from "./side";

/** A team that may not be in the world: by the source's name for it, drawn as a plain disc. */
export function teamSide(
  atlas: Atlas,
  id: string | undefined,
  name?: string,
): SideView | undefined {
  if (id && atlas.team(id)) return sideOf(atlas, id);
  if (!name) return undefined;
  return {
    id: null,
    name,
    label: name,
    short: name.slice(0, 2).toUpperCase(),
    color: "var(--ink3)",
    ink: "var(--surface)",
    plural: true,
  };
}
