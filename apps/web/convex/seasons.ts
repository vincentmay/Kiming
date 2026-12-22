import { isTeam, type LpRoster, plainTeam, rostersUrl } from "@bearing/domain/leaguepedia";
import {
  CHESS_MEMBERS,
  CLUB_ORGS,
  INVITATION_FILES,
  LEAGUEPEDIA_EVENTS,
  SEASONS,
  clubKey,
  lolRegionOf,
  placeEvent,
  seasonById,
  stepByRef,
} from "@bearing/domain/seasons";
import { invitationUrl, readStandings } from "@bearing/domain/valve";
import { type Infer, v } from "convex/values";
import { internal } from "./_generated/api";
import {
  type MutationCtx,
  internalAction,
  internalMutation,
  internalQuery,
  query,
} from "./_generated/server";
import { insertShown, patchShown } from "./changes";
import { ask } from "./leaguepedia";
import { disciplineId, type tournament } from "./validators";

/**
 * Seasons: which step of a season each event is, and what the sources say of places that are
 * not played on Kiming's own events (who is listed at an international event, Valve's standings
 * on a Major's invitation day). The rules themselves are Kiming's own, in the domain package
 * (`packages/domain/src/seasons`).
 *
 * Where it is kept, and why so:
 * - The step an event is goes onto the event itself (`season` on the tournament). Every screen
 *   reads the event already, so the mark costs no read of its own; it is worked out when the
 *   source writes the event (`ingest.ts`, `lichess.ts`) and once a day for every event here.
 * - A small `seasons` table has one row per season: its events by id, so that a season page
 *   can ask the archive for steps older than the weeks the screens read at once, and the few
 *   facts from outside the events. A season page reads one row, or a handful for its boards;
 *   no screen reads the table whole.
 *
 * The daily job asks Leaguepedia one question (the teams of this year's international events),
 * Valve's repository three files once per Major (its regional standings on the invitation day)
 * and Wikidata one question (which chess players esports organisations have signed). Nothing
 * else is fetched, and nothing is written that has not changed.
 *
 * What it costs a day, at most: one run of `sync` (an action), three runs of `tag` reading up to
 * a thousand events each, a handful of small queries and writes; two to five requests to the
 * free sources. A page about a season, an event or a team reads one row of `seasons`, or eight
 * at most for a season's boards, through `get`; nothing of it is in `world.frame`.
 */

const DAY = 86_400_000;
const AGENT = { "User-Agent": "Bearing (esports schedule viewer)" };
/**
 * The games whose events the daily run marks. Chess is left to the hourly job that writes its
 * events (`lichess.ts`), which marks each as it writes it: its events are thousands, too many
 * to read again every day for the few that are steps of a season.
 */
const GAMES = ["lol", "cs2", "rocket-league"] as const;

type Doc = Infer<typeof tournament>;

/** The mark an event carries: the one its name and days give, or the one it had. */
export function seasonPart(
  doc: Pick<Doc, "id" | "discipline" | "name" | "series" | "start" | "end" | "stages">,
  before?: Pick<Doc, "season">,
): Pick<Doc, "season"> {
  const season = placeEvent(doc, SEASONS) ?? before?.season;
  return season ? { season } : {};
}

const listed = v.object({
  /** `season/step` of the event the team is listed at. */
  step: v.string(),
  name: v.string(),
  /** The region as the boards name it. */
  region: v.string(),
  /** The team's id, where the store has the team. */
  team: v.optional(v.string()),
});

const known = v.object({
  /** `season/step`. */
  step: v.string(),
  place: v.number(),
  /** The team's id where the store has it, else the name the source gives. */
  team: v.string(),
});

const row = v.object({
  key: v.string(),
  checkedAt: v.number(),
  events: v.array(v.object({ step: v.string(), tournament: v.string() })),
  listed: v.array(listed),
  places: v.array(known),
});

/** The seasons a page shows, by id: a handful at most. */
export const get = query({
  args: { ids: v.array(v.string()) },
  returns: v.array(row),
  handler: async (ctx, { ids }) => {
    const out = [];
    for (const key of [...new Set(ids)].slice(0, 8)) {
      const found = await ctx.db
        .query("seasons")
        .withIndex("by_key", (q) => q.eq("key", key))
        .first();
      if (found) {
        const { _id, _creationTime, ...rest } = found;
        out.push(rest);
      }
    }
    return out;
  },
});

/** Write a season's row, only where something in it changed. */
async function put(ctx: MutationCtx, key: string, change: Partial<Omit<Infer<typeof row>, "key">>) {
  const found = await ctx.db
    .query("seasons")
    .withIndex("by_key", (q) => q.eq("key", key))
    .first();
  const next = {
    events: found?.events ?? [],
    listed: found?.listed ?? [],
    places: found?.places ?? [],
    ...change,
  };
  if (
    found &&
    JSON.stringify([found.events, found.listed, found.places]) ===
      JSON.stringify([next.events, next.listed, next.places])
  )
    return;
  if (found) await ctx.db.patch("seasons", found._id, { ...next, checkedAt: Date.now() });
  else await ctx.db.insert("seasons", { key, checkedAt: Date.now(), ...next });
}

/** The first day any step of a season begins, less what a source's days may stray (`placeEvent`). */
const FIRST_DAY = new Date(
  Math.min(...SEASONS.flatMap((s) => s.steps.map((step) => Date.parse(step.start)))) -
    7 * 86_400_000,
)
  .toISOString()
  .slice(0, 10);

/**
 * Mark every event of one game with its step, and list each season's events in its row: the
 * events since the first of the seasons began. Marks are written only where they changed.
 */
export const tag = internalMutation({
  args: { game: disciplineId },
  returns: v.number(),
  handler: async (ctx, { game }) => {
    const rows = await ctx.db
      .query("tournaments")
      .withIndex("by_doc_discipline_and_end", (q) =>
        q.eq("doc.discipline", game).gte("end", FIRST_DAY),
      )
      .order("desc")
      .take(1000);
    const bySeason = new Map<string, { step: string; tournament: string }[]>();
    let changed = 0;
    for (const found of rows) {
      const { season } = seasonPart(found.doc);
      if (JSON.stringify(season) !== JSON.stringify(found.doc.season)) {
        const { season: _old, ...rest } = found.doc;
        await patchShown(ctx, "tournaments", found, { doc: season ? { ...rest, season } : rest });
        changed++;
      }
      if (!season) continue;
      const steps = season.stages?.length ? season.stages.map((s) => s.step) : [season.step];
      for (const step of new Set(steps)) {
        const list = bySeason.get(season.id) ?? [];
        list.push({ step, tournament: found.key });
        bySeason.set(season.id, list);
      }
    }
    // A season of several games (the Esports World Cup) is marked one game at a time: its
    // other games' events stay as the last run of their game left them.
    const ofGame = (season: (typeof SEASONS)[number], step: string) =>
      (season.steps.find((s) => s.key === step)?.game ?? season.game) === game;
    for (const season of SEASONS.filter(
      (s) => s.game === game || s.steps.some((step) => step.game === game),
    )) {
      const kept =
        season.game === "multi"
          ? ((
              await ctx.db
                .query("seasons")
                .withIndex("by_key", (q) => q.eq("key", season.id))
                .first()
            )?.events.filter((e) => !ofGame(season, e.step)) ?? [])
          : [];
      const events = [...kept, ...(bySeason.get(season.id) ?? [])].sort((x, y) =>
        (x.step + x.tournament).localeCompare(y.step + y.tournament),
      );
      // A season of which Kiming has no event yet needs no row.
      if (events.length) await put(ctx, season.id, { events });
    }
    return changed;
  },
});

/** The teams of one game the store has: what a source's names are matched against. */
export const teams = internalQuery({
  args: { game: disciplineId },
  returns: v.array(v.object({ id: v.string(), name: v.string(), short: v.string() })),
  handler: async (ctx, { game }) => {
    const rows = await ctx.db
      .query("competitors")
      .withIndex("by_doc_discipline", (q) => q.eq("doc.discipline", game))
      .take(4000);
    return rows.flatMap((r) =>
      r.doc.kind === "team" ? [{ id: r.doc.id, name: r.doc.name, short: r.doc.short }] : [],
    );
  },
});

/** Which seasons already have Valve's invitation standings. */
export const invited = internalQuery({
  args: {},
  returns: v.array(v.string()),
  handler: async (ctx) => {
    const out: string[] = [];
    for (const { season } of INVITATION_FILES) {
      const found = await ctx.db
        .query("seasons")
        .withIndex("by_key", (q) => q.eq("key", season))
        .first();
      if (found?.places.length) out.push(season);
    }
    return out;
  },
});

export const setListed = internalMutation({
  args: { season: v.string(), listed: v.array(listed) },
  returns: v.null(),
  handler: async (ctx, { season, listed }) => {
    await put(ctx, season, { listed });
    return null;
  },
});

/**
 * CS2 teams' regions as Valve's regional standings place them (RATINGS.md §11.8), from the
 * files the invitations are read from anyway: a team's row is written only when its region is
 * new or changed, and never from an older file than the one it was read from.
 */
export const putRegions = internalMutation({
  args: {
    regions: v.array(v.object({ team: v.string(), region: v.string(), day: v.string() })),
  },
  returns: v.null(),
  handler: async (ctx, { regions }) => {
    for (const r of regions) {
      const row = await ctx.db
        .query("regions")
        .withIndex("by_team", (q) => q.eq("team", r.team))
        .first();
      if (!row) await ctx.db.insert("regions", { ...r, game: "cs2" });
      else if (row.region !== r.region && row.day <= r.day)
        await ctx.db.patch("regions", row._id, { region: r.region, day: r.day });
    }
    return null;
  },
});

export const setPlaces = internalMutation({
  args: { season: v.string(), places: v.array(known) },
  returns: v.null(),
  handler: async (ctx, { season, places }) => {
    await put(ctx, season, { places });
    return null;
  },
});

const member = v.object({
  fide: v.number(),
  orgId: v.string(),
  from: v.optional(v.string()),
  to: v.optional(v.string()),
});

/**
 * Chess players' organisations: the organisations not yet in the store are added, and each
 * player found by FIDE number is given the memberships known for them. Only what changed is
 * written; the whole list is fingerprinted, so a day on which nothing changed writes nothing.
 */
export const setClubs = internalMutation({
  args: { members: v.array(member), hash: v.string() },
  returns: v.number(),
  handler: async (ctx, { members, hash }) => {
    const digest = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.eq("key", "clubs:chess"))
      .first();
    if (digest?.hash === hash) return 0;
    let written = 0;
    const orgs = await ctx.db.query("organizations").take(2000);
    for (const org of CLUB_ORGS) {
      if (orgs.some((o) => o.doc.id === org.id)) continue;
      await insertShown(ctx, "organizations", { doc: org });
      written++;
    }
    const byPlayer = new Map<number, Infer<typeof member>[]>();
    for (const m of members) byPlayer.set(m.fide, [...(byPlayer.get(m.fide) ?? []), m]);
    for (const [fide, list] of byPlayer) {
      const found = await ctx.db
        .query("competitors")
        .withIndex("by_key", (q) => q.eq("key", `fide-${fide}`))
        .first();
      if (found?.doc.kind !== "player") continue;
      const orgs = list
        .map(({ orgId, from, to }) => ({ orgId, ...(from && { from }), ...(to && { to }) }))
        .sort((x, y) => (x.from ?? "").localeCompare(y.from ?? ""));
      const now = orgs.filter((o) => !o.to).at(-1)?.orgId;
      const doc = { ...found.doc, orgs, ...(now ? { orgId: now } : {}) };
      if (!now) delete doc.orgId;
      if (JSON.stringify(doc) === JSON.stringify(found.doc)) continue;
      await patchShown(ctx, "competitors", found, { doc });
      written++;
    }
    if (digest) await ctx.db.patch("digests", digest._id, { hash });
    else await ctx.db.insert("digests", { key: "clubs:chess", hash });
    return written;
  },
});

// ---- Organisations: their teams and their marks ----

/** Teams read for one organisation's name at most. */
const ORG_CANDIDATES = 40;

/**
 * Whether a team plays for an organisation, by the name it plays under made plain the way the
 * Club Championship reads it (`clubKey`): "Liquid" and "Team Liquid" are Team Liquid's;
 * "Spirit Academy" and "Vitality.Bee" are not their organisations'. The same rule as the
 * screens' (`apps/web/src/bearing/orgs.ts`).
 */
export function teamOfOrg(org: { id: string; name: string }, teamName: string): boolean {
  const key = clubKey(teamName);
  return !!key && (key === clubKey(org.name) || key === clubKey(org.id));
}

/** The words an organisation's teams are looked for by in the search index: "Team Liquid" is "Liquid". */
export function orgSearchText(name: string): string {
  const plain = name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\b(team|esports?|e-sports|gaming|club|estar|clan|gg)\b/gi, " ")
    .replace(/[^A-Za-z0-9]+/g, " ")
    .trim();
  return plain || name;
}

/**
 * The mark an organisation is shown with: that of the team that plays under the organisation's
 * own name, or else of any of its teams with one, the first found.
 */
export function orgMark(
  org: { name: string },
  teams: { name: string; image?: string; imageDark?: string }[],
): { image: string; imageDark?: string } | undefined {
  const marked = teams.filter((t) => t.image);
  const own = marked.find((t) => t.name.trim().toLowerCase() === org.name.trim().toLowerCase());
  const pick = own ?? marked[0];
  return pick?.image
    ? { image: pick.image, ...(pick.imageDark && { imageDark: pick.imageDark }) }
    : undefined;
}

/**
 * Teams are linked to the organisations the store knows by the names they play under, and each
 * organisation without a mark is given one of its teams'. Only what changes is written. The
 * sources say nothing of organisations (PandaScore's teams carry no organisation), so the name is
 * all there is to go on; a link set here is kept when a source writes the team again
 * (`ingest.put`). Returns the organisations still without a mark.
 */
export const linkOrgs = internalMutation({
  args: {},
  returns: v.object({
    linked: v.number(),
    unmarked: v.array(v.object({ id: v.string(), name: v.string() })),
  }),
  handler: async (ctx) => {
    const orgs = await ctx.db.query("organizations").take(200);
    let linked = 0;
    const unmarked: { id: string; name: string }[] = [];
    for (const org of orgs) {
      const found = await ctx.db
        .query("competitors")
        .withSearchIndex("search_doc_name", (q) =>
          q.search("doc.name", orgSearchText(org.doc.name)),
        )
        .take(ORG_CANDIDATES);
      const teams = found.filter(
        (row) => row.doc.kind === "team" && teamOfOrg(org.doc, row.doc.name),
      );
      for (const row of teams) {
        if (row.doc.kind !== "team" || row.doc.orgId) continue;
        await patchShown(ctx, "competitors", row, { doc: { ...row.doc, orgId: org.doc.id } });
        linked++;
      }
      if (org.doc.image) continue;
      const mark = orgMark(
        org.doc,
        teams.flatMap((row) => (row.doc.kind === "team" ? [row.doc] : [])),
      );
      if (mark) await patchShown(ctx, "organizations", org, { doc: { ...org.doc, ...mark } });
      else unmarked.push({ id: org.doc.id, name: org.doc.name });
    }
    return { linked, unmarked };
  },
});

/** A mark found for an organisation elsewhere (PandaScore), and that it was asked for. */
export const setOrgMark = internalMutation({
  args: { id: v.string(), image: v.optional(v.string()), imageDark: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, { id, image, imageDark }) => {
    const key = `orgmark:${id}`;
    const note = await ctx.db
      .query("digests")
      .withIndex("by_key", (q) => q.eq("key", key))
      .first();
    const hash = String(Date.now());
    if (!note) await ctx.db.insert("digests", { key, hash });
    else await ctx.db.patch("digests", note._id, { hash });
    if (!image) return null;
    const orgs = await ctx.db.query("organizations").take(200);
    const org = orgs.find((o) => o.doc.id === id);
    if (org && !org.doc.image)
      await patchShown(ctx, "organizations", org, {
        doc: { ...org.doc, image, ...(imageDark && { imageDark }) },
      });
    return null;
  },
});

/** When each organisation's mark was last asked for elsewhere, in milliseconds. */
export const orgMarksAsked = internalQuery({
  args: { ids: v.array(v.string()) },
  returns: v.record(v.string(), v.number()),
  handler: async (ctx, { ids }) => {
    const out: Record<string, number> = {};
    for (const id of ids.slice(0, 200)) {
      const note = await ctx.db
        .query("digests")
        .withIndex("by_key", (q) => q.eq("key", `orgmark:${id}`))
        .first();
      if (note) out[id] = Number(note.hash) || note._creationTime;
    }
    return out;
  },
});

/** An organisation without a mark is asked for one on PandaScore again after this long. */
const ORG_MARK_AGAIN = 30 * DAY;

/**
 * Marks for the organisations none of whose teams Kiming has, from PandaScore's teams in every
 * game it covers (Valorant, Dota 2, mobile games…), found by the organisation's name: one
 * request per organisation, at most once a month.
 */
async function orgMarksElsewhere(
  ask: (path: string) => Promise<unknown>,
  orgs: { id: string; name: string }[],
): Promise<{ id: string; image?: string; imageDark?: string }[]> {
  const out: { id: string; image?: string; imageDark?: string }[] = [];
  for (const org of orgs) {
    const teams = (await ask(
      `/teams?search[name]=${encodeURIComponent(orgSearchText(org.name))}&per_page=20`,
    )) as
      | { name?: string; image_url?: string | null; dark_mode_image_url?: string | null }[]
      | null;
    if (!Array.isArray(teams)) {
      out.push({ id: org.id });
      continue;
    }
    const mark = orgMark(
      org,
      teams
        .filter((t) => typeof t.name === "string" && teamOfOrg(org, t.name))
        .map((t) => ({
          name: t.name!,
          ...(t.image_url && { image: t.image_url }),
          ...(t.dark_mode_image_url && { imageDark: t.dark_mode_image_url }),
        })),
    );
    out.push({ id: org.id, ...mark });
  }
  return out;
}

/** Wikidata: chess players (by FIDE number) who are members of an esports team, and when. */
const WIKIDATA = `SELECT ?fide ?teamLabel ?start ?end WHERE {
  ?p wdt:P1440 ?fide; p:P54 ?st. ?st ps:P54 ?team. ?team wdt:P641 wd:Q300920.
  OPTIONAL { ?st pq:P580 ?start } OPTIONAL { ?st pq:P582 ?end }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
}`;

/** Wikidata's answer as memberships of the organisations Kiming knows; others are passed over. */
export function readWikidata(body: unknown): Infer<typeof member>[] {
  const rows =
    (body as { results?: { bindings?: Record<string, { value?: string }>[] } } | null)?.results
      ?.bindings ?? [];
  return rows.flatMap((row) => {
    const fide = Number(row.fide?.value);
    const key = clubKey(row.teamLabel?.value ?? "");
    const org = CLUB_ORGS.find((o) => o.id === key || clubKey(o.name) === key);
    if (!fide || !org) return [];
    const day = (value?: string) => value?.slice(0, 10);
    return [
      {
        fide,
        orgId: org.id,
        ...(day(row.start?.value) && { from: day(row.start?.value) }),
        ...(day(row.end?.value) && { to: day(row.end?.value) }),
      },
    ];
  });
}

/** The rows of a Leaguepedia answer, signed in where Kiming has an account (`leaguepedia.ts`). */
const askWiki = ask;

/** Match a source's team to one the store has. */
function idOf(teams: { id: string; name: string; short: string }[], name: string) {
  const plain = plainTeam(name);
  return teams.find((t) => isTeam(plain, t))?.id;
}

/**
 * Once a day: mark the events, then ask who is listed at this year's international League
 * events, and read Valve's standings for a Major whose invitation day has come.
 */
export const sync = internalAction({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    if (!(await ctx.runQuery(internal.ingest.enabled, {}))) return null;
    for (const game of GAMES) await ctx.runMutation(internal.seasons.tag, { game });
    const now = Date.now();

    // League: the international events of the season that are about to begin or have lately
    // ended. One request asks for all of their teams.
    const pages = LEAGUEPEDIA_EVENTS.filter(({ step }) => {
      const rule = stepByRef(step)?.step;
      if (!rule) return false;
      const [start, end] = [Date.parse(rule.start), Date.parse(rule.end)];
      return start - 45 * DAY <= now && end + 120 * DAY >= now;
    });
    if (pages.length) {
      const rows = await askWiki<LpRoster>(rostersUrl(pages.map((p) => p.page)));
      if (rows) {
        const teams: { id: string; name: string; short: string }[] = await ctx.runQuery(
          internal.seasons.teams,
          { game: "lol" },
        );
        const bySeason = new Map<string, Infer<typeof listed>[]>();
        for (const r of rows) {
          const step = pages.find((p) => p.page === r.page)?.step;
          const region = lolRegionOf(r.region);
          if (!step || !region) continue;
          const season = step.slice(0, step.lastIndexOf("/"));
          const list = bySeason.get(season) ?? [];
          // Worlds is two pages; a team at both is listed once.
          if (list.some((x) => x.step === step && x.name === plainTeam(r.team))) continue;
          const team = idOf(teams, r.team);
          list.push({ step, name: plainTeam(r.team), region, ...(team && { team }) });
          bySeason.set(season, list);
        }
        for (const [season, list] of bySeason)
          await ctx.runMutation(internal.seasons.setListed, { season, listed: list });
      }
    }

    // Counter-Strike: Valve's regional standings of a Major's invitation day, read once.
    const done: string[] = await ctx.runQuery(internal.seasons.invited, {});
    const due = INVITATION_FILES.filter(
      ({ season, day }) => !done.includes(season) && Date.parse(day) <= now,
    ).filter(({ season }) => {
      const major = seasonById(season)?.steps.find((s) => s.key === "major");
      return !!major && Date.parse(major.end) + 30 * DAY >= now;
    });
    if (due.length) {
      const teams: { id: string; name: string; short: string }[] = await ctx.runQuery(
        internal.seasons.teams,
        { game: "cs2" },
      );
      for (const { season, day } of due) {
        const rules = seasonById(season)!;
        const places: Infer<typeof known>[] = [];
        const regions: { team: string; region: string; day: string }[] = [];
        let failed = false;
        for (const region of ["europe", "americas", "asia"] as const) {
          const step = rules.steps.find((s) => s.key === `vrs-${region}`);
          if (!step) continue;
          const deep = Math.max(0, ...step.leads.map((l) => l.to));
          const text = await fetch(invitationUrl(region, day), { headers: AGENT })
            .then((r) => (r.ok ? r.text() : null))
            .catch(() => null);
          if (!text) {
            failed = true;
            break;
          }
          const standings = readStandings(text);
          for (const s of standings.slice(0, deep))
            places.push({
              step: `${season}/vrs-${region}`,
              place: s.rank,
              team: idOf(teams, s.team) ?? s.team,
            });
          // Every team the file places in its region and the store knows: its region.
          for (const s of standings) {
            const id = idOf(teams, s.team);
            if (id) regions.push({ team: id, region, day });
          }
        }
        // A file that did not come is asked for again tomorrow; nothing half is kept.
        if (!failed && places.length)
          await ctx.runMutation(internal.seasons.setPlaces, { season, places });
        if (!failed && regions.length)
          await ctx.runMutation(internal.seasons.putRegions, { regions });
      }
    }

    // Chess players' organisations: Wikidata's, and Kiming's own list of who played for whom
    // at the Esports World Cup. Written only when the two together say something new.
    const answer = await fetch(
      `https://query.wikidata.org/sparql?query=${encodeURIComponent(WIKIDATA)}`,
      { headers: { ...AGENT, Accept: "application/sparql-results+json" } },
    )
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
    const members = [
      ...(answer ? readWikidata(answer) : []),
      ...CHESS_MEMBERS.flatMap(({ fide, orgId, from, to }) =>
        fide ? [{ fide, orgId, ...(from && { from }), ...(to && { to }) }] : [],
      ),
    ];
    // A day on which Wikidata did not answer writes the list alone; it is fingerprinted too.
    await ctx.runMutation(internal.seasons.setClubs, { members, hash: JSON.stringify(members) });

    // Organisations: their teams linked by name, and a mark for each, from one of its teams in
    // the store, or else from PandaScore's teams of other games, once a month at most.
    const { unmarked } = await ctx.runMutation(internal.seasons.linkOrgs, {});
    const token = process.env.PANDASCORE_TOKEN;
    if (token && unmarked.length) {
      const asked: Record<string, number> = await ctx.runQuery(internal.seasons.orgMarksAsked, {
        ids: unmarked.map((o) => o.id),
      });
      const due = unmarked.filter((o) => !asked[o.id] || now - asked[o.id]! > ORG_MARK_AGAIN);
      const marks = await orgMarksElsewhere(
        (path) =>
          fetch(`https://api.pandascore.co${path}`, {
            headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
          })
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null),
        due,
      );
      for (const mark of marks) await ctx.runMutation(internal.seasons.setOrgMark, mark);
    }
    return null;
  },
});
