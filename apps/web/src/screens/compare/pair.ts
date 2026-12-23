import { useMemo } from "react";
import type { Competitor, Match } from "@bearing/domain";
import { useFidePlayer } from "~/data/fide";
import { useAtHome, useTeamHistory } from "~/data/rosters";
import { useArchived, useDetailed } from "~/data/world/archive";
import { type Board, useBoard } from "~/view/board";
import { peopleOf } from "~/view/lineup";
import { summarize } from "~/view/match";
import { finishedOf, groundOf, type PeopleOf, subjectOf, teamOf } from "./subject";

const NONE: string[] = [];

/**
 * The two teams or players of the address, read as far as Kiming has them: from the archive where
 * the matches at hand do not know them, from FIDE's list, and with who is in each team now.
 */
export function usePair(a: string | undefined, b: string | undefined) {
  const base = useBoard();
  const asked = useMemo(() => [a, b].filter((x): x is string => !!x), [a, b]);
  const archived = useArchived(base.atlas, NONE, asked);
  const fa = useFidePlayer(a ?? "");
  const fb = useFidePlayer(b ?? "");
  const first = useAtHome(archived.atlas, a, b);
  const ca = a ? first.competitor(a) : undefined;
  const cb0 = b ? first.competitor(b) : undefined;
  // The second must be of the first's kind and game; another is left out, and asked for again.
  const fits = (c: Competitor | undefined) =>
    !ca || !c || (c.kind === ca.kind && c.discipline === ca.discipline);
  const cb = fits(cb0) ? cb0 : undefined;
  const ids = useMemo(() => {
    const out: string[] = [];
    for (const c of [ca, cb])
      out.push(
        ...finishedOf(first, groundOf(first, c))
          .slice(0, 90)
          .map((m) => m.id),
      );
    return out;
  }, [first, ca, cb]);
  // League: who is in a team now, as Leaguepedia keeps it and as the teams' pages show it.
  const lol = (x: Competitor | undefined) =>
    x?.discipline !== "lol" ? undefined : x.kind === "team" ? x.id : teamOf(first, x.id)?.id;
  const homeA = useTeamHistory(first, lol(ca));
  const homeB = useTeamHistory(homeA.atlas, lol(cb));
  const squads = new Map([
    [lol(ca), homeA.squad],
    [lol(cb), homeB.squad],
  ]);
  const detailed = useDetailed(homeB.atlas, ids);
  const atlas = detailed.atlas;
  const board: Board = useMemo(
    () => ({
      ...base,
      atlas,
      view: (m: Match) => summarize(atlas, m, base.now, base.times),
    }),
    [base, atlas],
  );
  const A = a ? subjectOf(atlas, a, fa.player) : undefined;
  const B0 = b ? subjectOf(atlas, b, fb.player) : undefined;
  const B = B0 && (!A || (B0.kind === A.kind && B0.game === A.game)) ? B0 : undefined;
  const people: PeopleOf = (id) => peopleOf(atlas, id, squads.get(id));
  return {
    board,
    asked,
    A,
    B,
    /** The second as asked for, whether or not it can be compared with the first. */
    second: B0,
    known: [ca, cb] as const,
    fide: [fa.player, fb.player] as [typeof fa.player, typeof fb.player],
    people,
    waiting:
      (!!a && !A && (archived.loading || fa.waiting)) ||
      (!!b && !B0 && (archived.loading || fb.waiting)),
  };
}
