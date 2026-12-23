import "./event.css";

import { useLocation, useNavigate, useSearch } from "@tanstack/react-router";
import { type CSSProperties, useMemo, useRef } from "react";
import { type Atlas, readEvent, type Tournament } from "@bearing/domain";
import { Back } from "~/parts/back";
import { useCarried, useEventStep } from "~/parts/seasons/of-event";
import { Source } from "~/parts/source";
import { EventPath } from "~/parts/stages/event-path";
import { TeamTable } from "~/parts/stages/team-table";
import { Problem } from "~/ui/problem";
import { Waiting } from "~/ui/waiting";
import { useWide } from "~/ui/wide";
import { type Board, useBoard } from "~/view/board";
import { useVisit } from "~/viewer/visit";
import { About } from "./about";
import { EventCard } from "./card";
import { EventLists } from "./lists";
import { Field, Places } from "./places";
import { noteOf, StageArea } from "./stage";
import { useEventColour } from "./tint";
import { Way } from "./way";
import { namedBySeason, type Step, type Whole, wholeOf } from "./whole";
import { fateOf, Yours } from "./yours";

interface Asked {
  /** The stage being looked at, by its key. */
  stage?: string;
  /** The competitor being followed through the event's stages, if one was picked. */
  route?: string;
}

export function TournamentPage({ tournamentId, ...asked }: { tournamentId: string } & Asked) {
  const board = useBoard(undefined, { event: tournamentId, official: true });
  const t = board.atlas.tournament(tournamentId);
  useVisit("tournament", tournamentId, !!t);
  if (t) return <EventPage t={t} board={board} {...asked} />;
  // One from before the weeks the screens read at once arrives a moment after the page.
  if (board.loading) return <Waiting inner at="tournament" />;
  return (
    <>
      <Back />
      <Problem title="This event could not be found.">
        It may have been removed, or the link is wrong.
      </Problem>
    </>
  );
}

/** Which step is looked at: the one picked, the one a match's page leads to (named after the
    hash), or the one still being played. */
function useStep({ t, steps, opensAt }: Whole, picked: string | undefined): number {
  const hash = useLocation({ select: (l) => l.hash });
  const chosen = steps.findIndex((s) => s.key === picked);
  if (chosen >= 0) return chosen;
  const asked = hash
    ? steps.findIndex((s) => s.pools.some((p) => p.stage.id === hash && p.tournament.id === t.id))
    : -1;
  return asked >= 0 ? asked : opensAt;
}

/** How a step's drawing sits on the page, and what it says already of who plays and who won. */
function layoutOf({ steps, pools, entrants, kept, places }: Whole, step: Step | undefined) {
  const [first] = step?.pools ?? [];
  const only = steps.length === 1 && steps[0]!.pools.length === 1 ? steps[0]!.pools[0] : undefined;
  const table = only?.shape === "table" && (only.table?.rows.length ?? 0) >= entrants.length;
  // Whoever stands in a drawing or a table of the event is named there: they are not listed
  // once more. With results kept hidden the drawings leave out who got how far: everyone is
  // listed once.
  const shown = new Set(pools.flatMap((p) => (p.matches.length || p.table ? p.field : [])));
  const named = entrants.every((id) => shown.has(id));
  // One race everybody is in says all the places itself.
  const last = steps.at(-1)?.pools[0];
  const race = last?.shape === "heats" && last.matches.length === 1;
  const telling = places.some((p) => p.prize || p.leadsTo);
  return {
    // A grid, a bracket or several groups take the page's whole width; a single table or a list
    // of rounds reads better in the main column, with the event's facts beside it.
    broad:
      !!step &&
      (step.pools.length > 1 || ["records", "tree", "heats"].includes(first?.shape ?? "")),
    /** A single table is its own list of who plays, and says all their results. */
    table,
    listed: entrants.length > 0 && (!named || kept),
    // Where the drawing says every place itself, the places are said for what they pay or lead to.
    places: { under: !race || telling, beside: !table || telling },
  };
}

/** Whose way through the event can be shown: a field that fits a row of marks. In an open of
    two hundred the table's own rows pick one. */
function offeredOf(atlas: Atlas, { entrants, event, kept, over, places }: Whole, table: boolean) {
  if (entrants.length > 40 || table || kept) return [];
  // The order they finished in, as far as it is known; whoever is still in comes first.
  const ranks = new Map(places.flatMap((p) => p.ids.map((id) => [id, p.rank] as const)));
  const rankOf = (id: string) => (over ? (ranks.get(id) ?? 999) : 0);
  const isOut = (id: string) => Number(fateOf(event, id)?.state === "out");
  return [...entrants].sort(
    (x, y) =>
      Number(atlas.followsCompetitor(y)) - Number(atlas.followsCompetitor(x)) ||
      rankOf(x) - rankOf(y) ||
      isOut(x) - isOut(y),
  );
}

function EventPage({
  t,
  board,
  stage: picked,
  route: followed,
}: { t: Tournament; board: Board } & Asked) {
  const { atlas, now, times } = board;
  const wide = useWide();
  const navigate = useNavigate();
  const search = useSearch({ from: "/_app/tournament/$tournamentId" });
  // What is being looked at is part of the address, put in place of the one before: a reload and
  // a shared link show the same, the page stays where it is scrolled to, and going back leads
  // out of the event.
  const look = (next: Asked) =>
    void navigate({
      to: "/tournament/$tournamentId",
      params: { tournamentId: t.id },
      search: { ...search, ...next },
      replace: true,
      resetScroll: false,
    });

  // The event read whole: its stages in order, each in the shape it is played in; and where it
  // is a step of a season, what each place of it leads to.
  const carried = useCarried(t);
  const read = useMemo(() => readEvent(atlas, t.id, now, carried), [atlas, t, now, carried]);
  const ruleOf = useEventStep(t);
  const whole = wholeOf(board, t, namedBySeason(read, ruleOf));
  const { event, steps, pools, entrants, matches, over, places } = whole;
  const at = useStep(whole, picked);
  const step = steps[at];
  const team = atlas.discipline(t.discipline).competitor === "team";
  const layout = layoutOf(whole, step);

  // Someone picked on another event is not followed here.
  const focus = followed && pools.some((p) => p.field.includes(followed)) ? followed : undefined;
  const setFocus = (id: string | undefined) => look({ route: id });
  const offered = offeredOf(atlas, whole, layout.table);
  // How the viewer's own stand is said apart only where the field is too large to see it.
  const yours =
    entrants.length > 16 ? (
      <Yours ids={entrants} board={board} matches={matches} event={event} />
    ) : null;

  const colour = useEventColour(t);
  const tint = colour ? ({ "--event": colour } as CSSProperties) : undefined;
  const stageArea = useRef<HTMLDivElement>(null);
  // A stage picked in the card is shown below it. Where what it shows begins out of sight, under
  // the fold of a phone, the page goes down to it: a press that changes nothing seen does nothing.
  const choose = (i: number) => {
    look({ stage: steps[i]?.key });
    requestAnimationFrame(() => {
      const area = stageArea.current;
      // With someone picked, their way through the event stands above it and has changed too.
      if (!area || focus || area.getBoundingClientRect().top < innerHeight - 96) return;
      const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
      area.scrollIntoView({ block: "start", behavior: still ? "auto" : "smooth" });
    });
  };

  const stage = step ? (
    <StageArea
      whole={whole}
      step={step}
      rule={ruleOf(step.pools[0]?.stage.id)}
      board={board}
      team={team}
      // A part they do not play in is drawn as it is: marking nobody would only dim everybody.
      focus={focus && step.pools.some((p) => p.field.includes(focus)) ? focus : undefined}
      onFocus={setFocus}
      area={stageArea}
      tint={tint}
    />
  ) : null;
  const placesPanel = (
    <Places
      places={places}
      t={t}
      board={board}
      over={over}
      of={step && at < steps.length - 1 ? whole.name : undefined}
    />
  );

  return (
    <>
      <Back />
      <EventCard whole={whole} board={board} colour={colour} tint={tint}>
        {event && steps.length > 1 ? (
          <EventPath event={event} chosen={at} onChoose={choose} board={board} team={team} />
        ) : null}
      </EventCard>

      {event && offered.length > 2 ? (
        <Way event={event} ids={offered} id={focus} onPick={setFocus} board={board} />
      ) : null}
      {/* On a phone there is no column beside: what the viewer follows here leads the page. */}
      {wide ? null : yours}
      {layout.broad ? stage : null}

      <div key={t.id} className="bx-view bx-e-cols">
        <div>
          {t.teams?.length ? (
            <>
              <h2 className="bx-h2">
                Teams
                <small>{t.teams.length}</small>
              </h2>
              <TeamTable tournament={t} board={board} />
            </>
          ) : null}
          {layout.broad ? null : stage}
          <EventLists whole={whole} step={step} board={board} />
          {/* Under a bracket the main column is free for the places. */}
          {layout.broad && layout.places.under ? placesPanel : null}
          {layout.listed ? (
            <>
              <h2 className="bx-h2">
                {team ? "Teams" : "Players"}
                <small>{entrants.length}</small>
              </h2>
              <Field
                ids={entrants}
                board={board}
                event={event}
                places={places}
                t={t}
                status={over ? "completed" : whole.status}
                wide={wide}
              />
            </>
          ) : null}
        </div>
        <div>
          {wide ? yours : null}
          {!layout.broad && layout.places.beside ? placesPanel : null}
          <About whole={whole} atlas={atlas} noted={!!noteOf(step, team)} />
        </div>
      </div>

      <Source
        provenance={t.provenance}
        now={now}
        times={times}
        pending={whole.status === "live"}
        grid={board.grid}
      />
    </>
  );
}
