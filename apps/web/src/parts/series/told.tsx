import type { GameResult } from "@bearing/domain";
import type { MatchView } from "~/view/match";
import type { SideView } from "~/view/side";

/** One map or game of a series, with what every game says of it worked out. */
export interface Told {
  game: GameResult;
  view: MatchView;
  sides: SideView[];
  live: boolean;
  /** Its name and score stand on its tab already. */
  tabbed: boolean;
  /** The name of whoever won it. */
  winner: string | undefined;
  /** "13–9" */
  score: string | undefined;
  /** The line under its name, of the parts there are. */
  said: (...parts: (string | false | undefined)[]) => string;
}

/** A score that counts kills says so. */
export const kills = (score: string | undefined) =>
  score ? (
    <>
      {score}
      <small>kills</small>
    </>
  ) : undefined;
