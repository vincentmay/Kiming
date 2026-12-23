import { Clock } from "lucide-react";
import { useEffect, useState } from "react";
import { Disc } from "~/parts/marks/disc";
import { Flag } from "~/parts/marks/flag";
import type { SideView } from "~/view/side";
import { usePrefs } from "~/viewer/prefs";
import { clock } from "./judge";
import { taken } from "./men";
import type { Walk } from "./walk";
import { pictureOf } from "./board/piece";

/** Who sits on one side of the board, and what is known of them. */
export interface Seat {
  side: SideView;
  title?: string;
  rating?: number;
  country?: string;
}

/** The seconds left on a clock that read `noted` at a moment, and has run `since`. */
function useLeft(noted: number | undefined, since: number | undefined): number | undefined {
  const [tick, setTick] = useState(() => Date.now());
  useEffect(() => {
    if (since === undefined) return;
    setTick(Date.now());
    const timer = setInterval(() => setTick(Date.now()), 500);
    return () => clearInterval(timer);
  }, [since]);
  if (noted === undefined) return undefined;
  return Math.max(0, noted - (since === undefined ? 0 : Math.max(0, (tick - since) / 1000)));
}

/** One player at the board: who they are, what they have taken, and their clock. */
export function SeatOf({
  who,
  colour,
  walk,
  clocks,
  runsFrom,
  over,
}: {
  who: Seat;
  /** White (0) or Black (1). */
  colour: number;
  walk: Walk;
  clocks?: number[];
  /** When the clock of the player to move started running, while it does. */
  runsFrom?: number;
  /** The game has ended, and its end is shown. */
  over: boolean;
}) {
  const { pieces } = usePrefs();
  const turn = walk.toMove === colour;
  // The clock as it stood at the move shown.
  let last = walk.base - 1;
  while (last >= 0 && !(last % 2 === colour && (clocks?.[last] ?? -1) >= 0)) last--;
  const time = useLeft(clocks?.[last], turn ? runsFrom : undefined);
  const material = taken(walk.squares);
  const mine = colour === 0 ? material.white : material.black;
  const ahead = colour === 0 ? material.lead : -material.lead;
  // Without a face, the disc is the colour of the pieces they have.
  const side: SideView = who.side.image
    ? who.side
    : { ...who.side, color: colour ? "#000" : "#fff", ink: colour ? "#fff" : "#000" };
  const moving = turn && !over && !walk.own;
  return (
    <div
      className="bx-seat"
      data-colour={colour ? "black" : "white"}
      data-face={who.side.image ? "" : undefined}
      data-turn={turn && !over ? "" : undefined}
    >
      <Disc side={side} size={30} />
      <span className="bx-seat-who">
        <b>
          {who.title ? <i>{who.title}</i> : null}
          {who.side.name}
        </b>
        <span className="bx-sub">
          <Flag country={who.country} />
          {who.rating ? <span>{who.rating}</span> : null}
          {mine.length ? (
            <span className="bx-taken" aria-label={`Has taken ${mine.length}`}>
              {mine.map((piece, i) => (
                <img
                  key={i}
                  data-new={piece !== mine[i - 1] ? "" : undefined}
                  src={pictureOf(pieces, piece, !!colour)}
                  alt=""
                />
              ))}
              {ahead > 0 ? <em>+{ahead}</em> : null}
            </span>
          ) : null}
        </span>
      </span>
      {time !== undefined ? (
        <span
          className="bx-clock bx-num"
          data-on={moving ? "" : undefined}
          data-low={runsFrom !== undefined && turn && time < 20 ? "" : undefined}
          aria-label={`${colour ? "Black" : "White"}'s clock`}
        >
          {moving ? <Clock size={15} strokeWidth={2.4} /> : null}
          {clock(time)}
        </span>
      ) : null}
    </div>
  );
}
