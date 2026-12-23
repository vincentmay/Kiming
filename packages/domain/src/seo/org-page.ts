import type { Discipline, Organization, Player, Team } from "../model.ts";
import { pathOf } from "./address.ts";
import { orgHead } from "./head.ts";
import { article, esc, linkTo, list, section, trail, ways } from "./html.ts";
import { sportsTeam } from "./schema.ts";
import type { SeoPage } from "./site.ts";

interface OrgData {
  org: Organization;
  disciplines: Discipline[];
  teams: Team[];
  players: Player[];
}

export function orgPage(origin: string, data: OrgData): SeoPage {
  const { org } = data;
  const path = pathOf("org", org.id);
  const head = orgHead(org);
  const crumbs = trail(origin, [{ name: org.name, path }]);
  const gameOf = (id: string) => data.disciplines.find((d) => d.id === id)?.name ?? "";
  const html = article([
    crumbs.html,
    `<h1>${esc(org.name)}</h1>`,
    `<p>${esc(head.description)}</p>`,
    section("Teams", list(data.teams.map((t) => `${linkTo(t)} · ${esc(gameOf(t.discipline))}`))),
    section(
      "Players",
      list(data.players.map((p) => `${linkTo(p)} · ${esc(gameOf(p.discipline))}`)),
    ),
    ways(data.disciplines),
  ]);
  return {
    path,
    head,
    html,
    data: [
      {
        "@context": "https://schema.org",
        "@type": "SportsOrganization",
        name: org.name,
        url: `${origin}${path}`,
        ...(org.image ? { logo: org.image } : {}),
        subOrganization: data.teams.map((t) => sportsTeam(origin, t)),
      },
      crumbs.data,
    ],
    keep: 86_400,
  };
}
