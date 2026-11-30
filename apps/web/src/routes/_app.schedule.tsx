import { createFileRoute } from "@tanstack/react-router";
import { Schedule } from "../bearing/lists";

/** The schedule, at a day (`day=2026-12-03`) and narrowed to what the viewer follows (`show=mine`). */
export const Route = createFileRoute("/_app/schedule")({
  validateSearch: (search: Record<string, unknown>): { day?: string; show?: "mine" } => ({
    ...(typeof search.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(search.day)
      ? { day: search.day }
      : {}),
    ...(search.show === "mine" ? { show: "mine" as const } : {}),
  }),
  component: function ScheduleRoute() {
    const { day, show } = Route.useSearch();
    return <Schedule day={day} show={show} />;
  },
});
