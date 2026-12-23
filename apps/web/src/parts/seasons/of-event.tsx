import { Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { useMemo } from "react";
import type { Tournament } from "@bearing/domain";
import { carriedInto, seasonById, stepByRef, type StepRule } from "@bearing/domain/seasons";
import { useSeasonBook } from "~/data/seasons";
import { fact, Meta } from "~/ui/facts";
import { LeadChips } from "./who";

/**
 * Where an event sits in its season: the season's name, the step's place among the steps, and a
 * way to the season's page. Shown in the event's top card.
 */
export function SeasonOfEvent({ t, now }: { t: Tournament; now: number }) {
  const book = useSeasonBook();
  const mark = t.season;
  const season = mark && book ? seasonById(mark.id, book) : undefined;
  if (!season || !mark) return null;
  // An international event is shown in the season of the league that leads to it, where the
  // viewer came from one; otherwise in its own.
  const shown = season.steps.filter((s) => !s.hidden);
  // What more there is in it than this event: the international ones, by name.
  const abroad = shown.filter((s) => s.international && s.key !== mark.step).map((s) => s.name);
  // A season of this event alone has no page of its own once the event has begun (`soleEvent`).
  if (shown.length <= 2 && Date.parse(`${t.start}T00:00:00Z`) <= now) return null;
  return (
    <Link to="/season/$seasonId" params={{ seasonId: season.id }} className="bx-se-of">
      <span>
        {/* A league's one event of the year goes by the season's own name. */}
        <Meta
          wrap
          facts={[
            fact.lead(
              season.name.replace(" season", "") === t.name ? "The whole season" : season.name,
            ),
            abroad.length && abroad.length < 5
              ? `with ${new Intl.ListFormat("en-GB").format(abroad)}`
              : "",
          ]}
        />
      </span>
      <ChevronRight size={16} aria-hidden />
    </Link>
  );
}

/**
 * The step of a season an event's stage is, where the event is one: what its places lead to,
 * for its standings and over its brackets.
 */
export function useEventStep(
  t: Tournament | undefined,
): (stageId: string | undefined) => StepRule | undefined {
  const book = useSeasonBook();
  return (stageId) => {
    const mark = t?.season;
    if (!mark || !book) return undefined;
    const key = mark.stages?.find((s) => s.stage === stageId)?.step ?? mark.step;
    return stepByRef(`${mark.id}/${key}`, book)?.step;
  };
}

/** Which of an event's stages count on in another's table, as its season says. */
export function useCarried(t: Tournament | undefined) {
  const book = useSeasonBook();
  return useMemo(
    () => (t?.season && book ? carriedInto(t, seasonById(t.season.id, book)) : undefined),
    [t, book],
  );
}

/** The bands of an event's step as chips, over the drawing of the stage. */
export function EventLeads({ rule }: { rule: StepRule | undefined }) {
  if (!rule?.leads.length) return null;
  return <LeadChips step={{ rule }} />;
}
