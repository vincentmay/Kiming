import type { Discipline, Organization, Player, Team } from "../model.ts";
import { pathOf } from "./address.ts";
import { nameOfCompetitor, playerHead } from "./head.ts";
import {
  a,
  article,
  inEnglish,
  day,
  esc,
  facts,
  list,
  section,
  span,
  trail,
  ways,
} from "./html.ts";
import { UPCOMING_MARK } from "./rows.ts";
import { sportsTeam } from "./schema.ts";
import type { SeoPage } from "./site.ts";

interface PlayerData {
  player: Player;
  disciplines: Discipline[];
  org?: Organization;
  /** The teams the player is or was in, the present one first. */
  teams: { team: Team; role?: string; from?: string; to?: string }[];
  /** Events they play in or played in, the latest first. */
  events: { id: string; name: string; start: string; end: string }[];
}

export function playerPage(origin: string, data: PlayerData): SeoPage {
  const { player, teams } = data;
  const d = data.disciplines.find((x) => x.id === player.discipline);
  const path = pathOf("player", player.id);
  const name = nameOfCompetitor(player);
  const now = teams.find((t) => !t.to);
  const head = playerHead(player, d, now?.team.name);
  const crumbs = trail(origin, [
    ...(now ? [{ name: now.team.name, path: pathOf("team", now.team.id) }] : []),
    { name, path },
  ]);
  const html = article([
    crumbs.html,
    `<h1>${esc(name)}</h1>`,
    `<p>${esc(
      [
        player.title,
        player.name && player.name !== name ? player.name : undefined,
        d ? `${d.name} player` : undefined,
        inEnglish(player.country),
      ]
        .filter(Boolean)
        .join(" · "),
    )}</p>`,
    facts([
      ["Name", player.name ? esc(player.name) : undefined],
      ["Handle", player.handle !== name ? esc(player.handle) : undefined],
      ["Game", d ? a(pathOf("ranking", d.id), d.name) : undefined],
      ["Team", now ? a(pathOf("team", now.team.id), now.team.name) : undefined],
      ["Role", player.role ? esc(player.role) : undefined],
      ["Title", player.title ? esc(player.title) : undefined],
      [
        player.rating ? `${player.rating.system} rating` : "Rating",
        player.rating ? esc(player.rating.value) : undefined,
      ],
      ["Country", inEnglish(player.country) ? esc(inEnglish(player.country)) : undefined],
      ["Born", player.born ? esc(player.born) : undefined],
      ["Organisation", data.org ? a(pathOf("org", data.org.id), data.org.name) : undefined],
    ]),
    UPCOMING_MARK,
    section(
      "Teams",
      list(
        teams.map(
          (t) =>
            `${a(pathOf("team", t.team.id), t.team.name)}${t.role ? ` · ${esc(t.role)}` : ""}${
              t.from || t.to
                ? ` · ${esc(t.from ? day(t.from) : "")} – ${esc(t.to ? day(t.to) : "now")}`
                : ""
            }`,
        ),
      ),
    ),
    section(
      "Events",
      list(
        data.events
          .slice(0, 15)
          .map((e) => `${a(pathOf("tournament", e.id), e.name)} · ${esc(span(e.start, e.end))}`),
      ),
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
        "@type": "Person",
        name: player.name ?? player.handle,
        ...(player.name && player.name !== player.handle ? { alternateName: player.handle } : {}),
        url: `${origin}${path}`,
        ...(player.image ? { image: player.image } : {}),
        ...(player.born ? { birthDate: player.born } : {}),
        ...(inEnglish(player.country)
          ? { nationality: { "@type": "Country", name: inEnglish(player.country) } }
          : {}),
        ...(now ? { memberOf: sportsTeam(origin, now.team) } : {}),
      },
      crumbs.data,
    ],
    keep: 6 * 3600,
  };
}
