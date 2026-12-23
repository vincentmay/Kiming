import "@fontsource-variable/zalando-sans/wdth.css";
import "../bearing/bearing.css";

import type { QueryClient } from "@tanstack/react-query";
import {
  Outlet,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
} from "@tanstack/react-router";
import { ShellProblem, ShellWaiting } from "../bearing/shell";
import { Suspense, lazy, useEffect, useState } from "react";
import { NoData } from "../bearing/links";
import { Moment } from "../bearing/sky";
import { Problem, Waiting } from "../bearing/ui";
import { loadWorld } from "../lib/world";

/** What a page shows, by the first part of its address, for saying what could not be loaded. */
const THINGS: Record<string, string> = {
  "": "what is live",
  schedule: "the schedule",
  rankings: "the rankings",
  ranking: "this ranking",
  eras: "this history",
  following: "what you follow",
  team: "this team",
  player: "this player",
  org: "this organisation",
  match: "this match",
  game: "this game",
  tournament: "this event",
  season: "this season",
  organizer: "this organiser",
  compare: "this comparison",
  watch: "the live scores",
  search: "search",
};

/** Pages that need none of Kiming's data: they stand even where it could not be loaded. */
const ALONE = {
  "/settings": lazy(async () => ({ default: (await import("../bearing/settings")).Settings })),
  "/privacy": lazy(async () => ({ default: (await import("../bearing/legal")).Privacy })),
  "/imprint": lazy(async () => ({ default: (await import("../bearing/legal")).Imprint })),
};

/** A page that needs none of Kiming's data, in the frame, while that data is missing. */
function StandsAlone({ path, find }: { path: keyof typeof ALONE; find: "waits" | "none" }) {
  const Alone = ALONE[path];
  return (
    <ShellProblem find={find}>
      <NoData value>
        <Suspense fallback={<Waiting at={path.slice(1)} />}>
          <Alone />
        </Suspense>
      </NoData>
    </ShellProblem>
  );
}

const standsAlone = (path: string): path is keyof typeof ALONE => path in ALONE;

/** While the data is on its way. A page that needs none of it does not wait long for it. */
function Pending() {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 1500);
    return () => clearTimeout(timer);
  }, []);
  return slow && standsAlone(path) ? <StandsAlone path={path} find="waits" /> : <ShellWaiting />;
}

/** When the viewer last pressed "Try again": the answer may be a page of this kind once more. */
let tried = 0;

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  loader: ({ context }) => loadWorld(context.queryClient),
  // The world is loaded when the app opens and kept current by the store from then on; no
  // move between pages is a reason to load it again.
  staleTime: Infinity,
  // The frame is there from the first moment; a page on its way arrives into it.
  pendingMs: 0,
  pendingMinMs: 0,
  pendingComponent: Pending,
  errorComponent: function RootError({ error }) {
    const router = useRouter();
    const path = useRouterState({ select: (s) => s.location.pathname });
    // A press that fails again at once would look as if it had done nothing: it says that it tried,
    // and leaves the focus on the button it was on.
    const [again] = useState(() => Date.now() - tried < 30_000);
    const offline = typeof navigator !== "undefined" && !navigator.onLine;
    // A failed fetch is said as one; anything else broke on the page itself, and is not blamed
    // on the network.
    const network =
      offline || /fetch|network|timed? ?out|in time|answer|connection|load/i.test(String(error));
    if (network && !offline && standsAlone(path)) return <StandsAlone path={path} find="none" />;
    const what = THINGS[path.split("/")[1] ?? ""] ?? "Kiming's data";
    return (
      <ShellProblem find="none">
        <Moment
          alert
          className="bx-problem"
          title={
            offline
              ? "You're offline."
              : network
                ? `Couldn't load ${what}.`
                : "Something went wrong on this page."
          }
          action={
            <button
              type="button"
              className="bx-ghost"
              ref={(button) => {
                if (again) button?.focus({ preventScroll: true });
              }}
              onClick={() => {
                tried = Date.now();
                void router.invalidate();
              }}
            >
              Try again
            </button>
          }
        >
          {offline
            ? "It comes back as soon as the connection does."
            : network
              ? again
                ? "Tried again just now: Kiming's server still does not answer."
                : "Kiming's server did not answer."
              : "Trying again often helps. Other pages still work."}
        </Moment>
      </ShellProblem>
    );
  },
  component: () => <Outlet />,
  notFoundComponent: () => (
    <ShellProblem>
      <Problem title="Past the horizon.">
        This page does not exist. Search finds a team, a player or an event.
      </Problem>
    </ShellProblem>
  ),
});
