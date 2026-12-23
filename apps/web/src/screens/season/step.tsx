import { Link } from "@tanstack/react-router";
import { ArrowRight, ChevronRight, CircleDashed, Globe } from "lucide-react";
import { Fragment, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Atlas } from "@bearing/domain";
import { readSeason, type Season, type SeasonRead, type StepRead } from "@bearing/domain/seasons";
import type { SeasonRow } from "~/data/seasons";
import { MatchRow } from "~/parts/rows/match-row";
import { ShowResults } from "~/parts/score/show-results";
import { LeadChips } from "~/parts/seasons/who";
import { whenOf } from "~/parts/seasons/words";
import { PoolDrawing } from "~/parts/stages/pool";
import { Nudges, useEdges } from "~/ui/edges";
import { Ping } from "~/ui/ping";
import { WaitingList } from "~/ui/waiting";
import { useWide } from "~/ui/wide";
import { useBoard } from "~/view/board";
import { plainName } from "~/view/side";
import { EventsWon, PlaceList, SeasonTable, separate } from "./table";

export function StepView({
  season,
  index,
  known,
  base,
  kept: hiding,
  atlas,
}: {
  /** Where every event of the season is on hand, not only the one the step draws. */
  atlas: Atlas;
  season: Season;
  index: number;
  known: SeasonRow["places"];
  base: SeasonRead;
  /** Results are kept hidden: no standings and no places. */
  kept: boolean;
}) {
  const first = base.steps[index]!;
  const board = useBoard(undefined, first.events[0] ? { event: first.events[0].id } : undefined);
  const wide = useWide();
  const [, setFocus] = useState<string>();
  const several = separate(first);
  // Shown again at one press, as on an event's own page: the matches of this step at hand.
  const held = first.events.flatMap((t) => board.atlas.matchesOf(t.id));
  const kept =
    hiding &&
    !(
      held.some((m) => m.status === "finished") &&
      !held.some((m) => m.veiled && m.status !== "scheduled")
    );
  const step = useMemo(
    () => readSeason(board.atlas, season, board.now, known).steps[index] ?? first,
    [board.atlas, board.now, season, known, index, first],
  );
  const game = step.rule.game ?? (season.game === "multi" ? undefined : season.game);
  // A qualifier with nothing to show still says what it is for: the next step of its game.
  const qualifies = /qualif/i.test(step.rule.name)
    ? base.steps.slice(index + 1).find((s) => game && (s.rule.game ?? season.game) === game)?.rule
        .name
    : undefined;
  const next = step.events
    .flatMap((t) => board.atlas.matchesOf(t.id))
    .filter((m) => m.status !== "finished" && !m.withdrawn && !m.lapsed)
    .filter((m) => !step.pool || step.pool.matches.some((x) => x.id === m.id))
    .sort((x, y) => x.scheduledAt.localeCompare(y.scheduledAt))
    .slice(0, NEXT);
  const body = several.length ? (
    <EventsWon events={several} atlas={atlas} kept={kept} />
  ) : kept && step.places.size && !step.pool?.matches.length ? (
    <p className="bx-e-empty">
      The places are hidden with the scores. Settings turns Hide scores off.
    </p>
  ) : kept && step.table && !step.pool?.matches.length ? (
    <p className="bx-e-empty">The standings are hidden with the scores.</p>
  ) : step.table && !kept ? (
    <SeasonTable step={step} board={board} />
  ) : step.pool && step.pool.matches.length ? (
    <PoolDrawing pool={step.pool} last board={board} wide={wide} onFocus={setFocus} />
  ) : step.places.size ? (
    <PlaceList step={step} atlas={board.atlas} points={season.clubs?.points} />
  ) : board.loading ? (
    <WaitingList />
  ) : kept && step.state === "done" ? (
    <p className="bx-e-empty">The places are hidden with the scores.</p>
  ) : (
    <div className="bx-se-empty">
      <CircleDashed size={22} aria-hidden />
      <b>
        {step.state === "later"
          ? "Still to be played"
          : game === "trackmania"
            ? "Kiming has no source for this game's results"
            : step.events.length
              ? "Not drawn yet"
              : `Kiming has no results for ${step.rule.name}`}
      </b>
      {qualifies ? <span>Where the teams for {qualifies} are decided</span> : null}
      <span>{whenOf(step)}</span>
    </div>
  );
  return (
    <section className="bx-view bx-se-step" key={step.ref}>
      <h2 className="bx-h2">
        {/* A step played as one event is named by the way to it; several are listed under it. */}
        {step.events.length === 1 && !several.length ? (
          <Link
            to="/tournament/$tournamentId"
            params={{ tournamentId: step.events[0]!.id }}
            // The step may be one stage of a longer event: it opens there.
            hash={(step.table?.pool ?? step.pool)?.stage.id}
            className="bx-h2-go"
          >
            {step.rule.name}
            <ChevronRight size={18} aria-hidden />
          </Link>
        ) : (
          step.rule.name
        )}
        <small>{whenOf(step)}</small>
      </h2>
      {hiding ? (
        <div className="bx-se-show">
          <ShowResults matches={held} />
        </div>
      ) : null}
      <LeadChips step={step} />
      {step.events.length > 1 && !several.length ? (
        <div className="bx-se-evs">
          {step.events.map((t) => (
            <Link
              key={t.id}
              to="/tournament/$tournamentId"
              params={{ tournamentId: t.id }}
              className="bx-se-ev"
            >
              {t.name}
              <ChevronRight size={15} aria-hidden />
            </Link>
          ))}
        </div>
      ) : null}
      {body}
      {/* A table says how things stand, not what is on next. */}
      {step.state === "now" && step.table && next.length ? (
        <>
          <h2 className="bx-h2">Next</h2>
          <div className="bx-rows">
            {next.map((m) => (
              <MatchRow key={m.id} match={m} board={board} day inEvent />
            ))}
          </div>
        </>
      ) : null}
    </section>
  );
}

/** Matches of the step being played that are listed under its table. */
const NEXT = 4;

/** The words under a step on the path: who won it, or how it is played. */
function stepLine(step: StepRead, atlas: Atlas, kept: boolean): string {
  const several = separate(step).length;
  if (several) return `${several} events`;
  if (!kept && step.winner && step.state === "done")
    return atlas.competitor(step.winner) ? plainName(atlas, step.winner) : step.winner;
  if (!kept && step.state === "done" && !step.events.length && !step.places.size)
    return "No results";
  if (step.rule.size) return `${step.rule.size} ${step.rule.format === "cut" ? "ranked" : "teams"}`;
  return "";
}

/** The season's steps in order, international ones marked, the one being played lit. */
export function SeasonPath({
  read,
  chosen,
  onChoose,
  atlas,
  kept,
}: {
  read: SeasonRead;
  chosen: number;
  onChoose: (i: number) => void;
  atlas: Atlas;
  kept: boolean;
}) {
  const shown = read.steps.map((s, i) => ({ s, i })).filter(({ s }) => !s.rule.hidden);
  const strip = useRef<HTMLElement>(null);
  const edges = useEdges(strip);
  // The words of a step may come after it (who won it): the path is wider then.
  const words = shown.map(({ s }) => stepLine(s, atlas, kept)).join();
  // On a narrow screen the path is pushed along so that the step being looked at is in view.
  useLayoutEffect(() => {
    const box = strip.current;
    const on = box?.querySelector<HTMLElement>("[aria-pressed='true']");
    if (!box || !on || box.scrollWidth <= box.clientWidth) return;
    const [inner, outer] = [on.getBoundingClientRect(), box.getBoundingClientRect()];
    box.scrollLeft += inner.left - outer.left - outer.width / 2 + inner.width / 2;
  }, [chosen, words]);
  return (
    <div className="bx-se-pathbox">
      <nav
        className="bx-path bx-se-path"
        aria-label="The steps of the season"
        ref={strip}
        data-edges={edges}
      >
        {shown.map(({ s, i }, n) => (
          <Fragment key={s.ref}>
            {/* The games of a festival are played side by side: none leads to the next. */}
            {n && read.season.game !== "multi" ? (
              <span
                className="bx-path-go"
                data-done={shown[n - 1]!.s.state === "done" ? "" : undefined}
              >
                <ArrowRight size={15} aria-hidden />
              </span>
            ) : null}
            <button
              type="button"
              aria-pressed={i === chosen}
              data-state={s.state}
              data-intl={s.rule.international ? "" : undefined}
              onClick={() => onChoose(i)}
            >
              <small>
                {s.state === "now" ? (
                  <Ping />
                ) : s.rule.international ? (
                  <Globe size={12} aria-hidden />
                ) : null}
                {s.state === "done" ? "Finished" : s.state === "now" ? "Now" : whenOf(s)}
              </small>
              {s.rule.name}
              <i>{stepLine(s, atlas, kept)}</i>
            </button>
          </Fragment>
        ))}
      </nav>
      <Nudges of={strip} edges={edges} />
    </div>
  );
}
