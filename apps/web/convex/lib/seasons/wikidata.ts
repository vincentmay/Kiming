import { type Infer, v } from "convex/values";
import { CLUB_ORGS, clubKey } from "@bearing/domain/seasons";

export const member = v.object({
  fide: v.number(),
  orgId: v.string(),
  from: v.optional(v.string()),
  to: v.optional(v.string()),
});

/** Wikidata: chess players (by FIDE number) who are members of an esports team, and when. */
export const WIKIDATA = `SELECT ?fide ?teamLabel ?start ?end WHERE {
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
