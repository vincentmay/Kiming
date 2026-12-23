import "./season.css";

import { Navigate, useNavigate, useSearch } from "@tanstack/react-router";
import { CalendarDays, Milestone, Trophy } from "lucide-react";
import { type CSSProperties, useMemo } from "react";
import { dateRange } from "@bearing/domain";
import { boardsOf, readBoard, seasonById, stepByRef, type StepRead } from "@bearing/domain/seasons";
import { useSeasonBook, useSeasons } from "~/data/seasons";
import { Back } from "~/parts/back";
import { slotsTitle, whenOf } from "~/parts/seasons/words";
import { fact, Meta } from "~/ui/facts";
import { Ping } from "~/ui/ping";
import { Problem } from "~/ui/problem";
import { CardSky, light } from "~/ui/sky/sky";
import { TopCard } from "~/ui/sky/top-card";
import { Waiting } from "~/ui/waiting";
import { useBoard } from "~/view/board";
import { plainName } from "~/view/side";
import { BoardView, ClubTable, listedOf } from "./club-table";
import { Facts, feeding, soleEvent } from "./facts";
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
  // A season that is over opens on its own last step with results: a league's on its playoffs,
  // not on the World Championship its teams went on to.
  const known = (s: StepRead) => !s.rule.hidden && (s.places.size > 0 || s.events.length > 0);
  const ownLast =
    season.game === "multi"
      ? -1
      : read.steps.findLastIndex((s) => known(s) && !s.rule.international);
  const lastKnown = ownLast >= 0 ? ownLast : read.steps.findLastIndex(known);
  const over = read.steps.every((s) => s.rule.hidden || s.state === "done");
  const pick = index >= 0 ? index : over && lastKnown >= 0 ? lastKnown : read.at;
  const shown = read.steps.filter((s) => !s.rule.hidden);
  // The World Cup begins with its first game's event, not with the qualifiers of the spring.
  const first =
    (season.game === "multi" && shown.find((s) => !s.rule.key.endsWith("qualifiers"))) || shown[0];
  const last = shown.at(-1);
  const state = shown.every((s) => s.state === "done")
    ? "done"
    : shown.every((s) => s.state === "later")
      ? "later"
      : "now";
  const games =
    season.game === "multi"
      ? [...new Set(season.steps.flatMap((s) => (s.game ? [s.game] : [])))]
      : [season.game];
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
  const tint = { "--event": "var(--accent)" } as CSSProperties;
  // Of a festival of games the club that won it all, else whoever won the last step of its own:
  // Worlds ends the LCK's year, but does not make a Chinese team the LCK's champion.
  const crown = shown.findLast((s) => !s.rule.international) ?? last;
  const winner = kept
    ? undefined
    : season.clubs
      ? season.clubs.final?.[0]?.club
      : crown?.state === "done"
        ? crown.winner
        : undefined;
  const ends = shown.map((s) => s.end).sort();
  return (
    <>
      <Back />
      <TopCard className="bx-stage bx-e-card bx-se-card" style={tint}>
        <CardSky />
        <div className="bx-ent-in">
          <div className="bx-eh">
            <div>
              <div className="bx-hrow">
                {state === "now" ? (
                  <span className="bx-tag" data-k="later">
                    <Ping />
                    Under way
                  </span>
                ) : (
                  <span className="bx-tag" data-k={state === "done" ? "done" : "later"}>
                    {state === "done" ? "Finished" : `From ${first ? whenOf(first) : ""}`}
                  </span>
                )}
                {/* Two games are named; more would run off the line, and the steps below name them. */}
                <span>
                  {games.length > 2
                    ? `${games.length} of its games on Kiming`
                    : games.map((g) => atlas.discipline(g).name).join(", ")}
                </span>
              </div>
              <h1 className="bx-e-name" {...light("var(--accent)", 560, 0.9)}>
                {season.name}
              </h1>
              <p className="bx-e-facts">
                <Meta
                  wrap
                  facts={[
                    first && last
                      ? fact.lead(
                          <>
                            <CalendarDays size={14} aria-hidden />
                            {dateRange(first.start, ends.at(-1)!)}
                          </>,
                        )
                      : null,
                    <>
                      <Milestone size={14} aria-hidden />
                      {season.game === "multi" ? `${shown.length} parts` : `${shown.length} steps`}
                    </>,
                    winner ? (
                      <span className="bx-se-crown">
                        <Trophy size={14} aria-hidden />
                        Won by {atlas.competitor(winner) ? plainName(atlas, winner) : winner}
                      </span>
                    ) : null,
                  ]}
                />
              </p>
            </div>
          </div>
          <SeasonPath
            read={read}
            chosen={pick}
            onChoose={(i) => look({ step: read.steps[i]?.rule.key })}
            atlas={atlas}
            kept={kept}
          />
        </div>
      </TopCard>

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
