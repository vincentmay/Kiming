import { ALSO, Source } from "~/parts/source";
import type { Board } from "~/view/board";
import type { MatchView } from "~/view/match";

/** Where the event is from, and the sources that filled in part of this match. */
export function Credits({ view, board }: { view: MatchView; board: Board }) {
  const { match, tournament, discipline } = view;
  return (
    <Source
      provenance={tournament.provenance}
      now={board.now}
      times={board.times}
      pending={match.status !== "finished"}
      grid={board.grid}
      also={
        <>
          {discipline.id === "lol" ? (
            <>
              {match.games.some((g) => g.events) ? ", lolesports.com" : ""}
              {match.games.some((g) => g.draft) ? (
                <>
                  ,{" "}
                  <a href="https://lol.fandom.com" target="_blank" rel="noreferrer">
                    Leaguepedia
                  </a>{" "}
                  (CC BY-SA 3.0)
                </>
              ) : null}
            </>
          ) : null}
          {/* Sources that filled in part of this match, such as the maps of a Major. */}
          {match.also?.map((name) => (
            <span key={name}>
              ,{" "}
              {ALSO[name] ? (
                <a href={ALSO[name]} target="_blank" rel="noreferrer">
                  {name}
                </a>
              ) : (
                name
              )}
            </span>
          ))}
        </>
      }
    />
  );
}
