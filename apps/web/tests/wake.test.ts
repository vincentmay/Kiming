import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, test, vi } from "vite-plus/test";

/**
 * A page load asks the store to wake the sample only when the store holds the sample. On real
 * data the call does nothing and still counts against the plan: a scraper loading a page a
 * second made it a third of all of production's calls (8 Dec 2026).
 */

const SITE = "https://store.example.convex.site";
const mutation = vi.fn(async () => null);
let clock: { pinned: string; since: number } | null = null;
let kept: unknown = null;
/** For how many readings the store reads as empty, as while it is being loaded. */
let empty = 0;

vi.mock("../src/data/backend.js", () => ({
  reader: { mutation },
  convex: null,
  convexQueryClient: null,
  siteUrl: SITE,
  storeName: "test",
  clerkKey: null,
  worldQueryFn: () => async () => [],
}));
vi.mock("../src/data/edge.js", () => ({
  askEdge: async () => new Response("{}", { headers: { "X-Store": SITE, "X-Age": "0" } }),
  json: async () => ({
    frame: {
      ready: empty-- <= 0,
      clock,
      disciplines: [],
      organizations: [],
      rankings: [],
      tournaments: [],
      competitors: [],
      stints: [],
    },
    settled: [],
  }),
}));
vi.mock("../src/data/snapshot.js", () => ({
  readSnapshot: async () => kept,
  writeSnapshot: async () => undefined,
}));

/** A fresh copy of the world module (it keeps what it loaded for the life of the page). */
async function loadOnce() {
  vi.resetModules();
  // By a name the type checker does not follow: the tests are checked without JSX, and the
  // world module is a .tsx file.
  const world = "../src/data/world/load.js";
  const { loadWorld } = (await import(/* @vite-ignore */ world)) as {
    loadWorld: (client: QueryClient) => Promise<void>;
  };
  // The live part is read through Convex's own query client in the app; here it is empty.
  const client = new QueryClient({ defaultOptions: { queries: { queryFn: async () => [] } } });
  await loadWorld(client);
  // The wake is sent without waiting for it; let it go out.
  await new Promise((done) => setTimeout(done, 0));
}

function woke() {
  return mutation.mock.calls.length;
}

beforeEach(() => {
  mutation.mockClear();
  clock = null;
  kept = null;
  empty = 0;
  const events = { addEventListener: () => undefined, removeEventListener: () => undefined };
  vi.stubGlobal("document", { ...events, hidden: false });
  vi.stubGlobal("window", events);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("a page load", () => {
  test("on real data does not wake the sample", async () => {
    await loadOnce();
    expect(woke()).toBe(0);
  });

  test("on real data that is being loaded asks the store to go on, once", async () => {
    // A load that got stuck is begun again by the wake, whatever the store is loading.
    empty = 3;
    await loadOnce();
    expect(woke()).toBe(1);
  });

  test("on a sample being loaded asks it to go on, and sets it going once it stands", async () => {
    empty = 3;
    clock = { pinned: "2026-11-15T18:40:00Z", since: Date.now() };
    await loadOnce();
    expect(woke()).toBe(2);
  });

  test("on the sample wakes it", async () => {
    clock = { pinned: "2026-11-15T18:40:00Z", since: Date.now() };
    await loadOnce();
    expect(woke()).toBe(1);
  });

  test("drawn from what was kept wakes the sample only if what was kept is the sample", async () => {
    const snapshot = (pinned: typeof clock) => ({
      snapshot: {
        frame: {
          ready: true,
          clock: pinned,
          disciplines: [],
          organizations: [],
          rankings: [],
          tournaments: [],
          competitors: [],
          stints: [],
        },
        settled: [],
        asOf: Date.now(),
      },
      live: [],
      liveAsOf: Date.now(),
      recent: [],
      recentAsOf: Date.now(),
    });
    kept = snapshot(null);
    await loadOnce();
    expect(woke()).toBe(0);

    kept = snapshot({ pinned: "2026-11-15T18:40:00Z", since: Date.now() });
    await loadOnce();
    expect(woke()).toBe(1);
  });
});
