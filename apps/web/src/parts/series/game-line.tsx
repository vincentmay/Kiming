import { createContext, type ReactNode, useContext } from "react";
import { Meta } from "~/ui/facts";

/**
 * One row of a series in its panel: the name large, the score at the right, a small line under
 * it, and under that whatever the game draws (rounds, a clock, a scoreboard) across the width.
 */
export function Row({
  name,
  score,
  line,
  live = false,
  dim = false,
  aside,
  children,
}: {
  name: ReactNode;
  score?: ReactNode;
  line?: string;
  live?: boolean;
  dim?: boolean;
  /** Something small at the right of the line, such as the goals of a game. */
  aside?: ReactNode;
  children?: ReactNode;
}) {
  const tabbed = useContext(Tabbed);
  return (
    <div className="bx-mp-g" data-live={live ? "" : undefined} data-dim={dim ? "" : undefined}>
      {tabbed ? null : (
        <>
          <b>{name}</b>
          <span className="bx-mp-r">{score}</span>
        </>
      )}
      {line || aside ? (
        <>
          <small>
            <Meta facts={[line]} />
          </small>
          <span className="bx-mp-aside">{aside}</span>
        </>
      ) : null}
      {children}
    </div>
  );
}

export const Tabbed = createContext(false);
