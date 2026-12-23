import { Gamepad2 } from "lucide-react";
import { GAME_MARKS } from "./game-marks";

/**
 * A game's mark (`game-marks.ts`), in the ink of where it stands. A mark much wider than it is
 * tall (Trackmania's) takes more width than the others and less height, as a wide team mark
 * does. A game with no mark here has a controller.
 */
export function GameIcon({ game, size = 16 }: { game: string; size?: number }) {
  const mark = GAME_MARKS[game];
  if (!mark) return <Gamepad2 className="bx-game" size={size} strokeWidth={2.2} aria-hidden />;
  const [, , w = 1, h = 1] = mark.box.split(" ").map(Number);
  const wide = w / h > 2;
  const width = wide ? Math.round(size * 1.7) : size;
  return (
    <svg
      className="bx-game"
      viewBox={mark.box}
      width={width}
      height={wide ? Math.round((width * h) / w) : size}
      fill="currentColor"
      fillRule={mark.evenodd ? "evenodd" : undefined}
      aria-hidden
    >
      {mark.paths.map((d, i) => (
        <path key={i} d={d} />
      ))}
      {mark.dot ? <circle cx={mark.dot[0]} cy={mark.dot[1]} r={mark.dot[2]} /> : null}
    </svg>
  );
}
