import { Link } from "@tanstack/react-router";
import { type CSSProperties, useMemo, useState } from "react";
import { type Atlas, type DisciplineId, ordinal, type Team } from "@bearing/domain";
import { type ClubLine, clubTable } from "@bearing/domain/seasons";
import { useMeetings } from "~/data/meetings";
import { useRatingsOf } from "~/data/ratings";
import { useSeasonBook, useSeasons } from "~/data/seasons";
import { Back } from "~/parts/back";
import { Go } from "~/parts/go";
import { Disc } from "~/parts/marks/disc";
import { Waiting } from "~/ui/waiting";
import { useBoard } from "~/view/board";
import { answersTo, type Org, orgById, orgSide, teamsOf, useOrgWorld } from "~/view/orgs";
import { rankingLabel, rankOf } from "~/view/ranking/systems";
import { sideOf } from "~/view/side";
import { withheldOf } from "~/viewer/hidden-scores";
import { usePrefs } from "~/viewer/prefs";
import { Card } from "./card";
import { useChoose } from "./choose";
import { Duel, Heads, type Tally } from "./duel";
import { HeadToHeadList } from "./head-to-head";
import { allMeetings, type Met, tallyOf } from "./meetings";
import { orgSuggestions } from "./options";
import { Picker } from "./picker";
import { colours, type Subject } from "./subject";

// ---------------------------------------------------------------------------------------------
// Organisations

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

function useCupRows(atlas: Atlas, now: number, orgs: [Org | undefined, Org | undefined]): CupRow[] {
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

const GAMES: DisciplineId[] = [
  "cs2",
  "lol",
  "valorant",
  "dota2",
  "r6siege",
  "rocket-league",
  "trackmania",
  "chess",
];

/** Where a team stands: Valve's world ranking, or Kiming's place. */
function placeOf(atlas: Atlas, team: Team, kiming: number | undefined) {
  const world = rankOf(atlas, team.discipline, team.id);
  return { world, kiming };
}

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
  const { ratings, places } = useRatingsOf(
    useMemo(() => [...teamsA, ...teamsB].map((t) => t.id), [teamsA, teamsB]),
  );
  const standing = (id: string) => ratings.get(id)?.rank ?? places.get(id);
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
  const prefs = usePrefs();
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
  const withheld = withheldOf(atlas);
  const all = [...teamsA, ...teamsB].map((t) => t.id);
  const hiding =
    prefs.scores === "all" ||
    all.some(
      (id) => withheld.has(id) || (prefs.scores === "followed" && atlas.followsCompetitor(id)),
    );
  const byGame = GAMES.map((game, i) => ({
    game,
    pair: pairs[i],
    met: allMeetings(
      atlas,
      [m0, m1, m2, m3, m4, m5, m6, m7][i] ?? [],
      pairs[i]?.[0].id,
      pairs[i]?.[1].id,
    ).map((m) => ({ ...m, game })),
  }));
  const met = byGame.flatMap((g) => g.met);
  const hide = hiding || met.some((m) => !m.score.length);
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
  const games = GAMES.filter(
    (g) => teamsA.some((t) => t.discipline === g) || teamsB.some((t) => t.discipline === g),
  );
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
            <div>
              <h2 className="bx-h2">
                Game by game
                <small>{games.length} games</small>
              </h2>
              <div className="bx-panel bx-cmp-pad">
                <Heads A={A} B={B} />
                {games.map((g) => {
                  const x = teamsA.find((t) => t.discipline === g);
                  const y = teamsB.find((t) => t.discipline === g);
                  const px = x ? placeOf(atlas, x, standing(x.id)) : undefined;
                  const py = y ? placeOf(atlas, y, standing(y.id)) : undefined;
                  // One system for both, so that the places can be set against each other:
                  // Kiming's rating where it places either, else the game's own ranking.
                  const kiming = px?.kiming !== undefined || py?.kiming !== undefined;
                  const world = !kiming && (px?.world !== undefined || py?.world !== undefined);
                  const nx = world ? px?.world : px?.kiming;
                  const ny = world ? py?.world : py?.kiming;
                  const points = (t: Team | undefined) => {
                    const r = t && kiming ? ratings.get(t.id) : undefined;
                    return r ? Math.round(r.rating) : undefined;
                  };
                  const pm = byGame.find((b) => b.game === g) ?? { met: [] as Met[] };
                  return (
                    <div key={g} className="bx-cmp-og">
                      <OrgTeam team={x} atlas={atlas} />
                      <Duel
                        label={
                          <>
                            {atlas.discipline(g).name}
                            <span className="bx-cmp-sys">
                              {world
                                ? rankingLabel(atlas, g)
                                : nx || ny
                                  ? "Kiming rating"
                                  : "Not ranked"}
                            </span>
                          </>
                        }
                        a={nx}
                        b={ny}
                        lower
                        bare
                        none
                        show={(n) => `#${n}`}
                        sub={[points(x), points(y)]}
                      />
                      <OrgTeam team={y} atlas={atlas} end />
                      {pm.met.length && !hide ? (
                        <span className="bx-cmp-ogm">
                          <b data-s="a">{pm.met.filter((m) => m.winner === 0).length}</b>
                          <small>
                            {pm.met.length} {pm.met.length === 1 ? "meeting" : "meetings"}
                          </small>
                          <b data-s="b">{pm.met.filter((m) => m.winner === 1).length}</b>
                        </span>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
            {cups.length ? (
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
            ) : null}
          </div>
          {met.length ? (
            <HeadToHeadList board={{ ...base, atlas }} A={A} B={B} met={met} hide={hide} />
          ) : null}
        </>
      )}
    </div>
  );
}

function OrgTeam({ team, atlas, end }: { team?: Team; atlas: Atlas; end?: boolean }) {
  if (!team) return <span className="bx-cmp-ot" data-end={end ? "" : undefined} />;
  return (
    <Go to={{ kind: "team", id: team.id }} className="bx-cmp-ot" data-k={end ? "end" : undefined}>
      <Disc side={sideOf(atlas, team.id)} size={28} />
      <span>{team.name}</span>
    </Go>
  );
}
