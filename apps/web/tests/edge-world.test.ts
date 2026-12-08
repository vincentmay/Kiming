import { afterEach, beforeEach, describe, expect, test, vi } from "vite-plus/test";
import { onRequestGet } from "../functions/data/world.json.js";

/**
 * The edge's snapshot (`functions/data/world.json.ts`): a person asking tells the backend that
 * someone is looking, once in five minutes from each location; a program is given the last
 * snapshot the location holds, and never has the backend put one together while there is one.
 */

const STORE = "https://gallant-raccoon-896.convex.site";
const PERSON =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36";
const SEARCH =
  "Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";

let asked: string[] = [];
let pending: Promise<unknown>[] = [];

/** Cloudflare's cache at one location, as far as it is used here. */
function location() {
  const held = new Map<string, Response>();
  return {
    async match(request: Request) {
      return held.get(request.url)?.clone();
    },
    async put(request: Request, response: Response) {
      held.set(request.url, response);
    },
  };
}

async function ask(agent: string) {
  const response = await onRequestGet({
    request: new Request("https://kiming.vincentmay.com/data/world.json?b=1", {
      headers: { "User-Agent": agent },
    }),
    env: {},
    params: {},
    waitUntil: (promise) => pending.push(promise),
  });
  await Promise.all(pending);
  pending = [];
  return response;
}

beforeEach(() => {
  asked = [];
  vi.useFakeTimers();
  vi.setSystemTime(Date.parse("2026-12-08T20:01:00Z"));
  vi.stubGlobal("caches", { default: location() });
  vi.stubGlobal("fetch", async (url: string) => {
    asked.push(url.replace(STORE, ""));
    if (url.endsWith("/here")) return new Response(null, { status: 204 });
    return new Response(JSON.stringify({ frame: {}, settled: [] }), {
      headers: { "X-Generated-At": String(Date.now()) },
    });
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the edge's snapshot", () => {
  test("a person asking says someone is looking, once in five minutes", async () => {
    expect((await ask(PERSON)).status).toBe(200);
    await ask(PERSON);
    expect(asked).toEqual(["/world.json", "/here"]);
    vi.setSystemTime(Date.parse("2026-12-08T20:06:00Z"));
    await ask(PERSON);
    expect(asked).toEqual(["/world.json", "/here", "/world.json", "/here"]);
  });

  test("a search engine says nothing, and is given the last snapshot, up to an hour old", async () => {
    await ask(SEARCH);
    expect(asked).toEqual(["/world.json"]);
    vi.setSystemTime(Date.parse("2026-12-08T20:46:00Z"));
    const later = await ask(SEARCH);
    expect(later.status).toBe(200);
    expect(asked).toEqual(["/world.json"]);
    // A person in the same minutes is given the snapshot of now.
    await ask(PERSON);
    expect(asked).toEqual(["/world.json", "/world.json", "/here"]);
  });
});
