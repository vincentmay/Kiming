import { formatPoints } from "../derive.ts";
import type { Competitor, Discipline, Match, Tournament } from "../model.ts";
import { standingUrl } from "../share.ts";
import { pathOf } from "./address.ts";
import { eventHead, noun } from "./head.ts";
import {
  a,
  article,
  cap,
  esc,
  facts,
  linkTo,
  list,
  money,
  placeOf,
  section,
  span,
  trail,
  ways,
} from "./html.ts";
import { rowHtml, rowOf } from "./rows.ts";
import { eventPlace, placed, sportsTeam } from "./schema.ts";
import type { SeoPage } from "./site.ts";

interface EventData {
  event: Tournament;
  disciplines: Discipline[];
  /** Who plays, as far as they are read; `more` says how many are not. */
  participants: Competitor[];
  more: number;
  /** The event's matches as far as they are read, with the names of their sides. */
  matches: Match[];
  names: Record<string, string>;
  /** Whether the event is over, under way or still to come, by the reader's clock. */
  state: "upcoming" | "live" | "final";
}

export function eventPage(origin: string, data: EventData): SeoPage {
  const { event, participants, matches, names } = data;
  const d = data.disciplines.find((x) => x.id === event.discipline);
  const path = pathOf("tournament", event.id);
  const head = eventHead(event, d);
  const crumbs = trail(origin, [
    ...(d ? [{ name: `${d.name} rankings`, path: pathOf("ranking", d.id) }] : []),
    { name: event.name, path },
  ]);
  const byId = new Map(matches.map((m) => [m.id, m]));
  const nameOf = (id: string) => {
    const c = participants.find((p) => p.id === id);
    return c ? linkTo(c) : esc(names[id] ?? "");
  };
  const stages = event.stages
    .map((stage) => {
      const rounds = stage.rounds
        .map((round) => {
          const rows = round.matchIds.flatMap((id) => {
            const m = byId.get(id);
            return m ? [rowHtml(rowOf(m, names), false)] : [];
          });
          return rows.length
            ? `${round.name && round.name !== stage.name ? `<h4>${esc(round.name)}</h4>` : ""}${list(rows)}`
            : "";
        })
        .join("");
      return `<h3>${esc(stage.name)}</h3><p>${esc(
        [formatName(stage.format), span(stage.start, stage.end)].filter(Boolean).join(" · "),
      )}</p>${stage.explainer ? `<p>${esc(stage.explainer)}</p>` : ""}${rounds}`;
    })
    .join("");
  const places = (event.placements ?? [])
    .filter((p) => p.competitorIds.length)
    .slice(0, 16)
    .map(
      (p) =>
        `${esc(p.place)}: ${p.competitorIds.map(nameOf).join(", ")}${
          p.prize && event.prize
            ? ` · ${esc(money({ amount: p.prize, currency: event.prize.currency }))}`
            : ""
        }${p.leadsTo ? ` · ${esc(p.leadsTo)}` : ""}`,
    );
  const table = (event.standings ?? [])
    .slice(0, 40)
    .map(
      (s, i) =>
        `${s.rank ?? i + 1}. ${nameOf(s.competitorId)} · ${esc(formatPoints(s.score))} / ${s.played}`,
    );
  const html = article([
    crumbs.html,
    `<h1>${esc(event.name)}</h1>`,
    `<p>${esc([d?.name, span(event.start, event.end), placeOf(event)].filter(Boolean).join(" · "))}</p>`,
    event.blurb ? `<p>${esc(event.blurb)}</p>` : "",
    facts([
      ["Game", d ? a(pathOf("ranking", d.id), d.name) : undefined],
      ["Dates", esc(span(event.start, event.end))],
      ["Place", placeOf(event) ? esc(placeOf(event)) : undefined],
      ["Organiser", event.organizer ? esc(event.organizer) : undefined],
      ["Prize pool", event.prize ? esc(money(event.prize)) : undefined],
      [
        cap(`${noun(d)}s`),
        event.participantIds.length ? String(event.participantIds.length) : undefined,
      ],
      ["Time control", event.timeControl?.text ? esc(event.timeControl.text) : undefined],
      ["Tier", esc(event.tier)],
    ]),
    section("Final places", list(places)),
    section("Standings", list(table)),
    section("Stages and matches", stages),
    section(
      cap(`${noun(d)}s`),
      list(participants.map((c) => linkTo(c))) +
        (data.more > 0 ? `<p>And ${data.more} more.</p>` : ""),
    ),
    ways(data.disciplines),
  ]);
  return {
    path,
    head,
    html,
    data: placed([
      {
        "@context": "https://schema.org",
        "@type": "SportsEvent",
        name: event.name,
        description: head.description,
        url: `${origin}${path}`,
        startDate: event.start,
        endDate: event.end,
        eventStatus: "https://schema.org/EventScheduled",
        sport: d?.name,
        image: event.image ?? standingUrl(origin, "tournament"),
        ...eventPlace(event),
        ...(event.organizer
          ? { organizer: { "@type": "Organization", name: event.organizer } }
          : {}),
        competitor: participants.slice(0, 40).map((c) => sportsTeam(origin, c)),
      },
      crumbs.data,
    ]),
    keep: data.state === "live" ? 900 : data.state === "final" ? 86_400 : 3600,
  };
}

function formatName(format: string): string {
  return (
    {
      swiss: "Swiss system",
      "single-elim": "Single elimination",
      "double-elim": "Double elimination",
      "round-robin": "Round robin",
      cup: "Cup",
      rounds: "",
    }[format] ?? ""
  );
}
