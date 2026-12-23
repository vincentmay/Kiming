import { inkFor, signatureOf } from "@bearing/domain";
import type { SideView } from "./side";

/**
 * A chess player Kiming has no record of (from FIDE's list, from the archive of games, from
 * Wikidata), in their signature: the colour they keep once they play at an event Kiming has.
 * Their picture, where FIDE's list or Wikidata has one; their monogram where none has.
 */
export function fideSide(
  id: string,
  name: string,
  player: { country?: string; image?: string } | null | undefined,
): SideView {
  const pair = signatureOf({ id, country: player?.country ?? "" });
  const own = pair.primary;
  return {
    id: null,
    name,
    label: name,
    short: "",
    color: own,
    ink: inkFor(own),
    plural: false,
    image: player?.image,
    person: true,
    own,
    mono: own,
  };
}
