import { type Competitor, formatPoints, type Team } from "@bearing/domain";
import { faceOf, markOf } from "./face";
import { type Rating, Reader } from "./reader";
import type { ShareCard, ShareFact } from "./types";
import { countryName, day, plain, roleName, said, utc } from "./words";

/**
 * A team's next match: whom against, and when. Not one being played: a preview and its picture
 * are kept for hours, and "playing now" would be said long after it was over.
 */
async function nextOf(
  r: Reader,
  team: string,
): Promise<{ against: string; at: string } | undefined> {
  const m = (await r.ahead()).find((x) => x.sides.some((s) => s.competitorId === team));
  if (!m) return undefined;
  const other = m.sides.find((s) => s.competitorId !== team);
  const c = other?.competitorId ? await r.competitor(other.competitorId) : undefined;
  // A side still to be decided is not named: the event is, which is true.
  // A long name gives way to the team's tag, as in the app's lists: "KCB", not "Karmine Corp Blue".
  const name = c ? plain(c) : undefined;
  const against = c
    ? c.kind === "team" && name!.length > 10
      ? c.short
      : name!
    : ((await r.tournament(m.tournamentId))?.short ?? other?.placeholder ?? "");
  if (!against) return undefined;
  return { against, at: m.scheduledAt };
}

/** Where a team plays: its league (LCK), its region as Valve names it, or its own region. */
async function placeOf(r: Reader, c: Team, rating: Rating | null): Promise<string | undefined> {
  if (rating?.league?.startsWith("ps-league-")) {
    const name = await r.league(rating.league);
    if (name) return name;
  }
  const region = (await r.region(c.id)) ?? c.region;
  return region ? `${region[0]!.toUpperCase()}${region.slice(1)}` : undefined;
}

async function teamCard(r: Reader, c: Team): Promise<ShareCard> {
  const discipline = await r.discipline(c.discipline);
  const game = discipline?.name ?? "";
  const hero = faceOf(c);
  const [rating, record, next, roster] = await Promise.all([
    r.rating(c.id),
    r.record(c.id),
    nextOf(r, c.id),
    r.roster(c.id),
  ]);
  const place = await placeOf(r, c, rating);
  const rank = rating?.rank;
  const lost = record ? record.played - record.won : 0;
  const facts: ShareFact[] = [
    rank ? { value: `#${rank}`, label: "Kiming rating" } : undefined,
    next ? { value: next.against, label: `Next · ${day(next.at)}`, today: true } : undefined,
    record
      ? {
          value: `${formatPoints(record.won)}–${formatPoints(lost)}`,
          label: `Series in ${record.season}`,
          today: true,
        }
      : undefined,
  ].filter((f): f is ShareFact => !!f);
  // A line-up of two to seven is a line-up; more is a club's whole list, and says less.
  const lineup =
    roster.length >= 2 && roster.length <= 7 ? roster.map((p) => plain(p)).join(" · ") : undefined;
  return {
    kind: "team",
    title: `${hero.name} · ${game}`,
    description: `${said(
      hero.name,
      place,
      rank ? `#${rank} in Kiming's ${game} rating` : undefined,
      next ? `Next: ${next.against}, ${utc(next.at)}` : undefined,
      record ? `${formatPoints(record.won)}–${formatPoints(lost)} in ${record.season}` : undefined,
      lineup ? `Line-up: ${lineup.replaceAll(" · ", ", ")}` : undefined,
    )}.`,
    alt: `${hero.name}, ${game}${rank ? `: #${rank} in Kiming's rating` : ""}${next ? `, next vs ${next.against}` : ""}`,
    eyebrow: said(game, place),
    hero: { ...hero, line: undefined },
    sub: lineup,
    facts,
  };
}

async function playerCard(r: Reader, c: Competitor & { kind: "player" }): Promise<ShareCard> {
  const discipline = await r.discipline(c.discipline);
  const game = discipline?.name ?? "";
  const hero = faceOf(c);
  const teamId = await r.teamNow(c.id);
  const team = teamId ? await r.competitor(teamId) : undefined;
  // A chess player signed to an esports organisation plays for it (Team Liquid, Falcons).
  const org =
    !team && c.orgId ? (await r.organizations()).find((o) => o.id === c.orgId) : undefined;
  const club = team ? plain(team) : org?.name;
  const country = countryName(c.country);
  const role = roleName(c.role);
  const rating = c.rating
    ? { value: String(c.rating.value), label: `${c.rating.system} rating` }
    : undefined;
  const facts: ShareFact[] = [
    rating,
    club
      ? { value: club, label: c.discipline === "chess" ? "Plays for" : "Team", image: markOf(team) }
      : undefined,
    role && !rating ? { value: role, label: "Role" } : undefined,
    country ? { value: country, label: "Country" } : undefined,
  ]
    .filter((f): f is ShareFact => !!f)
    .slice(0, 3);
  const name = c.name && c.name !== c.handle ? c.name : undefined;
  const sub = said(name, c.title);
  return {
    kind: "player",
    type: "profile",
    title: `${hero.name} · ${game}`,
    description: `${said(
      name ? `${hero.name} (${name})` : hero.name,
      c.title,
      club,
      role,
      country,
      rating ? `${rating.label} ${rating.value}` : undefined,
      game,
    )}.`,
    alt: [hero.name, club, role, country, rating && `${rating.label} ${rating.value}`, game]
      .filter(Boolean)
      .join(", "),
    eyebrow: game,
    hero: { ...hero, line: undefined },
    sub: sub || undefined,
    facts,
  };
}

export async function competitorCard(r: Reader, id: string): Promise<ShareCard | null> {
  const c = await r.competitor(id);
  if (!c) return null;
  return c.kind === "team" ? teamCard(r, c) : playerCard(r, c);
}
