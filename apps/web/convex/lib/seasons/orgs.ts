import { DAY } from "@bearing/domain/days";
import { clubKey } from "@bearing/domain/seasons";

// ---- Organisations: their teams and their marks ----

/** Teams read for one organisation's name at most. */
export const ORG_CANDIDATES = 40;

/**
 * Whether a team plays for an organisation, by the name it plays under made plain the way the
 * Club Championship reads it (`clubKey`): "Liquid" and "Team Liquid" are Team Liquid's;
 * "Spirit Academy" and "Vitality.Bee" are not their organisations'. The same rule as the
 * screens' (`apps/web/src/view/orgs.ts`).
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

/** An organisation without a mark is asked for one on PandaScore again after this long. */
export const ORG_MARK_AGAIN = 30 * DAY;

/**
 * Marks for the organisations none of whose teams Kiming has, from PandaScore's teams in every
 * game it covers (Valorant, Dota 2, mobile games…), found by the organisation's name: one
 * request per organisation, at most once a month.
 */
export async function orgMarksElsewhere(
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
