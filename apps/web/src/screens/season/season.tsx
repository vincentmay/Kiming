import "./season.css";

import { Navigate, useNavigate, useSearch } from "@tanstack/react-router";
import { useMemo } from "react";
import { boardsOf, readBoard, seasonById, stepByRef } from "@bearing/domain/seasons";
import { useSeasonBook, useSeasons } from "~/data/seasons";
import { Back } from "~/parts/back";
import { slotsTitle } from "~/parts/seasons/words";
import { Problem } from "~/ui/problem";
import { Waiting } from "~/ui/waiting";
import { useBoard } from "~/view/board";
import { SeasonCard } from "./card";
import { BoardView, ClubTable, listedOf } from "./club-table";
import { Facts } from "./facts";
import { feeding, opensOn, soleEvent } from "./read";
import { SeasonPath, StepView } from "./step";

export function SeasonPage({
  seasonId,
  step: chosen,
}: {
  seasonId: string;
  /** The step being looked at, by its key: kept in the address. */
  step?: string;
}) {
  const base = useBoard();
  const navigate = useNavigate();
  const own = useSearch({ from: "/_app/season/$seasonId" });
  // What is looked at is put in the address in place of the one before: a reload and a shared
  // link show the same, the page stays where it is scrolled to, going back leads out.
  const look = (next: { step?: string }) =>
    void navigate({
      to: "/season/$seasonId",
      params: { seasonId },
      search: { ...own, ...next },
      replace: true,
      resetScroll: false,
    });
  const book = useSeasonBook();
  const season = book ? seasonById(seasonId, book) : undefined;
  const all = useMemo(
    () => (season && book ? [season, ...feeding(season, book)] : []),
    [season, book],
  );
  const { reads, rows, atlas, loading, kept } = useSeasons(base.atlas, all, base.now);
  const boards = useMemo(() => (season && book ? boardsOf(season, book) : []), [season, book]);
  const read = reads[0];
  const filled = useMemo(
    () =>
      boards.map(({ board }) =>
        readBoard(board, reads, listedOf(board, reads, rows, atlas), (ref) =>
          book ? (stepByRef(ref, book)?.step.name ?? ref) : ref,
        ),
      ),
    [boards, reads, rows, atlas, book],
  );
  if (!book) return <Waiting inner at="season" />;
  if (!season || !read)
    return (
      <>
        <Back />
        <Problem title="This season could not be found.">The link may be wrong.</Problem>
      </>
    );
  const index = read.steps.findIndex((s) => s.rule.key === chosen);
  const shown = read.steps.filter((s) => !s.rule.hidden);
  const pick = index >= 0 ? index : opensOn(read);
  // The slots shown are those of the event the step leads up to: the next one on the way.
  const ahead = boards.map(({ board }) =>
    read.steps.findIndex((s) => s.ref === board.step || s.rule.ref === board.step),
  );
  const toward = ahead.findIndex((i) => i >= pick);
  const shownBoard = toward >= 0 ? toward : boards.length - 1;
  const theBoard = boards[shownBoard];
  // A circuit that is one event and the way into it (a Major and its invitations): once the event
  // has begun its own page says all of it, and there are not two pages of one event.
  const sole = soleEvent(shown);
  if (sole)
    return <Navigate to="/tournament/$tournamentId" params={{ tournamentId: sole }} replace />;
  return (
    <>
      <Back />
      <SeasonCard read={read} kept={kept} atlas={atlas}>
        <SeasonPath
          read={read}
          chosen={pick}
          onChoose={(i) => look({ step: read.steps[i]?.rule.key })}
          atlas={atlas}
          kept={kept}
        />
      </SeasonCard>

      <div className="bx-view bx-e-cols" data-loading={loading ? "" : undefined}>
        <div>
          <StepView
            key={read.steps[pick]!.ref}
            season={season}
            index={pick}
            known={rows.flatMap((r) => r.places)}
            base={read}
            kept={kept}
            atlas={atlas}
          />
        </div>
        <div>
          {season.clubs ? <ClubTable read={read} atlas={atlas} kept={kept} /> : null}
          {theBoard ? (
            <>
              <h2 className="bx-h2">
                {slotsTitle(theBoard.board.title)}
                {/* Before the event how many are settled; at it they all are. */}
                {kept ||
                (read.steps[ahead[shownBoard] ?? -1]?.state ?? "later") !== "later" ? null : (
                  <small>
                    {filled[shownBoard]!.filter((f) => f.confirmed).length} of{" "}
                    {filled[shownBoard]!.length} confirmed
                  </small>
                )}
              </h2>
              <BoardView
                filled={
                  // Who has a slot tells who won: with results hidden, what each is for only.
                  kept
                    ? filled[shownBoard]!.map((f) => ({ ...f, team: undefined, confirmed: false }))
                    : filled[shownBoard]!
                }
                board={theBoard.board}
                atlas={atlas}
                home={season.region}
              />
            </>
          ) : null}
          <Facts season={season} />
        </div>
      </div>
    </>
  );
}
