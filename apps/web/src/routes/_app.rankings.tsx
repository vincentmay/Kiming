import { Navigate, createFileRoute, redirect } from "@tanstack/react-router";
import { useFirstRanking } from "~/screens/ranking/ranking";

/** The Rankings tab, on the viewer's first game; each game's table is an address of its own. */
export const Route = createFileRoute("/_app/rankings")({
  validateSearch: (search: Record<string, unknown>): { game?: string } =>
    typeof search.game === "string" && search.game ? { game: search.game } : {},
  // An address from before a game's rankings were one page: `/rankings?game=cs2`.
  beforeLoad: ({ search }) => {
    if (search.game)
      throw redirect({
        to: "/ranking/$discipline",
        params: { discipline: search.game },
        replace: true,
      });
  },
  component: function RankingsRoute() {
    // The game's own address in place of this one: Back from the next game then leads to this game.
    return (
      <Navigate
        to="/ranking/$discipline"
        params={{ discipline: useFirstRanking() ?? "cs2" }}
        replace
      />
    );
  },
});
