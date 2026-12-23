import type { Match } from "@bearing/domain";
import { DAY, isoDay } from "@bearing/domain/days";
import { eventsSince, matchesSince, matchSpans } from "@bearing/domain/freshness";
import {
  type FrontData,
  homePage,
  rowOf,
  schedulePage,
  type SeoPage,
  type SeoRow,
  SITE,
  UPCOMING_MARK,
  upcomingSection,
} from "@bearing/domain/seo";
import { api, internal } from "../../_generated/api";
import type { ActionCtx } from "../../_generated/server";
import { clockOf, LOOK_AGAIN } from "./ahead";
import { later, told } from "./site";

/**
 * The matches being played, and those from `since` on that are not: the same parts of the
 * world's snapshot every screen is given, so the store answers from what it has kept.
 */
export async function matchesFrom(
  ctx: ActionCtx,
  sample: number | null,
  now: number,
  since: number,
): Promise<{ live: Match[]; settled: Match[] }> {
  const live = ctx.runQuery(api.world.live, {});
  if (sample !== null) {
    const clock = clockOf(sample, now);
    const settled = await ctx.runQuery(api.world.settled, { since: matchesSince(clock) });
    return { live: await live, settled: settled.filter((m) => Date.parse(m.scheduledAt) >= since) };
  }
  const spans = matchSpans(matchesSince(now), now).filter((s) => (s.to ?? Infinity) > since);
  const parts = await Promise.all(spans.map((s) => ctx.runQuery(internal.world.matchSpan, s)));
  const seen = new Set<string>();
  const settled = parts.flat().filter((m) => {
    if (seen.has(m.id) || Date.parse(m.scheduledAt) < since) return false;
    seen.add(m.id);
    return true;
  });
  return { live: await live, settled };
}

/** Still to come: not begun, not taken out of its event. */
const coming = (clock: number) => (m: Match) =>
  m.status === "scheduled" && !m.withdrawn && !m.lapsed && Date.parse(m.scheduledAt) > clock;

/** An event as a line of a match names it. */
type Named = { id: string; name: string; discipline: string };

/**
 * The events every screen reads at once that are under way or still to come: the same part of
 * the world's snapshot the edge is given (`lib/world/snapshot.ts`), so the store answers from what it kept.
 * None on the sample, whose events are read with its matches' names.
 */
async function openEvents(ctx: ActionCtx, sample: number | null, now: number) {
  if (sample !== null) return [];
  return ctx.runQuery(internal.world.frameEvents, {
    since: eventsSince(now),
    today: isoDay(Math.floor(now / DAY) * DAY),
    open: true,
  });
}

/**
 * Matches as lines, with the names of who plays and of the event each belongs to. The events
 * are the ones given, already at hand; only an event not among them is read, and a whole
 * event is a large row.
 */
async function rows(
  ctx: ActionCtx,
  matches: Match[],
  games: Map<string, string>,
  known: Named[],
): Promise<SeoRow[]> {
  if (!matches.length) return [];
  const events = new Map<string, Named>(known.map((e) => [e.id, e]));
  const competitors = [
    ...new Set(
      matches.flatMap((m) => m.sides.flatMap((s) => (s.competitorId ? [s.competitorId] : []))),
    ),
  ].sort();
  const tournaments = [...new Set(matches.map((m) => m.tournamentId))]
    .filter((id) => !events.has(id))
    .sort()
    .slice(0, 12);
  const details = await ctx.runQuery(internal.calendars.details, { competitors, tournaments });
  const names = Object.fromEntries(details.names.map((n) => [n.id, n.name]));
  for (const e of details.events) events.set(e.id, e);
  return matches.map((m) => {
    const event = events.get(m.tournamentId);
    return rowOf(
      m,
      names,
      event ? { id: event.id, name: event.name } : undefined,
      event ? games.get(event.discipline) : undefined,
    );
  });
}

const gamesOf = (disciplines: { id: string; name: string }[]) =>
  new Map(disciplines.map((d) => [d.id, d.name]));

/** The first page or the schedule: what is on, and what comes in the next days. */
export async function front(ctx: ActionCtx, path: "/" | "/schedule"): Promise<Response> {
  const now = Date.now();
  const base = await ctx.runQuery(internal.seo.base, {});
  if (!base) return later();
  const clock = clockOf(base.sample, now);
  const [days, most] = path === "/" ? [3, 60] : [10, 250];
  const [all, open] = await Promise.all([
    matchesFrom(ctx, base.sample, now, clock),
    openEvents(ctx, base.sample, now),
  ]);
  const next = all.settled
    .filter(coming(clock))
    .filter((m) => Date.parse(m.scheduledAt) < clock + days * DAY)
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))
    .slice(0, most);
  const playing = all.live.slice(0, 40);
  const games = gamesOf(base.disciplines);
  const lines = await rows(ctx, [...playing, ...next], games, open);
  const today = isoDay(clock);
  const data: FrontData = {
    disciplines: base.disciplines,
    live: lines.slice(0, playing.length),
    upcoming: lines.slice(playing.length),
    events: open
      .filter((t) => t.end >= today)
      .sort((a, b) => a.start.localeCompare(b.start))
      .slice(0, 40)
      .map((t) => ({
        id: t.id,
        name: t.name,
        start: t.start,
        end: t.end,
        game: games.get(t.discipline),
      })),
  };
  return told(path === "/" ? homePage(SITE, data) : schedulePage(SITE, data), null);
}

/** The matches still to come, as they were last read, or read anew where that is long ago. */
export async function ahead(ctx: ActionCtx, now: number) {
  const kept = await ctx.runQuery(internal.seo.coming, {});
  return kept && kept.at <= now - LOOK_AGAIN ? ctx.runMutation(internal.seo.look, { now }) : kept;
}

/** The first of the coming matches that one of `follow` plays, put into their page. */
export async function withUpcoming(
  ctx: ActionCtx,
  page: SeoPage,
  follow: string[],
  next: Match[],
  disciplines: { id: string; name: string }[],
): Promise<SeoPage> {
  if (!page.html.includes(UPCOMING_MARK)) return page;
  const mine = next.filter((m) => playsIn(m, follow)).slice(0, 8);
  const section = upcomingSection(await rows(ctx, mine, gamesOf(disciplines), []));
  // Put in as it is: a name with a "$" in it is not a pattern.
  return { ...page, html: page.html.replace(UPCOMING_MARK, () => section) };
}

export const playsIn = (m: Match, ids: string[]) =>
  m.sides.some((s) => s.competitorId && ids.includes(s.competitorId));
