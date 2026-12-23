import { Link } from "@tanstack/react-router";
import { ChevronRight, LayoutGrid } from "lucide-react";
import type { ReactNode } from "react";
import { Back } from "~/parts/back";
import { ListedRow } from "~/parts/rows/round-line";
import type { Board } from "~/view/board";
import { bundle } from "~/view/live";

/** Where there is no game to show: why, and the way on. */
export function Empty({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="wv-empty">
      <LayoutGrid size={28} aria-hidden />
      <h1>{title}</h1>
      {children}
    </div>
  );
}

/** Nothing is being played, here or anywhere: what comes next. */
export function NothingOn({ event, board }: { event: string | undefined; board: Board }) {
  const { atlas } = board;
  const t = event ? atlas.tournament(event) : undefined;
  const soon = (event ? atlas.matchesOf(event) : atlas.upcoming())
    .filter((x) => x.status === "scheduled")
    .sort((x, y) => x.scheduledAt.localeCompare(y.scheduledAt));
  return (
    <>
      <Back />
      <Empty
        title={t ? `Nothing of ${t.short || t.name} is being played` : "Nothing is being played"}
      >
        <p>Every game being played shows up here, side by side, as soon as it starts.</p>
        <div className="wv-ways">
          {event && atlas.live().length ? (
            <Link to="/watch" className="bx-btn" data-k="main">
              <LayoutGrid size={15} aria-hidden />
              Everything being played
            </Link>
          ) : null}
          {t ? (
            <Link
              to="/tournament/$tournamentId"
              params={{ tournamentId: t.id }}
              className="bx-btn"
              data-k="quiet"
            >
              {t.short || t.name}
              <ChevronRight size={15} aria-hidden />
            </Link>
          ) : null}
        </div>
      </Empty>
      {soon.length ? (
        <>
          <h2 className="bx-h2">Next</h2>
          <div className="bx-rows">
            {/* A round of many boards is one line, not the whole of what is next. */}
            {bundle(atlas, soon)
              .slice(0, 6)
              .map((item) => (
                <ListedRow
                  key={item.kind === "match" ? item.match.id : item.key}
                  item={item}
                  board={board}
                />
              ))}
          </div>
        </>
      ) : null}
    </>
  );
}
