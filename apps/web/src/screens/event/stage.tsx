import type { CSSProperties, RefObject } from "react";
import type { Lead, StepRule } from "@bearing/domain/seasons";
import { EventLeads } from "~/parts/seasons/of-event";
import { LeadsOfPlace } from "~/parts/stages/leads";
import { PoolDrawing } from "~/parts/stages/pool";
import { Meta } from "~/ui/facts";
import { useWide } from "~/ui/wide";
import type { Board } from "~/view/board";
import type { Step, Whole } from "./whole";

/** "Group Stage: A" under the heading "Group Stage" is "Group A". */
function groupName(name: string, step: string): string {
  const rest = name.startsWith(step) ? name.slice(step.length).replace(/^[\s:|–-]+/, "") : name;
  return rest && rest.length <= 2 ? `Group ${rest}` : rest || name;
}

/**
 * What a stage is called over its drawing. An event that is one table and one step of a season
 * goes by what the season calls it ("Rounds 1–2"), not what the source files its only stage
 * under ("Regular Season").
 */
function nameOf({ steps, sections }: Whole, step: Step, rule: StepRule | undefined): string {
  const [first] = step.pools;
  const single = steps.length === 1;
  if (single && rule && first?.shape === "table") return rule.name;
  // A stage its source calls "Rounds" or "Matches" is named for the way it is played.
  return /^(rounds|matches)$/i.test(step.name) || (sections.length > 0 && single)
    ? first?.kind || step.name
    : step.name;
}

/** A few words beside the name: how many play in it, and the way it is played. */
function howOf({ steps, entrants }: Whole, step: Step, team: boolean, noted: boolean): string[] {
  const hows = [...new Set(step.pools.map((p) => p.how))];
  const how =
    step.pools.length > 1
      ? [`${step.pools.length} groups`, hows.length === 1 ? (hows[0] ?? "") : ""]
      : [hows[0] ?? ""];
  const { size } = step;
  // In a team league the boards know only those who have played, the field everyone named: two
  // counts of the players on one page would not agree, so the rounds give none.
  const fewer = !team && !!size && size !== entrants.length && steps.length === 1;
  // How many play it is said on the stage's own pick, where there are several.
  const unsaid = fewer || steps.length > 1;
  // The source's own words over the drawing leave only the count to say. Everyone who set a
  // time is in the words under it; the list has the fastest of them only.
  if (noted)
    return size && !unsaid && step.pools[0]?.kind !== "Time attack"
      ? [`${size} ${team ? "teams" : "players"}`]
      : [];
  return unsaid ? how.map((x) => x.replace(/^\d+ (players|teams)(, )?/, "")) : how;
}

/** The source's own words on how it is played, where they say more than the drawing does. */
export const noteOf = (step: Step | undefined, team: boolean): string =>
  team ? "" : (step?.pools[0]?.stage.explainer ?? "");

/** The stage looked at, drawn in the shape it is played in, each of its groups beside the others. */
export function StageArea({
  whole,
  step,
  rule,
  board,
  team,
  focus,
  onFocus,
  area,
  tint,
}: {
  whole: Whole;
  step: Step;
  /** The step of a season it is: what its places lead to. */
  rule: StepRule | undefined;
  board: Board;
  /** Teams play it, not people. */
  team: boolean;
  /** The one followed through the event, where they play in this stage. */
  focus?: string;
  onFocus: (id: string | undefined) => void;
  area: RefObject<HTMLDivElement | null>;
  tint?: CSSProperties;
}) {
  const wide = useWide();
  const note = noteOf(step, team);
  const groups = step.pools.length > 1;
  const leadsAt = rule ? (place: number) => leadsOf(rule.leads, place) : null;
  const drawn = {
    board,
    focus,
    onFocus,
    last: step === whole.steps.at(-1),
    wide: wide && !groups,
  };
  return (
    <LeadsOfPlace.Provider key={step.key} value={leadsAt}>
      <div ref={area} className="bx-view bx-e-stagearea" style={tint}>
        <h2 className="bx-h2">
          {nameOf(whole, step, rule)}
          <small>
            <Meta facts={howOf(whole, step, team, !!note)} />
          </small>
        </h2>
        {note ? <p className="bx-e-note">{note}</p> : null}
        <EventLeads rule={rule} />
        {groups ? (
          <div className="bx-pools" data-shape={step.pools[0]?.shape}>
            {step.pools.map((pool) => (
              <section key={pool.key}>
                {pool.name ? (
                  <h3 className="bx-pool-h">{groupName(pool.name, step.name)}</h3>
                ) : null}
                <PoolDrawing pool={pool} {...drawn} />
              </section>
            ))}
          </div>
        ) : step.pools[0] ? (
          <PoolDrawing pool={step.pools[0]} {...drawn} />
        ) : null}
      </div>
    </LeadsOfPlace.Provider>
  );
}

/** What one place leads to, of a step's bands. */
const leadsOf = (leads: Lead[], place: number) =>
  leads.filter((lead) => place >= lead.from && place <= lead.to);
