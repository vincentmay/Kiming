/**
 * Kiming's own data addresses at Cloudflare's edge (`functions/data/`): what is the same for
 * everyone is asked of its source there once and kept for all, instead of by every browser.
 *
 * The edge may not be there: the development server has none, and Cloudflare's free plan stops
 * answering there once the day's allowance is spent. Whoever asks here then asks the source
 * itself, as the app did before, and the edge is left alone for a while.
 */

import { earlyAnswer } from "./early";

/** Said on every answer of the edge's own (`functions/_edge.ts`). */
const EDGE = "X-Kiming-Edge";
/** How long the edge is left alone once it was not there. */
const REST = 10 * 60_000;

let restUntil = 0;

/**
 * The edge's answer at this address, or null when it has none to give: then the caller asks the
 * source itself. A "there is none" (404) from the source is an answer, and is returned.
 */
export async function askEdge(path: string): Promise<Response | null> {
  if (Date.now() < restUntil) return null;
  let response: Response;
  try {
    response = await (early(path) ??
      fetch(path, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(15_000),
      }));
  } catch {
    restUntil = Date.now() + REST;
    return null;
  }
  // Something else answered: the page of the app, or a server without the edge.
  if (!response.headers.has(EDGE)) {
    restUntil = Date.now() + REST;
    return null;
  }
  return response.ok || response.status === 404 ? response : null;
}

/** The answer the page asked for before the code arrived, with the same time limit. */
function early(path: string): Promise<Response> | null {
  const answer = earlyAnswer(path);
  if (!answer) return null;
  return Promise.race([
    answer,
    new Promise<never>((_, fail) =>
      setTimeout(() => fail(new Error("The edge did not answer in time.")), 15_000),
    ),
  ]);
}

/** The body of an answer, read as JSON, or null when it is not. */
export async function json<T>(response: Response | null): Promise<T | null> {
  if (!response?.ok) return null;
  return ((await response.json().catch(() => null)) as T | null) ?? null;
}
