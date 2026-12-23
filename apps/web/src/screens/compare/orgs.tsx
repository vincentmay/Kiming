import { type CSSProperties, useMemo, useState } from "react";
import type { Team } from "@bearing/domain";
import { useMeetings } from "~/data/meetings";
import { useRatingsOf } from "~/data/ratings";
import { Back } from "~/parts/back";
import { Waiting } from "~/ui/waiting";
import { useBoard } from "~/view/board";
import { type Org, orgById, orgSide, teamsOf, useOrgWorld } from "~/view/orgs";
import { useKeepsBack } from "~/viewer/hidden-scores";
import { Card } from "./card";
import { useChoose } from "./choose";
import type { Tally } from "./duel";
import { HeadToHeadList } from "./head-to-head";
import { allMeetings, tallyOf } from "./meetings";
import { orgSuggestions } from "./options";
import { OrgCups, useCupRows } from "./org-cups";
import { GAMES, OrgGames } from "./org-games";
import { Picker } from "./picker";
import { colours, type Subject } from "./subject";

export function OrgCompare({ a, b }: { a?: string; b?: string }) {
  const [changing, setChanging] = useState<0 | 1 | undefined>();
  const base = useBoard();
  const first = useOrgWorld(base.atlas, a);
  const second = useOrgWorld(first.atlas, b);
  const atlas = second.atlas;
  const orgA = a ? orgById(atlas, a) : undefined;
  const orgB = b ? orgById(atlas, b) : undefined;
  const teamsA = useMemo(() => (orgA ? teamsOf(atlas, orgA) : []), [atlas, orgA]);
  const teamsB = useMemo(() => (orgB ? teamsOf(atlas, orgB) : []), [atlas, orgB]);
  const rated = useRatingsOf(
    useMemo(() => [...teamsA, ...teamsB].map((t) => t.id), [teamsA, teamsB]),
  );
  const orgs = useMemo(() => [orgA, orgB] as [Org | undefined, Org | undefined], [orgA, orgB]);
  const cups = useCupRows(atlas, base.now, orgs);
  // Their teams of one game against each other: one pair for each game, always one ask a game,
  // so that the hooks stay in order; a game without a pair asks nothing.
  const pairs = GAMES.map((g) => {
    const x = teamsA.find((t) => t.discipline === g);
    const y = teamsB.find((t) => t.discipline === g);
    return x && y ? ([x, y] as const) : undefined;
  });
  const m0 = useMeetings(atlas, pairs[0]?.[0].id ?? null, pairs[0]?.[1].id ?? null);
  const m1 = useMeetings(atlas, pairs[1]?.[0].id ?? null, pairs[1]?.[1].id ?? null);
  const m2 = useMeetings(atlas, pairs[2]?.[0].id ?? null, pairs[2]?.[1].id ?? null);
  const m3 = useMeetings(atlas, pairs[3]?.[0].id ?? null, pairs[3]?.[1].id ?? null);
  const m4 = useMeetings(atlas, pairs[4]?.[0].id ?? null, pairs[4]?.[1].id ?? null);
  const m5 = useMeetings(atlas, pairs[5]?.[0].id ?? null, pairs[5]?.[1].id ?? null);
  const m6 = useMeetings(atlas, pairs[6]?.[0].id ?? null, pairs[6]?.[1].id ?? null);
  const m7 = useMeetings(atlas, pairs[7]?.[0].id ?? null, pairs[7]?.[1].id ?? null);
  const keepsBack = useKeepsBack(atlas);
  const choose = useChoose();
  if ((a && !orgA && (first.loading || base.loading)) || (b && !orgB && second.loading))
    return <Waiting inner at="compare" />;
  const side = (org: Org | undefined, teams: Team[]): Subject | undefined =>
    org
      ? {
          id: org.id,
          kind: "organization",
          name: org.name,
          side: orgSide(atlas, org, teams),
          to: { kind: "organization", id: org.id },
        }
      : undefined;
  const A = side(orgA, teamsA);
  const B = side(orgB, teamsB);
  const [colA, colB] = colours(A?.side, B?.side);
  const byGame = GAMES.map((game, i) => ({
    game,
    met: allMeetings(
      atlas,
      [m0, m1, m2, m3, m4, m5, m6, m7][i] ?? [],
      pairs[i]?.[0].id,
      pairs[i]?.[1].id,
    ).map((m) => ({ ...m, game })),
  }));
  const met = byGame.flatMap((g) => g.met);
  const hide =
    keepsBack([...teamsA, ...teamsB].map((t) => t.id)) || met.some((m) => !m.score.length);
  const tally: Tally | undefined =
    A && B ? { ...tallyOf(met), unit: met.length === 1 ? "meeting" : "meetings" } : undefined;
  const chips = (teams: Team[]) =>
    teams.length ? (
      <span className="bx-cmp-games">
        {[...new Set(teams.map((t) => atlas.discipline(t.discipline).short))].map((g) => (
          <em key={g}>{g}</em>
        ))}
      </span>
    ) : null;
  const suggest = orgSuggestions(atlas, orgA);

  const style = { "--ca": colA, "--cb": colB } as CSSProperties;
  return (
    <div className="bx-cmp" style={style}>
      <Back />
      <Card
        style={style}
        A={A}
        B={B}
        tally={tally}
        hide={hide}
        extra={[chips(teamsA), chips(teamsB)]}
        onSwap={
          A && B && changing === undefined
            ? () => choose({ a: B.id, b: A.id, k: "org" })
            : undefined
        }
        changing={changing}
        onChange={A ? setChanging : undefined}
      />
      {!A || !B || changing !== undefined ? (
        <Picker
          // Begun anew for each choice, so that the word searched for does not stay behind.
          key={`${changing ?? "first"} ${A?.id ?? ""} ${B?.id ?? ""}`}
          atlas={atlas}
          mode={{ kind: "organization" }}
          exclude={[A?.id ?? "", B?.id ?? ""]}
          suggest={suggest.filter((o) => o.id !== A?.id && o.id !== B?.id)}
          onPick={(o) => {
            setChanging(undefined);
            choose(
              !A || changing === 0
                ? { a: o.id, ...(B && { b: B.id }), k: "org" }
                : { a: A.id, b: o.id, k: "org" },
            );
          }}
          onCancel={changing !== undefined ? () => setChanging(undefined) : undefined}
          title={
            (!A || changing === 0) && B
              ? `Compare ${B.name} with`
              : A && changing !== 0
                ? `Compare ${A.name} with`
                : "Compare two organisations"
          }
        />
      ) : (
        <>
          <div className="bx-cmp-grid">
            <OrgGames
              atlas={atlas}
              A={A}
              B={B}
              teams={[teamsA, teamsB]}
              byGame={byGame}
              rated={rated}
              hide={hide}
            />
            {cups.length ? <OrgCups cups={cups} A={A} B={B} /> : null}
          </div>
          {met.length ? (
            <HeadToHeadList board={{ ...base, atlas }} A={A} B={B} met={met} hide={hide} />
          ) : null}
        </>
      )}
    </div>
  );
}
