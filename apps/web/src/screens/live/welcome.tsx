import { Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { GameFollows } from "~/parts/game-picks";
import type { Board } from "~/view/board";
import { putWelcomeAside } from "~/viewer/welcomed";

/**
 * The games picked from the welcome, said back so the change on the page is not a mystery: which
 * now come first, and of one with nothing on today when it plays next.
 */
function Picked({ board, picks }: { board: Board; picks: string[] }) {
  const { atlas, now, times } = board;
  // By the name on the chip just pressed.
  const short = (id: string) => atlas.world.disciplines.find((d) => d.id === id)?.name ?? "";
  const today: string[] = [];
  const quiet: string[] = [];
  for (const id of picks) {
    const of = atlas.world.matches.filter((m) => atlas.tournamentOf(m).discipline === id);
    const next = of
      .filter((m) => m.status === "scheduled" && Date.parse(m.scheduledAt) > now)
      .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))[0];
    if (of.some((m) => m.status === "live")) today.push(short(id));
    else if (next && times.dayKey(next.scheduledAt) === times.dayKey(now)) today.push(short(id));
    else
      quiet.push(
        next
          ? `No ${short(id)} today, next on ${times.date(next.scheduledAt)}.`
          : `No ${short(id)} match is scheduled yet.`,
      );
  }
  const said = today.length < 2 ? today[0] : `${today.slice(0, -1).join(", ")} and ${today.at(-1)}`;
  return (
    <p className="lv-yours-done" role="status">
      {[said ? `${said} now come${today.length === 1 ? "s" : ""} first.` : "", ...quiet]
        .filter(Boolean)
        .join(" ")}
    </p>
  );
}

/**
 * A first visit: the welcome leads, and its game chips are the only ones on screen, so that a row
 * that picks My games is not taken for the row that filters.
 */
export function Welcome({ board, onDone }: { board: Board; onDone: () => void }) {
  const { world } = board.atlas;
  const picks = world.follows.flatMap((f) => (f.kind === "discipline" ? [f.id] : []));
  return (
    <section className="lv-yours" aria-labelledby="lv-yours">
      <h2 id="lv-yours">Welcome to Kiming</h2>
      <p>
        Live scores, schedules and rankings for esports and chess. Pick your games and their matches
        come first.
      </p>
      <GameFollows games={world.disciplines} full />
      {picks.length ? <Picked board={board} picks={picks} /> : null}
      <div className="lv-yours-acts">
        <Link to="/following" className="lv-yours-more">
          Follow teams and players
          <ChevronRight size={15} aria-hidden />
        </Link>
        <button
          type="button"
          className="bx-btn"
          data-k={picks.length ? "main" : undefined}
          onClick={() => {
            putWelcomeAside();
            onDone();
          }}
        >
          {picks.length ? "Done" : "Not now"}
        </button>
      </div>
    </section>
  );
}
