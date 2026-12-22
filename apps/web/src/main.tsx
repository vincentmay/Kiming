import "@fontsource-variable/zalando-sans/wdth.css";
import { moveOf } from "./bearing/moves";
import "./bearing/bearing.css";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider, createRouter } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Backend } from "./lib/account";
import { reportError, watchErrors } from "./lib/errors";
import { convexQueryClient, worldQueryFn } from "./lib/backend";
import { routeTree } from "./routeTree.gen";

// With a backend, queries are subscriptions: Convex pushes every new result into the cache.
const queryClient = new QueryClient(
  convexQueryClient
    ? {
        defaultOptions: {
          queries: {
            queryKeyHashFn: convexQueryClient.hashFn(),
            queryFn: worldQueryFn(),
          },
        },
      }
    : undefined,
);
convexQueryClient?.connect(queryClient);

/** Whether the last move went to an address that only leads on to another. */
let passing = false;

const router = createRouter({
  routeTree,
  context: { queryClient },
  defaultPreload: "intent",
  scrollRestoration: true,
  // What breaks a page while it is drawn is caught by the page's frame, which says so; it is
  // also reported (lib/errors.ts).
  defaultOnCatch: (error) => reportError(error, "render"),
  // Going from page to page, the browser carries the old one out and the new one in (see the
  // end of kiming.css). A change within a page (another day, another stage) is not a move.
  defaultViewTransition: {
    types: ({ fromLocation, toLocation, pathChanged }) => {
      // `/rankings` has no page: it leads straight on to a game's, within the move that led to
      // it. A second move begun then would cut the first one off.
      const onward = passing;
      passing = toLocation.pathname === "/rankings";
      return pathChanged && fromLocation && !onward
        ? [moveOf(fromLocation.pathname, toLocation.pathname)]
        : false;
    },
  },
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

// A page left open across a release may ask for a piece of code that the release replaced.
// Vite says so with this event; the answer is to load the app afresh, a few times at most
// (see the page's own script, which does the same when its first piece of code is missing).
window.addEventListener("vite:preloadError", () => window.bearingAgain?.());
watchErrors();

// Where the viewer's clock has twelve hours a time is longer ("10:00 PM"): the styles know it.
if (new Intl.DateTimeFormat(undefined, { hour: "numeric" }).resolvedOptions().hour12)
  document.documentElement.dataset.h12 = "";

createRoot(document.getElementById("app")!).render(
  <StrictMode>
    <Backend navigate={(href, replace) => void router.navigate({ href, replace })}>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </Backend>
  </StrictMode>,
);
