import { formatPoints } from "../derive.ts";
import type { Discipline, Organization, Player, Team } from "../model.ts";
import { pathOf } from "./address.ts";
import { teamHead } from "./head.ts";
import {
  a,
  article,
  inEnglish,
  day,
  esc,
  facts,
  linkTo,
  list,
  section,
  span,
  trail,
  ways,
  when,
} from "./html.ts";
import { UPCOMING_MARK } from "./rows.ts";
import { sportsTeam } from "./schema.ts";
import type { SeoPage } from "./site.ts";

interface TeamData {
  team: Team;
  disciplines: Discipline[];
  org?: Organization;
  /** The players in the team now. */
  players: Player[];
  /** Its latest finished series, the newest first. */
  history: {
    id: string;
    at: string;
    event: string;
    opponentId: string;
    opponent: string;
    score: number[];
    won?: boolean;
  }[];
  /** Kiming's own rating of the team, and its place in its game. */
  rating?: { rating: number; rank?: number };
  /** Its place in a ranking somebody else keeps. */
  ranked?: { title: string; rank: number; points: number };
  /** Events it plays in or played in, the latest first. */
  events: { id: string; name: string; start: string; end: string }[];
}

export function teamPage(origin: string, data: TeamData): SeoPage {
  const { team, players, history } = data;
  const d = data.disciplines.find((x) => x.id === team.discipline);
  const path = pathOf("team", team.id);
  const head = teamHead(team, d);
  const crumbs = trail(origin, [
    ...(d ? [{ name: `${d.name} rankings`, path: pathOf("ranking", d.id) }] : []),
    { name: team.name, path },
  ]);
  const wins = history.filter((h) => h.won === true).length;
  const losses = history.filter((h) => h.won === false).length;
  const html = article([
    crumbs.html,
    `<h1>${esc(team.name)}</h1>`,
    `<p>${esc([d?.name ? `${d.name} team` : "", team.region, inEnglish(team.country)].filter(Boolean).join(" · "))}</p>`,
    facts([
      ["Game", d ? a(pathOf("ranking", d.id), d.name) : undefined],
      ["Region", team.region ? esc(team.region) : undefined],
      ["Country", inEnglish(team.country) ? esc(inEnglish(team.country)) : undefined],
      ["Founded", team.founded ? esc(team.founded) : undefined],
      ["Organisation", data.org ? a(pathOf("org", data.org.id), data.org.name) : undefined],
      [
        "Kiming rating",
        data.rating
          ? `${Math.round(data.rating.rating)}${data.rating.rank ? ` (#${data.rating.rank})` : ""}`
          : undefined,
      ],
      [
        data.ranked?.title ?? "Ranking",
        data.ranked ? `#${data.ranked.rank} · ${esc(data.ranked.points)} points` : undefined,
      ],
    ]),
    section(
      "Roster",
      list(
        players.map(
          (p) =>
            `${linkTo(p)}${p.name && p.name !== p.handle ? ` (${esc(p.name)})` : ""}${p.role ? ` · ${esc(p.role)}` : ""}${
              inEnglish(p.country) ? ` · ${esc(inEnglish(p.country))}` : ""
            }`,
        ),
      ),
    ),
    UPCOMING_MARK,
    section(
      "Latest results",
      (wins + losses
        ? `<p>${wins} won, ${losses} lost in the last ${wins + losses} series.</p>`
        : "") +
        list(
          history.slice(0, 25).map((h) => {
            const s = `${formatPoints(h.score[0] ?? 0)}–${formatPoints(h.score[1] ?? 0)}`;
            const other = h.opponentId
              ? a(pathOf("team", h.opponentId), h.opponent)
              : esc(h.opponent);
            return `${h.won === true ? "Won" : h.won === false ? "Lost" : "Drew"} ${esc(s)} against ${other} · ${when(h.at, day(h.at))}${h.event ? ` · ${esc(h.event)}` : ""}`;
          }),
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
        "@type": "SportsTeam",
        name: team.name,
        alternateName: team.short,
        url: `${origin}${path}`,
        sport: d?.name,
        ...(team.image ? { logo: team.image, image: team.image } : {}),
        ...(team.founded ? { foundingDate: team.founded } : {}),
        ...(data.org
          ? { parentOrganization: { "@type": "Organization", name: data.org.name } }
          : {}),
        athlete: players.map((p) => sportsTeam(origin, p)),
      },
      crumbs.data,
    ],
    keep: 6 * 3600,
  };
}
