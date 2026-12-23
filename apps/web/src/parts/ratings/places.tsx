import { inkFor, signatureOf } from "@bearing/domain";
import { Disc } from "~/parts/marks/disc";
import type { Board } from "~/view/board";
import type { Place } from "~/view/ranking-systems";
import { plainName, sideOf, standIn } from "~/view/side";

/** "The MongolZ" → "TM", "1win" → "1W": two letters for a disc. */
function initials(name: string): string {
  const words = name
    .replace(/^the\s+/i, "")
    .split(/\s+/)
    .filter(Boolean);
  const two = words.length > 1 ? `${words[0]![0]}${words[1]![0]}` : (words[0] ?? "").slice(0, 2);
  return two.toUpperCase();
}

/** A place's name as the screens write it: Kiming's own where it knows the team. */
export function nameOfPlace(board: Board, place: Place): string {
  const known = place.id ? board.atlas.competitor(place.id) : undefined;
  // A chess list names everyone in full, as FIDE does: a player Kiming knows from an event
  // goes by the surname there, which would stand among full names.
  if (known?.kind === "player" && known.discipline === "chess")
    return place.name || known.name || known.handle;
  return known ? plainName(board.atlas, known.id) : place.name;
}

/** A team's or player's mark, or a plain disc for someone Kiming does not know. */
export function Mark({ place, board, size }: { place: Place; board: Board; size: number }) {
  const known = place.id ? board.atlas.competitor(place.id) : undefined;
  if (known) return <Disc side={sideOf(board.atlas, known.id)} size={size} />;
  if (place.id && place.kind === "player") {
    // A player in no event at hand: their picture, else their monogram, in the colour they
    // have everywhere else, which comes from their id and country.
    const pair = signatureOf({ id: place.id, country: place.country ?? "" });
    return (
      <Disc
        side={{
          ...standIn({ name: place.name, image: place.image, person: true }),
          id: place.id,
          short: initials(place.name),
          color: pair.primary,
          ink: inkFor(pair.primary),
          own: pair.primary,
          mono: pair.primary,
        }}
        size={size}
      />
    );
  }
  // One Kiming does not know by its name in this list: its first letters on a quiet disc, not
  // an empty circle that reads as a picture that failed to load.
  return (
    <Disc
      side={{
        ...standIn({
          name: place.name,
          short: initials(place.name),
          image: undefined,
          person: false,
        }),
        color: "var(--sunk)",
        ink: "var(--ink2)",
      }}
      size={size}
    />
  );
}
