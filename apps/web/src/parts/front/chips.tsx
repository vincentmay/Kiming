import { Ping } from "~/ui/ping";
import type { MatchView } from "~/view/match";

/** The maps or games of the series, as small chips: what is done, what is on, what may come. */
export function Chips({ view }: { view: MatchView }) {
  const { match, sides } = view;
  if (view.solo || match.bestOf < 2 || match.games.length < 2) return null;
  // A long match (fourteen games of chess) is not a row of chips, and a match that has not
  // begun has nothing to say in them yet.
  if (match.games.length > 5 || match.games.every((g) => g.status === "scheduled")) return null;
  return (
    <div className="bx-chips">
      {match.games.map((g, i) => {
        const score = g.scores && g.status !== "scheduled" ? g.scores.join("–") : undefined;
        const won = typeof g.winner === "number" ? sides[g.winner] : undefined;
        return (
          <span
            key={i}
            data-k={g.status === "live" ? "now" : g.status === "scheduled" ? "open" : undefined}
          >
            {g.status === "live" ? <Ping /> : null}
            {g.label}
            {score ? <b>{score}</b> : null}
            {/* Who took it, by name: a dot in a team's colour says nothing on its own. */}
            {won ? <small>{won.short}</small> : null}
          </span>
        );
      })}
    </div>
  );
}
