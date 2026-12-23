import { ATTRIBUTIONS, type GameMark, type HistorySource } from "@bearing/domain/chess-history";

/** What a game that does not count is called, on its row and its page. */
export const MARKED: Record<GameMark, { tag: string; says: string }> = {
  e: {
    tag: "Exhibition",
    says: "Played as an exhibition: on record, but left out of the score and the peak rating.",
  },
  s: {
    tag: "Set position",
    says: "Not a game played here: the moves that lead to the position an exhibition was played from, as the broadcast showed them. Left out of the score.",
  },
};

/** Where the games come from and under which licence: said wherever they are shown. */
export function HistoryCredit({
  game,
  sources = ["lichess-broadcast"],
}: {
  game?: string;
  sources?: HistorySource[];
}) {
  // Each source under its own licence, the broadcasts' first (they are the newer games).
  return (
    <>
      {sources.map((source) => {
        const a = ATTRIBUTIONS[source];
        return (
          <p key={source} className="bx-pp-src bx-hx-src">
            <span>
              {sources.length > 1 && source === "lumbra" ? "Older games from " : "Games from "}
              <a
                href={(source === "lichess-broadcast" && game) || a.url}
                target="_blank"
                rel="noreferrer"
              >
                {a.by}
              </a>
              {a.creator ? ` by ${a.creator}` : null}
            </span>
            <a href={a.licenseUrl} target="_blank" rel="noreferrer license">
              {a.license}
            </a>
            <span>{a.changes}</span>
          </p>
        );
      })}
    </>
  );
}
