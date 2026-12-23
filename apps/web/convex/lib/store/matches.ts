import type { Infer } from "convex/values";
import { match } from "../validators";

type Doc = Infer<typeof match>;

/**
 * Whether a game's label only numbers it ("Map 2", "Game 3"), as a source that does not know
 * the game's own name labels it.
 */
export const numbered = (label: string) => /^(map|game) \d+$/i.test(label.trim());

/**
 * One source knows who won a game; another knows what happened in it. When a match is written
 * again, what the store already knows about the inside of each game is kept unless the new
 * copy says it too.
 */
export function keepDetail(before: Doc | undefined, fresh: Doc): Doc {
  if (!before) return fresh;
  return {
    ...fresh,
    also: fresh.also ?? before.also,
    games: fresh.games.map((game, i) => {
      const old = before.games[i];
      if (!old) return game;
      return {
        ...game,
        // A map's name that another source found outlasts the number this one gives it.
        label: numbered(game.label) && !numbered(old.label) ? old.label : game.label,
        startedAt: game.startedAt ?? old.startedAt,
        firstSide: game.firstSide ?? old.firstSide,
        clock: game.clock ?? old.clock,
        scores: game.scores ?? old.scores,
        objectives: game.objectives ?? old.objectives,
        events: game.events ?? old.events,
        rounds: game.rounds ?? old.rounds,
        lines: game.lines ?? old.lines,
        draft: game.draft ?? old.draft,
        lead: game.lead ?? old.lead,
        // The game's own record elsewhere, such as its OpenDota match (`opendota.ts`).
        ref: game.ref ?? old.ref,
        // Recordings come from lolesports and start.gg, not from the source writing the match.
        vods: game.vods ?? old.vods,
      };
    }),
  };
}
