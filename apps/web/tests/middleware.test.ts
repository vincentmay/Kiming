import { afterEach, beforeEach, describe, expect, test, vi } from "vite-plus/test";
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

// ---- The page a reader without scripts is given ----

/** What the rewriting of one answer did, by what it was done to. */
interface Done {
  set: Record<string, string>;
  inner: Record<string, string>;
  appended: Record<string, string>;
  after: Record<string, string>;
}

/**
 * Cloudflare's rewriter, as far as the middleware uses it: every handler is called once with
 * an element that notes what is done to it, and the answer goes through as it is.
 */
function fakeRewriter(done: Done) {
  return class {
    private handlers: [string, { element(el: unknown): void }][] = [];
    on(selector: string, handler: { element(el: unknown): void }) {
      this.handlers.push([selector, handler]);
      return this;
    }
    transform(response: Response) {
      for (const [selector, handler] of this.handlers)
        handler.element({
          setAttribute: (_: string, value: string) => (done.set[selector] = value),
          setInnerContent: (value: string) => (done.inner[selector] = value),
          append: (value: string) =>
            (done.appended[selector] = (done.appended[selector] ?? "") + value),
          after: (value: string) => (done.after[selector] = value),
        });
      return response;
    }
  };
}

const HOME = "https://kiming.vincentmay.com";
const pageFile = () =>
  new Response("<html></html>", {
    headers: { "Content-Type": "text/html; charset=utf-8", ETag: '"file"' },
  });
const backend = (body: unknown, status = 200, keep = 600) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "X-Kiming-Seo": "1", "Cache-Control": `public, max-age=${keep}` },
  });
const written = {
  page: {
    path: "/team/t1",
    title: "T1 – LoL team · Kiming",
    description: "T1: matches.",
    noindex: false,
    html: "<article><h1>T1</h1></article>",
    data: [{ "@type": "SportsTeam", name: "T1 </script>" }],
  },
  share: { title: "T1 · League of Legends", description: "T1, in your time.", image: "i.jpg" },
};

describe("a page", () => {
  let done: Done;
  const asked: Request[] = [];
  const open = (path: string, init?: RequestInit) =>
    onRequest({
      request: new Request(path, init),
      next: async (input?: Request) => {
        if (input) asked.push(input);
        return pageFile();
      },
    });

  beforeEach(() => {
    done = { set: {}, inner: {}, appended: {}, after: {} };
    asked.length = 0;
    vi.stubGlobal("HTMLRewriter", fakeRewriter(done));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test("is given its title, its one address, its data and its facts written out", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      urls.push(url);
      return backend(written);
    });
    const answer = await open(`${HOME}/team/t1/?utm=x`, { headers: { "If-None-Match": '"file"' } });
    expect(answer.status).toBe(200);
    expect(urls[0]).toContain("/seo?path=%2Fteam%2Ft1&origin=https%3A%2F%2Fkiming.vincentmay.com");
    expect(urls[0]).toContain("&share=team%2Ft1");
    expect(done.inner.title).toBe("T1 – LoL team · Kiming");
    expect(done.set['meta[name="description"]']).toBe("T1: matches.");
    // A preview shows the card's words, the page its own.
    expect(done.set['meta[property="og:title"]']).toBe("T1 · League of Legends");
    expect(done.set['meta[property="og:image"]']).toBe("i.jpg");
    expect(done.appended.head).toContain(`<link rel="canonical" href="${HOME}/team/t1" />`);
    expect(done.appended.head).not.toContain("noindex");
    // What is written into a script cannot end it.
    expect(done.appended.head).toContain("T1 \\u003c/script>");
    expect(done.after["#app"]).toContain("<h1>T1</h1>");
    // The file's "unchanged" would be wrong for a page whose words change: it is asked for
    // whole and answered without the file's fingerprint.
    expect(asked[0]!.headers.has("If-None-Match")).toBe(false);
    expect(answer.headers.has("ETag")).toBe(false);
    expect(answer.headers.has("X-Robots-Tag")).toBe(false);
  });

  test("of a game in the chess archive is left as it is, and the backend is not asked", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      urls.push(url);
      return backend(written);
    });
    const answer = await open(`${HOME}/game/6YHujJlJ`);
    expect(answer.status).toBe(200);
    expect(urls).toEqual([]);
    expect(done.appended).toEqual({});
    expect(answer.headers.has("X-Robots-Tag")).toBe(false);
    // A copy of the site is still kept out of search engines.
    const copy = await open("https://bearing-1ev.pages.dev/game/6YHujJlJ");
    expect(copy.headers.get("X-Robots-Tag")).toBe("noindex");
    expect(urls).toEqual([]);
    // An address no game has is still the backend's to judge.
    await open(`${HOME}/game/x`);
    expect(urls).toHaveLength(1);
  });

  test("that names nothing the store has is not found", async () => {
    vi.stubGlobal("fetch", async () => backend({ missing: true }, 404));
    const answer = await open(`${HOME}/team/nobody`);
    expect(answer.status).toBe(404);
    expect(done.appended.head).toContain("noindex");
    const head = await open(`${HOME}/team/nobody`, { method: "HEAD" });
    expect(head.status).toBe(404);
  });

  test("is left as it is where the backend's word is not its own", async () => {
    // A backend that does not know the address yet answers "not found" too, without the mark.
    vi.stubGlobal("fetch", async () => new Response("No such route", { status: 404 }));
    const answer = await open(`${HOME}/team/t1`);
    expect(answer.status).toBe(200);
    expect(done.appended).toEqual({});
    vi.stubGlobal("fetch", async () => {
      throw new Error("unreachable");
    });
    expect((await open(`${HOME}/team/t1`)).status).toBe(200);
  });

  test("with a card but nothing written out is titled by its card", async () => {
    vi.stubGlobal("fetch", async () => backend({ page: null, share: written.share }));
    await open(`${HOME}/org/vitality`);
    expect(done.inner.title).toBe("T1 · League of Legends · Kiming");
    expect(done.appended.head).not.toContain("canonical");
    expect(done.after["#app"]).toBeUndefined();
  });

  test("on another host than the site's is a copy, not to be found", async () => {
    vi.stubGlobal("fetch", async () => backend(written));
    const answer = await open("https://preview.bearing-1ev.pages.dev/team/t1");
    expect(answer.headers.get("X-Robots-Tag")).toBe("noindex");
    expect(done.appended.head).toContain("noindex");
    expect(done.appended.head).toContain(`href="${HOME}/team/t1"`);
  });

  test("opened in a browser is not kept waiting for the backend", async () => {
    let asked = 0;
    // A backend that never answers.
    vi.stubGlobal("fetch", () => {
      asked++;
      return new Promise<Response>(() => undefined);
    });
    const safari =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
    const browsers: Record<string, string>[] = [
      { "Sec-Fetch-Mode": "navigate", "User-Agent": safari },
      // An older browser does not say that a page is being opened; it still is one.
      { "User-Agent": safari.replace("18_0", "15_7").replace("18.0", "15.6") },
      // An app of a search company is a browser, whatever the company's crawler is called.
      { "Sec-Fetch-Mode": "navigate", "User-Agent": `${safari} DuckDuckGo/7` },
    ];
    for (const [i, headers] of browsers.entries()) {
      const answer = await open(`${HOME}/team/b${i}`, { headers });
      expect(answer.status).toBe(200);
      expect(done.appended).toEqual({});
    }
    expect(asked).toBe(browsers.length);
  });

  test("read by a program waits for the backend, whatever the program says it is", async () => {
    const agents = [
      "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
      "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
      "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
      "WhatsApp/2.23.20.0",
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36 Google-InspectionTool/1.0",
      "curl/8.4.0",
      "",
    ];
    for (const [i, agent] of agents.entries()) {
      done.inner = {};
      vi.stubGlobal("fetch", async () => backend(written));
      // Some say, as a browser does, that a page is being opened.
      await open(`${HOME}/team/p${i}`, {
        headers: { "User-Agent": agent, ...(i % 2 ? { "Sec-Fetch-Mode": "navigate" } : {}) },
      });
      expect(done.inner.title, agent).toBe("T1 – LoL team · Kiming");
    }
  });

  test("asked for twice at once is asked of the backend once", async () => {
    let asked = 0;
    let answer: (r: Response) => void = () => undefined;
    vi.stubGlobal("fetch", () => {
      asked++;
      return new Promise<Response>((resolve) => (answer = resolve));
    });
    const both = [open(`${HOME}/team/twice`), open(`${HOME}/team/twice`)];
    await new Promise((r) => setTimeout(r, 0));
    answer(backend(written));
    await Promise.all(both);
    expect(asked).toBe(1);
  });

  test("is given what was kept when the backend does not answer, but never an old 'not found'", async () => {
    // A place to keep answers, as Cloudflare gives one.
    const store = new Map<string, Response>();
    vi.stubGlobal("caches", {
      default: {
        match: async (key: Request) => store.get(key.url)?.clone(),
        put: async (key: Request, answer: Response) => void store.set(key.url, answer),
      },
    });
    const waiting: Promise<unknown>[] = [];
    const visit = (path: string) =>
      onRequest({
        request: new Request(path),
        next: async () => pageFile(),
        waitUntil: (work) => void waiting.push(work),
      });
    vi.useFakeTimers({ toFake: ["Date"] });

    vi.stubGlobal("fetch", async (url: string) =>
      url.includes("gone") ? backend({ missing: true }, 404) : backend(written),
    );
    expect((await visit(`${HOME}/team/gone`)).status).toBe(404);
    await visit(`${HOME}/team/t1`);
    await Promise.all(waiting);
    expect(store.size).toBe(2);

    // Later than either answer is fresh, and the backend cannot be reached.
    vi.setSystemTime(Date.now() + 60 * 60 * 1000);
    vi.stubGlobal("fetch", async () => {
      throw new Error("unreachable");
    });
    done.inner = {};
    done.appended = {};
    // The team may be there by now: nothing says it is not.
    expect((await visit(`${HOME}/team/gone`)).status).toBe(200);
    expect(done.appended).toEqual({});
    // What was written out before still stands.
    await visit(`${HOME}/team/t1`);
    expect(done.inner.title).toBe("T1 – LoL team · Kiming");
    vi.useRealTimers();
  });

  test("that is not the app's is passed on untouched", async () => {
    const fetched = vi.fn();
    vi.stubGlobal("fetch", fetched);
    const answer = await open(`${HOME}/static/app.js`);
    expect(await answer.text()).toBe("<html></html>");
    expect(fetched).not.toHaveBeenCalled();
  });
});
