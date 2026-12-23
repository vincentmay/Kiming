import { describe, expect, test } from "vite-plus/test";
import { Atlas, type Player, type Team } from "../src/index.ts";
import { buildSampleWorld } from "../src/sample/index.ts";
import { headOf, type SeoLookup, STATIC_HEADS } from "../src/seo/head.ts";
import { UPCOMING_MARK, upcomingSection } from "../src/seo/rows.ts";
import { cleanPath, partsOf } from "../src/seo/address.ts";
import { esc } from "../src/seo/html.ts";
import { eventPage } from "../src/seo/event-page.ts";
import { homePage } from "../src/seo/front-pages.ts";
import { matchPage } from "../src/seo/match-page.ts";
import { playerPage } from "../src/seo/player-page.ts";
import { rankingPage } from "../src/seo/ranking-pages.ts";
import { sitemapIndexOf, sitemapOf } from "../src/seo/sitemap.ts";
import { teamPage } from "../src/seo/team-page.ts";

const world = buildSampleWorld();
const atlas = new Atlas(world);
const look: SeoLookup = {
  discipline: (id) => world.disciplines.find((d) => d.id === id),
  competitor: (id) => atlas.competitor(id),
  tournament: (id) => atlas.tournament(id),
  match: (id) => atlas.match(id),
  organization: (id) => world.organizations.find((o) => o.id === id),
};
const ORIGIN = "https://example.test";

const team = world.competitors.find((c): c is Team => c.kind === "team")!;
const player = world.competitors.find((c): c is Player => c.kind === "player")!;
const known = (id: string) => atlas.match(id)!.sides.every((s) => !!s.competitorId);
const finished = world.matches.find(
  (m) => m.status === "finished" && m.sides.length === 2 && known(m.id),
)!;
const event = atlas.tournament(finished.tournamentId)!;

describe("a page's head", () => {
  test("every address the app has is given a title and a description", () => {
    const paths = [
      ...Object.keys(STATIC_HEADS),
      `/team/${team.id}`,
      `/player/${player.id}`,
      `/tournament/${event.id}`,
      `/match/${finished.id}`,
      `/ranking/${world.disciplines[0]!.id}`,
    ];
    for (const path of paths) {
      const head = headOf(path, look);
      expect(head, path).not.toBeNull();
      expect(head!.title, path).toContain("Kiming");
      expect(head!.description.length, path).toBeGreaterThan(10);
    }
  });

  test("what the store does not have has no head", () => {
    expect(headOf("/team/nobody", look)).toBeNull();
    expect(headOf("/match/none", look)).toBeNull();
    expect(headOf("/nowhere", look)).toBeNull();
  });

  test("a match is titled by who plays, and never by its score", () => {
    const head = headOf(`/match/${finished.id}`, look)!;
    expect(head.title).toContain(" vs ");
    expect(head.title).not.toMatch(/\d+–\d+/);
    expect(head.description).toMatch(/^Result: .+ \d[\d½]*–\d[\d½]* /);
  });

  test("a result the viewer keeps back is not said in the description either", () => {
    const veiled: SeoLookup = {
      ...look,
      match: (id) => ({ ...atlas.match(id)!, veiled: true, games: [] }),
    };
    expect(headOf(`/match/${finished.id}`, veiled)!.description).not.toContain("Result");
  });

  test("a pairing nobody is in yet is not a page to be found", () => {
    const open = world.matches.find((m) => m.sides.some((s) => !s.competitorId));
    if (open) expect(headOf(`/match/${open.id}`, look)!.noindex).toBe(true);
    expect(headOf(`/match/${finished.id}`, look)!.noindex).toBeUndefined();
    expect(headOf("/settings", look)!.noindex).toBe(true);
    expect(headOf("/", look)!.noindex).toBeUndefined();
  });

  test("an address is read without its query, its fragment and a slash at its end", () => {
    expect(cleanPath("/team/x/?a=1#b")).toBe("/team/x");
    expect(cleanPath("/")).toBe("/");
    expect(partsOf("/player/fide%2D1")).toEqual({ kind: "player", id: "fide-1" });
    expect(headOf(`/team/${team.id}/?x=1`, look)).not.toBeNull();
  });
});

describe("a page written out", () => {
  const names = Object.fromEntries(
    world.competitors.map((c) => [c.id, c.kind === "team" ? c.name : c.handle]),
  );

  test("a match names both sides with links, its event and its result", () => {
    const sides = finished.sides.map((s) => atlas.competitor(s.competitorId));
    const page = matchPage(ORIGIN, {
      match: finished,
      event,
      disciplines: world.disciplines,
      sides,
      rosters: [[], []],
      meetings: [],
    });
    expect(page.path).toBe(`/match/${finished.id}`);
    expect(page.html).toContain("<h1>");
    expect(page.html).toContain(`href="/tournament/${event.id}"`);
    for (const c of sides) expect(page.html).toContain(`/${c!.kind}/${c!.id}`);
    expect(page.html).toContain("Final");
    const [sports, crumbs] = page.data;
    expect(sports!["@type"]).toBe("SportsEvent");
    expect(sports!.startDate).toBe(finished.scheduledAt);
    expect(crumbs!["@type"]).toBe("BreadcrumbList");
    expect(page.keep).toBe(86_400);
  });

  test("an event is described as one only where its place is known", () => {
    const sides = finished.sides.map((s) => atlas.competitor(s.competitorId));
    const nowhere = matchPage(ORIGIN, {
      match: finished,
      event: { ...event, location: null },
      disciplines: world.disciplines,
      sides,
      rosters: [[], []],
      meetings: [],
    });
    expect(nowhere.data.map((d) => d["@type"])).toEqual(["BreadcrumbList"]);
    const country = matchPage(ORIGIN, {
      match: finished,
      event: { ...event, location: { city: "", country: "SG" } },
      disciplines: world.disciplines,
      sides,
      rosters: [[], []],
      meetings: [],
    });
    const [described] = country.data;
    expect(described!["@type"]).toBe("SportsEvent");
    // A country alone does not say the event is played in a hall.
    expect(described!.eventAttendanceMode).toBeUndefined();
    expect(JSON.stringify(described)).not.toContain("homeTeam");
    expect(country.html).toContain("Singapore");
  });

  test("a team lists its players, and leaves a place for its coming matches", () => {
    const players = atlas.roster(team.id).map((r) => r.player);
    const page = teamPage(ORIGIN, {
      team,
      disciplines: world.disciplines,
      players,
      history: [
        {
          id: "m1",
          at: "2026-11-01T10:00:00Z",
          event: "Some Cup",
          opponentId: "t2",
          opponent: "Others <b>",
          score: [2, 1],
          won: true,
        },
      ],
      rating: { rating: 1712.4, rank: 3 },
      events: [],
    });
    expect(page.html).toContain(`<h1>${esc(team.name)}</h1>`);
    for (const p of players) expect(page.html).toContain(`href="/player/${p.id}"`);
    expect(page.html).toContain("1712 (#3)");
    expect(page.html).toContain("Others &lt;b&gt;");
    expect(page.html).not.toContain("<b>");
    expect(page.html).toContain(UPCOMING_MARK);
    expect(page.data[0]!["@type"]).toBe("SportsTeam");
    const filled = page.html.replace(
      UPCOMING_MARK,
      upcomingSection([{ id: "m9", at: "2026-12-01T18:00:00Z", names: ["A", "B"], bestOf: 3 }]),
    );
    expect(filled).toContain('href="/match/m9"');
    expect(filled).toContain("A vs B");
    expect(filled).toContain('datetime="2026-12-01T18:00:00Z"');
  });

  test("a player is a person, in their team", () => {
    const page = playerPage(ORIGIN, {
      player,
      disciplines: world.disciplines,
      teams: [{ team, role: "Rifler" }],
      events: [],
    });
    expect(page.data[0]!["@type"]).toBe("Person");
    expect(page.html).toContain(`href="/team/${team.id}"`);
  });

  test("an event lists its stages, its matches and who plays", () => {
    const matches = world.matches.filter((m) => m.tournamentId === event.id);
    const page = eventPage(ORIGIN, {
      event,
      disciplines: world.disciplines,
      participants: event.participantIds.flatMap((id) => atlas.competitor(id) ?? []),
      more: 0,
      matches,
      names,
      state: "final",
    });
    expect(page.html).toContain(`<h1>${esc(event.name)}</h1>`);
    expect(page.html).toContain(`href="/match/${finished.id}"`);
    for (const stage of event.stages) expect(page.html).toContain(esc(stage.name));
    expect(page.data[0]!.endDate).toBe(event.end);
  });

  test("a ranking is a list in order", () => {
    const d = world.disciplines[0]!;
    const page = rankingPage(ORIGIN, {
      discipline: d,
      disciplines: world.disciplines,
      tables: [
        {
          title: "Official",
          unit: "points",
          rows: [
            { rank: 1, name: "First", id: "t1", kind: "team", points: 900 },
            { rank: 2, name: "Second", kind: "team", points: 800 },
          ],
        },
      ],
    });
    expect(page.html).toContain('1. <a href="/team/t1">First</a>');
    expect(page.html).toContain("2. Second");
    const list = page.data[0] as { itemListElement: { position: number }[] };
    expect(list.itemListElement.map((i) => i.position)).toEqual([1, 2]);
  });

  test("the first page says what the site is and what is on", () => {
    const page = homePage(ORIGIN, {
      disciplines: world.disciplines,
      live: [{ id: "l1", at: "2026-11-30T10:00:00Z", names: ["A", "B"], live: true }],
      upcoming: [
        { id: "u1", at: "2026-11-30T12:00:00Z", names: ["C", "D"] },
        { id: "u2", at: "2026-12-01T12:00:00Z", names: ["E", "F"] },
      ],
      events: [],
    });
    expect(page.data.map((d) => d["@type"])).toEqual(["WebSite"]);
    expect(page.html).toContain("<strong>Live</strong>");
    expect(page.html.match(/<h3>/g)).toHaveLength(2);
    for (const d of world.disciplines) expect(page.html).toContain(`href="/ranking/${d.id}"`);
  });
});

describe("sitemaps", () => {
  test("addresses are written whole and safely", () => {
    const xml = sitemapOf(ORIGIN, ["/", "/team/a&b"]);
    expect(xml).toContain("<loc>https://example.test/</loc>");
    expect(xml).toContain("<loc>https://example.test/team/a&amp;b</loc>");
    expect(sitemapIndexOf(ORIGIN, ["pages", "team-0"])).toContain(
      "<loc>https://example.test/sitemaps/team-0.xml</loc>",
    );
  });
});
