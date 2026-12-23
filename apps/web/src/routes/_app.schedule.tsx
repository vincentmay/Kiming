import { createFileRoute } from "@tanstack/react-router";
import { Schedule } from "~/screens/schedule/schedule";

/** The schedule, at a day (`day=2026-12-03`) and narrowed to what the viewer follows
 * (`show=mine`), as a week of days or as a month (`view=month`). */
export const Route = createFileRoute("/_app/schedule")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { day?: string; show?: "mine"; view?: "month" } => ({
    ...(typeof search.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(search.day)
      ? { day: search.day }
      : {}),
    ...(search.show === "mine" ? { show: "mine" as const } : {}),
    ...(search.view === "month" ? { view: "month" as const } : {}),
  }),
  component: function ScheduleRoute() {
    const { day, show, view } = Route.useSearch();
    return <Schedule day={day} show={show} view={view} />;
  },
});
