import { formatPoints, seriesScore, winnerOf } from "../derive.ts";
import type { Competitor, Discipline, Match, Player, Tournament } from "../model.ts";
import { standingUrl } from "../share.ts";
import { pathOf } from "./address.ts";
import { matchHead, nameOfCompetitor, placeInEvent, type SeoLookup } from "./head.ts";
import {
  a,
  article,
  cap,
  day,
  esc,
  facts,
  linkTo,
  list,
  placeOf,
  section,
  trail,
  ways,
  when,
} from "./html.ts";
import { eventPlace, placed, sportsTeam } from "./schema.ts";
import type { SeoPage } from "./site.ts";

interface MatchData {
  match: Match;
  event: Tournament;
  disciplines: Discipline[];
  /** The sides' competitors, in the order of the match's sides. */
  sides: (Competitor | undefined)[];
  /** Each team's players now, in the same order; empty for a side that is a player. */
  rosters: Player[][];
  /** Earlier series between the two, the latest first. */
  meetings: { id: string; at: string; event: string; score: number[]; winner?: number }[];
}

export function matchPage(origin: string, data: MatchData): SeoPage {
  const { match, event, sides, rosters, meetings } = data;
  const path = pathOf("match", match.id);
  const byId = new Map(sides.flatMap((c) => (c ? [[c.id, c] as const] : [])));
  const look: SeoLookup = {
    discipline: (id) => data.disciplines.find((d) => d.id === id),
    competitor: (id) => byId.get(id),
    tournament: (id) => (id === event.id ? event : undefined),
    match: (id) => (id === match.id ? match : undefined),
    organization: () => undefined,
  };
  const d = look.discipline(event.discipline);
  const head = matchHead(match, event, look);
  const names = match.sides.map((s, i) =>
    sides[i] ? nameOfCompetitor(sides[i]!) : (s.placeholder ?? "To be decided"),
  );
  const where = placeInEvent(match, event);
  const score = seriesScore(match);
  const won = winnerOf(match);
  const two = match.sides.length === 2;
  const over = match.status === "finished" && !match.withdrawn;
  const state = match.withdrawn
    ? "Withdrawn"
    : match.status === "live"
      ? "Live"
      : over
        ? "Final"
        : "Upcoming";
  const heading = two ? names.join(" vs ") : `${event.name}${where ? `: ${where}` : ""}`;
  const unit = d?.unit.one ?? "game";
  const played = match.games.filter((g) => g.status !== "scheduled");

  const result =
    two && (over || match.status === "live")
      ? `<p><strong>${esc(state)}:</strong> ${linkTo(sides[0], names[0])} ${esc(formatPoints(score[0] ?? 0))}–${esc(
          formatPoints(score[1] ?? 0),
        )} ${linkTo(sides[1], names[1])}${
          typeof won === "number" && sides[won] ? `. ${esc(names[won]!)} won.` : ""
        }</p>`
      : `<p><strong>${esc(state)}.</strong> ${match.sides.map((_, i) => linkTo(sides[i], names[i])).join(two ? " vs " : ", ")}</p>`;

  const games = played.map((g) => {
    const s =
      g.scores && g.scores.length >= 2 ? ` ${g.scores.map((n) => formatPoints(n)).join("–")}` : "";
    const who =
      typeof g.winner === "number"
        ? ` · ${esc(names[g.winner] ?? "")} won`
        : g.winner === "draw"
          ? " · Draw"
          : g.status === "live"
            ? " · Live"
            : "";
    const said = `${s}${who}`.replace(/^ · /, " ");
    return `${esc(g.label)}${g.detail ? ` (${esc(g.detail)})` : ""}${said ? `:${said}` : ""}`;
  });

  const lineups = match.sides
    .map((_, i) => {
      const players = rosters[i] ?? [];
      if (!players.length) return "";
      return `<h3>${esc(names[i]!)}</h3>${list(
        players.map((p) => `${linkTo(p)}${p.role ? ` · ${esc(p.role)}` : ""}`),
      )}`;
    })
    .join("");

  const h2h = meetings.slice(0, 12).map((m) => {
    const s = `${formatPoints(m.score[0] ?? 0)}–${formatPoints(m.score[1] ?? 0)}`;
    // Not a link: the record reaches back further than the matches the store keeps a page for.
    return `${esc(`${names[0]} ${s} ${names[1]}`)} · ${when(m.at, day(m.at))}${m.event ? ` · ${esc(m.event)}` : ""}`;
  });
  const tally =
    meetings.length && two
      ? `<p>${esc(names[0]!)} ${meetings.filter((m) => m.winner === 0).length} – ${
          meetings.filter((m) => m.winner === 1).length
        } ${esc(names[1]!)} in ${meetings.length} series on record.</p>`
      : "";
  const watch = (match.streams ?? (match.stream ? [{ ...match.stream, language: undefined }] : []))
    // Only an address on the web is a link.
    .filter((s) => /^https?:\/\//i.test(s.url))
    .slice(0, 8)
    .map(
      (s) =>
        `<a href="${esc(s.url)}" rel="nofollow noopener">${esc(s.label)}</a>${s.language ? ` (${esc(s.language)})` : ""}`,
    );

  const crumbs = trail(origin, [
    { name: event.name, path: pathOf("tournament", event.id) },
    { name: heading, path },
  ]);
  const html = article([
    crumbs.html,
    `<h1>${esc(heading)}</h1>`,
    `<p>${[esc(d?.name), a(pathOf("tournament", event.id), event.name), esc(where)].filter(Boolean).join(" · ")}</p>`,
    result,
    facts([
      ["When", when(match.scheduledAt)],
      ["Format", match.bestOf > 1 ? `Best of ${match.bestOf}` : `One ${esc(unit)}`],
      ["Event", a(pathOf("tournament", event.id), event.name)],
      ["Stage", where ? esc(where) : undefined],
      ["Place", placeOf(event) ? esc(placeOf(event)) : undefined],
    ]),
    section(d?.unit.many ? `${cap(d.unit.many)}` : "Games", list(games, true)),
    section("Line-ups", lineups),
    section("Head to head", tally + list(h2h)),
    section("Where to watch", list(watch)),
    ways(data.disciplines),
  ]);

  const status = match.withdrawn
    ? "https://schema.org/EventCancelled"
    : "https://schema.org/EventScheduled";
  const event_ = {
    "@context": "https://schema.org",
    "@type": "SportsEvent",
    name: `${heading} – ${event.name}`,
    description: head.description,
    url: `${origin}${path}`,
    startDate: match.scheduledAt,
    eventStatus: status,
    sport: d?.name,
    // Search engines ask an event for a picture. Where the page has one of its own, the backend
    // puts it in this one's place (`convex/seoHttp.ts`).
    image: standingUrl(origin, "match"),
    ...eventPlace(event),
    ...(event.organizer ? { organizer: { "@type": "Organization", name: event.organizer } } : {}),
    competitor: sides.flatMap((c) => (c ? [sportsTeam(origin, c)] : [])),
    // The event the match is part of is an event of its own to a search engine, and is asked
    // for the same fields: its place (the match's, as it is only described with one), status,
    // picture and words.
    superEvent: {
      "@type": "SportsEvent",
      name: event.name,
      description: `${event.name}${d?.name ? `, ${d.name}` : ""}.`,
      url: `${origin}${pathOf("tournament", event.id)}`,
      startDate: event.start,
      endDate: event.end,
      eventStatus: "https://schema.org/EventScheduled",
      image: event.image ?? standingUrl(origin, "tournament"),
      ...eventPlace(event),
    },
  };
  return {
    path,
    head,
    html,
    data: placed([event_, crumbs.data]),
    // A match being played changes by the minute; one still to come may be moved; one that is
    // over stays as it is.
    keep: match.status === "live" ? 120 : over ? 86_400 : 1800,
  };
}
