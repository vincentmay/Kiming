import { Trophy } from "lucide-react";
import type { CSSProperties } from "react";
import { Disc } from "./disc";
import { GameIcon } from "./game";

/**
 * An event's own mark, where there is one. It is drawn the way a team's is: whole, on nothing,
 * and on a plain plate only where it would be lost on the ground.
 */
export function EventMark({
  image,
  size = 22,
  game,
}: {
  image: string | undefined;
  size?: number;
  /** The event's game: its sign stands in where the picture turns out to be no mark. */
  game?: string;
}) {
  if (!image) return null;
  return (
    <Disc
      size={size}
      plain={
        game ? (
          <GameIcon game={game} size={Math.round(size * 0.5)} />
        ) : (
          <Trophy size={Math.round(size * 0.45)} strokeWidth={2.2} />
        )
      }
      side={{
        id: null,
        name: "",
        label: "",
        short: "",
        color: "transparent",
        ink: "var(--ink)",
        plural: true,
        image,
        person: false,
      }}
    />
  );
}

/**
 * An event's face in a list: its own mark where it has one, else its game's sign on a plain
 * disc, so that rows line up and a list of events tells its games apart at a glance.
 */
export function EventFace({
  image,
  game,
  size = 30,
}: {
  image: string | undefined;
  game: string;
  size?: number;
}) {
  return image ? (
    <EventMark image={image} size={size} game={game} />
  ) : (
    <span
      className="bx-disc bx-disc-plain"
      style={{ "--s": `${size}px` } as CSSProperties}
      aria-hidden
    >
      <GameIcon game={game} size={Math.round(size * 0.52)} />
    </span>
  );
}
