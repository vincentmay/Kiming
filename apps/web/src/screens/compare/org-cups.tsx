import { Link } from "@tanstack/react-router";
import { useMemo } from "react";
import { type Atlas, ordinal } from "@bearing/domain";
import { type ClubLine, clubTable } from "@bearing/domain/seasons";
import { useSeasonBook, useSeasons } from "~/data/seasons";
import { answersTo, type Org } from "~/view/orgs";
import { Duel, Heads } from "./duel";
import type { Subject } from "./subject";

/** One Club Championship and where each of the two stands in it. */
interface CupRow {
  season: string;
  name: string;
  lines: [ClubLine | undefined, ClubLine | undefined];
  finals: [
    { rank: number; prize: number } | undefined,
    { rank: number; prize: number } | undefined,
  ];
}

/** The Club Championships either of the two is in. */
export function useCupRows(
  atlas: Atlas,
  now: number,
  orgs: [Org | undefined, Org | undefined],
): CupRow[] {
  const book = useSeasonBook();
  const seasons = useMemo(() => (book ?? []).filter((s) => s.clubs), [book]);
  const read = useSeasons(atlas, seasons, now);
  return useMemo(
    () =>
      read.reads.flatMap((r): CupRow[] => {
        const rules = r.season.clubs!;
        const table = clubTable(r, read.atlas);
        const lineOf = (org: Org | undefined) =>
          org
            ? table.find((l) => l.key === org.id || answersTo(org, l.name) || answersTo(org, l.key))
            : undefined;
        const finalOf = (org: Org | undefined, line: ClubLine | undefined) =>
          org ? (rules.final?.find((f) => answersTo(org, f.club)) ?? line?.final) : undefined;
        const lines = [lineOf(orgs[0]), lineOf(orgs[1])] as [
          ClubLine | undefined,
          ClubLine | undefined,
        ];
        const finals = [finalOf(orgs[0], lines[0]), finalOf(orgs[1], lines[1])] as CupRow["finals"];
        if (!lines.some(Boolean) && !finals.some(Boolean)) return [];
        return [{ season: r.season.id, name: r.season.name, lines, finals }];
      }),
    [read.reads, read.atlas, orgs],
  );
}

/** Where the two came in each Club Championship. */
export function OrgCups({ cups, A, B }: { cups: CupRow[]; A: Subject; B: Subject }) {
  return (
    <div>
      <h2 className="bx-h2">Club Championship</h2>
      <div className="bx-panel bx-cmp-pad">
        <Heads A={A} B={B} />
        {cups.map((c) => (
          <Link
            key={c.season}
            to="/season/$seasonId"
            params={{ seasonId: c.season }}
            className="bx-cmp-cup"
          >
            <Duel
              label={c.name.replace(/^Esports World Cup/, "EWC")}
              a={c.finals[0]?.rank}
              b={c.finals[1]?.rank}
              lower
              bare
              show={(n) => ordinal(n)}
              // Kiming's partial points only until the official places are out.
              sub={
                c.finals[0] || c.finals[1]
                  ? undefined
                  : [
                      c.lines[0]
                        ? `${c.lines[0].points.toLocaleString("en")} points so far`
                        : undefined,
                      c.lines[1]
                        ? `${c.lines[1].points.toLocaleString("en")} points so far`
                        : undefined,
                    ]
              }
            />
          </Link>
        ))}
      </div>
    </div>
  );
}
