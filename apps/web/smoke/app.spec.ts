import { type Page, expect, test } from "@playwright/test";

/**
 * Every kind of page opens, stands, says nothing wrong in the console and fits the screen
 * sideways; the tab bar goes where it says. Run on the sample world, which the browser builds
 * itself, so nothing here needs a backend.
 *
 * The sample is fixed: built from its own instant, and played forward with draws seeded by the
 * time. The browser's clock is held still, so that every run sees the same world at the same
 * moment, and nothing depends on when or how fast the checks run.
 */

/** The instant the sample world is drawn at (`SAMPLE_NOW` in the domain's sample/kit.ts). */
const AT = new Date("2026-11-15T18:40:00Z");

const PAGES = [
  ["Live", "/"],
  ["Schedule", "/schedule"],
  ["Rankings", "/rankings"],
  ["Following", "/following"],
  ["a team", "/team/cs2-vitality"],
  ["a player", "/player/cs2-zywoo"],
  ["a match", "/match/cs2-copenhagen-masters-2026-swiss-r1-m1"],
  ["an event", "/tournament/cs2-copenhagen-masters-2026"],
  ["a game's ranking", "/ranking/cs2"],
  // A game PandaScore gives only the map winners of, and one OpenDota fills in.
  ["a Valorant team", "/team/val-fnatic"],
  ["a Dota 2 match", "/match/dota2-slam-sample-2026-qf2"],
  ["a comparison", "/compare?a=cs2-vitality&b=cs2-mouz"],
  ["the multi-view", "/watch"],
  ["an event's multi-view", "/watch?e=chess-fall-classic-2026"],
  ["a match in the multi-view's focus", "/watch?f=cs2-copenhagen-masters-2026-po-sf2"],
  ["the settings", "/settings"],
  ["the privacy policy", "/privacy"],
  ["the imprint", "/imprint"],
] as const;

/** A transparent pixel: what every picture from elsewhere is answered with. */
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

/** What went wrong while the page was open: errors thrown, and errors said in the console. */
async function open(page: Page): Promise<string[]> {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(`thrown: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(`console: ${message.text()}`);
  });
  await page.clock.setFixedTime(AT);
  // Pictures and streams come from other sites; the checks do not depend on those being there.
  await page.route(
    (url) => url.hostname !== "localhost",
    (route) =>
      route.request().resourceType() === "image"
        ? route.fulfill({
            contentType: "image/png",
            body: PIXEL,
            headers: { "Access-Control-Allow-Origin": "*" },
          })
        : route.fulfill({ status: 204 }),
  );
  return problems;
}

/** The page has stood up: its frame, its own content, and no loading shape or failure left. */
async function standing(page: Page) {
  // Only the page that stands is `#main`; the frame around the loading shape has none.
  await expect(page.locator("#main")).toBeVisible();
  await expect(page.locator("#main")).not.toBeEmpty();
  await expect(page.locator(".bx-wt")).toHaveCount(0);
  await expect(page.locator(".bx-problem")).toHaveCount(0);
}

async function sideways(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
}

for (const [name, path] of PAGES) {
  test(`${name} opens and fits`, async ({ page }) => {
    const problems = await open(page);
    await page.goto(path);
    await standing(page);
    // A moment for what is drawn after the page stands (pictures, the sky in the cards).
    await page.waitForLoadState("networkidle");
    expect(await sideways(page), "the page scrolls sideways").toBeLessThanOrEqual(1);
    expect(problems).toEqual([]);
  });
}

test("the tab bar goes to each tab", async ({ page }) => {
  const problems = await open(page);
  await page.goto("/");
  await standing(page);
  const tabs = page.getByRole("navigation", { name: "Main" });
  for (const [label, path] of [
    ["Schedule", "/schedule"],
    // The tab has no page of its own: it opens a game's table, the first game's at first.
    ["Rankings", "/ranking/cs2"],
    ["Following", "/following"],
    ["Live", "/"],
  ] as const) {
    const tab = tabs.getByRole("link", { name: new RegExp(`^${label}`) });
    await tab.click();
    await expect(page).toHaveURL(path);
    await expect(tab).toHaveAttribute("aria-current", "page");
    await standing(page);
  }
  expect(problems).toEqual([]);
});

test("a match still to come goes into a calendar once, without an account", async ({ page }) => {
  const problems = await open(page);
  // Scheduled for the morning after the sample's instant.
  await page.goto("/match/lol-sample-lck-rounds-1-2-2026-r15-m3");
  await standing(page);
  await page.getByRole("button", { name: "Add to calendar" }).click();
  const google = page.getByRole("menuitem", { name: "Google Calendar" });
  await expect(google).toHaveAttribute(
    "href",
    /calendar\.google\.com\/calendar\/render\?action=TEMPLATE/,
  );
  // Without a backend the file is written in the browser.
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("menuitem", { name: "Apple Calendar or Outlook" }).click(),
  ]);
  const text = await (await download.createReadStream()).toArray();
  const ics = Buffer.concat(text).toString("utf8");
  expect(ics).toContain("BEGIN:VEVENT");
  expect(ics).toMatch(/SUMMARY:.+ vs .+/);
  expect(ics).toContain("TRIGGER:-PT15M");
  expect(problems).toEqual([]);
});

test("without a backend there is no calendar to subscribe to", async ({ page }) => {
  const problems = await open(page);
  await page.goto("/schedule");
  await standing(page);
  await expect(page.getByRole("button", { name: "Subscribe" })).toHaveCount(0);
  expect(problems).toEqual([]);
});

test("the multi-view: in from Live, a game in focus and back, one taken off", async ({ page }) => {
  const problems = await open(page);
  await page.goto("/");
  await standing(page);
  await page.getByRole("link", { name: "Multi-view" }).first().click();
  await expect(page).toHaveURL("/watch");
  await standing(page);
  const tiles = page.locator(".wv-wall .wv-tile");
  await expect(tiles.first()).toBeVisible();
  const all = await tiles.count();
  await page
    .getByRole("button", { name: /^Focus / })
    .first()
    .click();
  await expect(page).toHaveURL(/[?&]f=/);
  await expect(page.locator(".wv-focus")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL("/watch");
  await expect(page.locator(".wv-wall")).toBeVisible();
  await page
    .locator(".wv-wall")
    .getByRole("button", { name: /^Hide / })
    .first()
    .click();
  await expect(page).toHaveURL(/[?&]x=/);
  await expect(tiles).toHaveCount(all - 1);
  expect(await sideways(page), "the page scrolls sideways").toBeLessThanOrEqual(1);
  expect(problems).toEqual([]);
});

test("a page further in leads back to its tab", async ({ page }) => {
  const problems = await open(page);
  await page.goto("/team/cs2-vitality");
  await standing(page);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: /^Live/ }).click();
  await expect(page).toHaveURL("/");
  await standing(page);
  expect(problems).toEqual([]);
});

test("the settings lead to the privacy policy and the imprint, and back", async ({ page }) => {
  const problems = await open(page);
  await page.goto("/settings");
  await standing(page);
  const legal = page.getByRole("navigation", { name: "Legal" });
  await legal.getByRole("link", { name: "Privacy policy" }).click();
  await expect(page).toHaveURL("/privacy");
  await expect(page.getByRole("heading", { level: 1, name: "Privacy policy" })).toBeVisible();
  await page.getByRole("link", { name: "imprint" }).first().click();
  await expect(page).toHaveURL("/imprint");
  await expect(page.getByRole("heading", { level: 1, name: "Imprint" })).toBeVisible();
  // The way back: at the top of the page, or in the top bar on a phone.
  await page.locator(".bx-back:visible").first().click();
  await expect(page).toHaveURL("/privacy");
  expect(problems).toEqual([]);
});

/** A small archive of chess games, as the history host serves it (`@bearing/domain/chess-history`). */
function archive(path: string): unknown {
  const attribution = {
    by: "Lichess broadcasts",
    url: "https://database.lichess.org/#broadcasts",
    license: "CC BY-SA 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
    changes: "",
  };
  const player = { id: "name-doe-johnathan", name: "Doe, Johnathan", unresolved: true };
  const list = {
    player,
    o: [["fide-1503014", "Carlsen, Magnus", "GM"]],
    e: ["Test Open 2026"],
    r: [["round001", "1", "aaaaaaaaaaaa", 0]],
    op: ["Sicilian Defense: Najdorf Variation", "Ruy Lopez: Berlin Defense"],
    g: [
      ["game0002", "2026-10-02", 1, 0, "d", "C67", 6, 0, 2100, 2830, 1, "s"],
      ["game0001", "2026-10-01", 0, 0, "l", "B90", 4, 0, 2100, 2830, 0, "s"],
    ],
  };
  const manifest = (kind: string, count: number) => ({
    v: 1,
    kind,
    source: "lichess-broadcast",
    built: "2026-11-30T00:00:00Z",
    games: 2,
    players: 2,
    from: "2026-10",
    to: "2026-10",
    hashes: Array.from({ length: count }, () => "000000000000"),
    attribution,
  });
  const header = (moves: number, result: string) => [
    "2026-10-01",
    "name-doe-johnathan",
    "Doe, Johnathan",
    "",
    2100,
    "fide-1503014",
    "Carlsen, Magnus",
    "GM",
    2830,
    result,
    "B90",
    "Sicilian Defense: Najdorf Variation",
    0,
    "1",
    "round001",
    "aaaaaaaaaaaa",
    moves,
    "s",
  ];
  // Position indexes built against other games than these: the app reads neither.
  const positions = {
    v: 1,
    kind: "positions",
    build: "000000000000",
    built: "2026-11-30T00:00:00Z",
    shards: 4096,
    maxPly: 60,
    games: 2,
    blocks: "stale",
  };
  // Wikidata's people beside the games: Carlsen's card, with his picture.
  if (path.endsWith("/wikidata-people/v1/people.json"))
    return { ...manifest("people", 256), people: 1 };
  if (path.includes("/wikidata-people/v1/q/"))
    return {
      v: 1,
      shard: 0,
      people: {
        "fide-1503014": {
          q: "Q106807",
          name: "Magnus Carlsen",
          family: "Carlsen",
          fide: 1503014,
          born: 1990,
          country: "NO",
          title: "GM",
          picture: "1/1a/Magnus_Carlsen_in_2025.jpg/250px-Magnus_Carlsen_in_2025.jpg",
          credit: "Miroslav.vajdic, CC BY 4.0, Wikimedia Commons",
        },
      },
      attribution,
    };
  // Lumbra's Gigabase, under its own root: one older game of Doe's, known by the year alone.
  if (path.includes("/lumbra/v1/")) {
    const lumbra = {
      by: "Lumbra's Gigabase",
      creator: "Michael Jansen",
      url: "https://lumbrasgigabase.com/en/",
      license: "CC BY-NC 4.0",
      licenseUrl: "https://creativecommons.org/licenses/by-nc/4.0/",
      changes: "",
    };
    if (path.endsWith("/players.json"))
      return { ...manifest("players", 4096), source: "lumbra", attribution: lumbra };
    if (path.endsWith("/games.json"))
      return { ...manifest("games", 4096), source: "lumbra", attribution: lumbra };
    if (path.endsWith("/positions.json")) return positions;
    if (path.includes("/d/"))
      return {
        v: 1,
        shard: 0,
        players: {
          [player.id]: {
            n: 1,
            name: player.name,
            unresolved: true,
            games: {
              player,
              o: [["", "Roe, Richard", ""]],
              e: ["Hastings"],
              r: [["1985-0", "3", "dddddddddddd", 0]],
              op: [],
              g: [["L00000000001", "1985", 0, 0, "w", "C00", 40, 0, 0, 0, -1, "s"]],
            },
          },
        },
      };
    return undefined;
  }
  if (path.endsWith("/positions.json")) return positions;
  if (path.endsWith("/players.json")) return manifest("players", 2048);
  if (path.endsWith("/games.json")) return manifest("games", 4096);
  if (path.includes("/d/"))
    return {
      v: 1,
      shard: 0,
      players: { [player.id]: { n: 2, name: player.name, unresolved: true, games: list } },
    };
  if (path.includes("/h/"))
    return {
      v: 1,
      block: 0,
      e: ["Test Open 2026"],
      g: { game0001: header(4, "0-1"), game0002: header(6, "1/2-1/2") },
      attribution,
    };
  if (path.includes("/r/"))
    return {
      v: 1,
      round: "round001",
      name: "1",
      event: "Test Open 2026",
      url: "https://lichess.org/broadcast/test-open/round-1/round001",
      g: [
        [
          "game0001",
          player.id,
          "fide-1503014",
          "0-1",
          "e4 c5 Nf3 d6",
          [5400, 5390, 5380, 5370],
          null,
        ],
        ["game0002", "fide-1503014", player.id, "1/2-1/2", "e4 e5 Nf3 Nc6 Bb5 Nf6", null, null],
      ],
      attribution,
    };
  return undefined;
}

test("a chess player's games on record: filters, and a game on the board", async ({ page }) => {
  const problems = await open(page);
  // The archive's files are answered here, not by the history host.
  await page.route(
    (url) => url.hostname === "history.kiming.vincentmay.com",
    (route) => {
      const body = archive(new URL(route.request().url()).pathname);
      return body
        ? route.fulfill({ json: body, headers: { "Access-Control-Allow-Origin": "*" } })
        : route.fulfill({ status: 404 });
    },
  );
  await page.goto("/player/name-doe-johnathan");
  await standing(page);
  await expect(page.getByRole("heading", { level: 1, name: "Doe" })).toBeVisible();
  const history = page.getByRole("region", { name: "Games on record" });
  // The broadcasts' two games and Lumbra's older one, one career, each source credited.
  await expect(history.locator("a.bx-hx-row")).toHaveCount(3);
  await expect(history.locator("a.bx-hx-row").last()).toContainText("1985");
  await expect(history.getByRole("link", { name: "Lumbra's Gigabase" })).toBeVisible();
  await expect(history.getByRole("link", { name: "CC BY-NC 4.0" })).toBeVisible();
  await history.getByRole("button", { name: /^Lost/ }).click();
  await expect(history.locator("a.bx-hx-row")).toHaveCount(1);
  await history.locator("a.bx-hx-row").click();
  await expect(page).toHaveURL("/game/game0001");
  await standing(page);
  await expect(page.locator(".bx-ag-res")).toContainText("0–1");
  await expect(page.locator(".bx-seat")).toHaveCount(2);
  // Carlsen's picture is Wikidata's; the other player, without one, wears a monogram.
  await expect(page.locator('.bx-ag-seat[data-at="b"] .bx-disc img')).toHaveAttribute(
    "src",
    /Magnus_Carlsen_in_2025/,
  );
  await expect(page.locator('.bx-ag-seat[data-at="w"] .bx-disc [data-initials]')).toHaveText("JD");
  expect(await sideways(page), "the page scrolls sideways").toBeLessThanOrEqual(1);
  expect(problems).toEqual([]);
});
