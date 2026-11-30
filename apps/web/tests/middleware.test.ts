import { afterEach, describe, expect, test, vi } from "vite-plus/test";
import { onRequest, shareTarget } from "../functions/_middleware.js";

const at = (path: string) => shareTarget(new URL(`https://kiming.test${path}`));

describe("which card a page has", () => {
  test("a page is its path", () => {
    expect(at("/team/ps-team-126061")).toEqual({
      kind: "team",
      id: "ps-team-126061",
      canonical: "https://kiming.test/team/ps-team-126061",
    });
    expect(at("/player/ps-player-585/?utm_source=x")?.canonical).toBe(
      "https://kiming.test/player/ps-player-585",
    );
    expect(at("/org/vitality")?.kind).toBe("org");
    expect(at("/season/lol-lck-2026")?.kind).toBe("season");
    expect(at("/schedule")).toBeNull();
    expect(at("/team/a/b")).toBeNull();
  });

  test("a comparison is its two sides", () => {
    expect(at("/compare?a=ps-team-1&b=ps-team-2&x=1")).toEqual({
      kind: "compare",
      id: "ps-team-1~ps-team-2",
      canonical: "https://kiming.test/compare?a=ps-team-1&b=ps-team-2",
    });
    expect(at("/compare?a=vitality&b=liquid&k=org")?.id).toBe("org~vitality~liquid");
    expect(at("/compare?a=x")).toBeNull();
    expect(at("/compare?a=x&b=x")).toBeNull();
  });

  test("a ranking is its game, with the system or the group it opened on", () => {
    expect(at("/ranking/cs2")?.id).toBe("cs2");
    expect(at("/ranking/cs2?by=kiming")?.id).toBe("cs2~kiming");
    expect(at("/ranking/cs2?league=tier:a")).toEqual({
      kind: "ranking",
      id: "cs2~tier%3Aa",
      canonical: "https://kiming.test/ranking/cs2?league=tier:a",
    });
    expect(at("/ranking/cs2?by=nonsense&league=nonsense")?.id).toBe("cs2");
  });
});

describe("the picture", () => {
  afterEach(() => vi.unstubAllGlobals());

  test("is the backend's JPEG, at the new address and the old one", async () => {
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      asked.push(url);
      return new Response("jpeg", {
        headers: { "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=900" },
      });
    });
    for (const path of ["/og/team/t1.jpg?v=abc", "/og/team/t1.png?v=abc"]) {
      const answer = await onRequest({
        request: new Request(`https://kiming.test${path}`),
        next: async () => new Response("page"),
      });
      expect(answer.headers.get("Content-Type")).toBe("image/jpeg");
      expect(answer.headers.get("Cache-Control")).toBe("public, max-age=900");
    }
    expect(asked).toEqual([
      "https://gallant-raccoon-896.convex.site/share/team/t1.jpg?v=abc",
      "https://gallant-raccoon-896.convex.site/share/team/t1.jpg?v=abc",
    ]);
  });

  test("falls back to the site's own picture where the backend has none", async () => {
    vi.stubGlobal("fetch", async () => new Response("Not found", { status: 404 }));
    const answer = await onRequest({
      request: new Request("https://kiming.test/og/compare/a~b.jpg"),
      next: async () => new Response("page"),
    });
    expect(answer.status).toBe(302);
    expect(answer.headers.get("Location")).toBe("https://kiming.test/og.png");
  });
});
