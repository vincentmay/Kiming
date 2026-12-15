import { ConvexQueryClient } from "@convex-dev/react-query";
import type { QueryFunction } from "@tanstack/react-query";
import type { ConvexHttpClient } from "convex/browser";
import { ConvexReactClient } from "convex/react";
import { EarlySocket } from "./early";
import type { FunctionReference } from "convex/server";
import type { Value } from "convex/values";

/**
 * Where the app gets its data. With a Convex address configured it reads Bearing's own store,
 * live. Without one it runs entirely in the browser on the sample world, which is also how
 * the screenshot checks run it.
 *
 * Both values come from the environment at build time; see .env.example. Neither is a secret:
 * they are addresses and a publishable key, and end up in the page either way.
 */
const url: string | undefined = import.meta.env.VITE_CONVEX_URL;

/** In development, `localStorage["bearing.source"] = "local"` keeps the app off the backend. */
function local(): boolean {
  try {
    return import.meta.env.DEV && localStorage.getItem("bearing.source") === "local";
  } catch {
    return false;
  }
}

const on = url && !local() ? url : null;

/** The connection an account lives on: it waits for sign-in to be settled before it speaks. */
export const convex = on ? new ConvexReactClient(on) : null;

/**
 * The connection the world is read on. The world is the same for everyone, so it has no need
 * to know who is asking, and a connection that does not wait for sign-in starts reading the
 * moment the page does, about half a second sooner. It takes the connection the page opened
 * before the code arrived (see early.ts), which is open by the time it is wanted.
 */
export const reader = on ? new ConvexReactClient(on, { webSocketConstructor: EarlySocket }) : null;
export const convexQueryClient = reader ? new ConvexQueryClient(reader) : null;

/**
 * How long the live connection is given to come up, counted once from when the page began:
 * a question asked later waits only for what is left of it. Each question waiting the whole
 * time again had a page that asks in waves (the world, then each game's ratings) complete
 * only after ten seconds and more, past the moment a search engine takes its picture.
 */
const SOCKET_WAIT = 2000;
const SOCKET_BY = performance.now() + SOCKET_WAIT;

let overHttp: Promise<ConvexHttpClient> | undefined;

/**
 * How the world's questions are asked: over the live connection, which also keeps every answer
 * current from then on.
 *
 * That connection is a WebSocket, and not every reader has one: some networks let none
 * through, and a search engine that draws the page as a browser would (Google's) opens none.
 * Such a reader used to wait for ever and was shown nothing but "Loading". So where the
 * connection has never come up after a moment, the question is asked once over plain HTTP
 * instead. The answer then stands as it is until the page is loaded again, or until the
 * connection does come up and puts its own in place. Once it has been up, a question waits
 * for it as before: a break is mended by the connection itself.
 */
export function worldQueryFn(): QueryFunction {
  const client = reader!;
  const live = convexQueryClient!.queryFn();
  return async (context) => {
    const asked = live(context);
    const [kind, name, args] = context.queryKey;
    if (kind !== "convexQuery" || client.connectionState().hasEverConnected) return asked;
    const waited = await Promise.race([
      asked.then((answer) => ({ answer })),
      new Promise<null>((done) =>
        setTimeout(() => done(null), Math.max(0, SOCKET_BY - performance.now())),
      ),
    ]);
    if (waited) return waited.answer;
    if (client.connectionState().hasEverConnected) return asked;
    try {
      overHttp ??= import("convex/browser").then((m) => new m.ConvexHttpClient(on!));
      return await (
        await overHttp
      ).query(name as FunctionReference<"query">, args as Record<string, Value>);
    } catch {
      // No way through at all: the page waits for the connection, and says so if none comes.
      return asked;
    }
  };
}

/** Which store this copy of the app reads; what is kept in the browser is kept per store. */
export const storeName = on ?? "sample";

/**
 * Where the backend answers plain addresses (the calendars, see `convex/http.ts`): its own
 * value where one is configured, or else the Convex address with `.convex.site` for
 * `.convex.cloud`, which is where Convex puts it. Null without a backend.
 */
function siteOf(cloud: string | null): string | null {
  if (!cloud) return null;
  const set: string | undefined = import.meta.env.VITE_CONVEX_SITE_URL;
  if (set) return set.replace(/\/+$/, "");
  const url = new URL(cloud);
  if (!url.hostname.endsWith(".convex.cloud")) return null;
  url.hostname = url.hostname.replace(/\.convex\.cloud$/, ".convex.site");
  return url.origin;
}
export const siteUrl = siteOf(on);

/** Clerk's publishable key. Accounts are on only when there is a backend to keep follows in. */
const key: string | undefined = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;
export const clerkKey = convex && key ? key : null;

/**
 * A list of ids cut into parts of at most `size`, duplicates dropped and the order kept: for a
 * query that takes only so many at once, asked once per part. The first parts stay the same as
 * the list grows at its end, so that their answers are reused.
 */
export function inParts(ids: readonly string[], size: number): string[][] {
  const unique = [...new Set(ids)];
  const out: string[][] = [];
  for (let i = 0; i < unique.length; i += size) out.push(unique.slice(i, i + size).sort());
  return out;
}
