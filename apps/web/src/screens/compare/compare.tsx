import "./compare.css";

import { type CSSProperties, useMemo, useState } from "react";
import type { Competitor, DisciplineId, Match } from "@bearing/domain";
import { useFidePlayer } from "~/data/fide";
import { usePlayerHistory } from "~/data/history";
import { useHistory, useMeetings } from "~/data/meetings";
import { FIRST, useRatingsOf, useTopRatings } from "~/data/ratings";
import { useAtHome, useTeamHistory } from "~/data/rosters";
import { useArchived, useDetailed } from "~/data/world/archive";
import { Back } from "~/parts/back";
import { Waiting } from "~/ui/waiting";
import { type Board, useBoard } from "~/view/board";
import { peopleOf } from "~/view/lineup";
import { summarize } from "~/view/match";
import { withheldOf } from "~/viewer/hidden-scores";
import { usePrefs } from "~/viewer/prefs";
import { Card } from "./card";
import { ChessCompare } from "./chess";
import { type CompareSearch, useChoose } from "./choose";
import type { Tally } from "./duel";
import { allMeetings, tallyOf, veiledMeetings, withArchive } from "./meetings";
import { type Option, suggestionsFor } from "./options";
import { OrgCompare } from "./orgs";
import { Picker } from "./picker";
import { type LaneGame, laneMeetings, PlayersCompare } from "./players";
import { sharedRaces } from "./races";
import {
  colours,
  finishedOf,
  groundOf,
  linesOf,
  matesOf,
  type Mode,
  type PeopleOf,
  subjectOf,
  teamOf,
} from "./subject";
import { TeamsCompare } from "./teams";

export function ComparePage({ a, b: asked, k }: CompareSearch) {
  // One against itself is one chosen, and the other still to choose.
  const b = asked === a ? undefined : asked;
  if (k === "org") return <OrgCompare a={a} b={b} />;
  return <PeopleCompare a={a} b={b} />;
}

const NONE: string[] = [];

function PeopleCompare({ a, b }: { a?: string; b?: string }) {
  // The side being changed. Both stay as they are until another is chosen.
  const [changing, setChanging] = useState<0 | 1 | undefined>();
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
  const teams = A?.kind === "team";
  const chess = A?.game === "chess";
  // Meetings of two sides are of teams, and of chess players, who are sides themselves.
  const meetings = useMeetings(atlas, A && (teams || chess) ? A.id : null, B ? B.id : null);
  // Two chess players: every game between them the archive has.
  const played = usePlayerHistory(chess && A && B ? A.id : "");
  const pastA = useHistory(teams && A ? A.id : undefined);
  const pastB = useHistory(teams && B ? B.id : undefined);
  const { ratings, places: ranked } = useRatingsOf(
    useMemo(() => (teams ? asked : NONE), [teams, asked]),
  );
  // The first places of Kiming's ratings, to offer: the chosen team's game, or with nothing
  // chosen the three games with most to compare. Always three asks, so the hooks stay in order;
  // a game Kiming does not rate asks nothing.
  const offer = !a || !b || changing !== undefined;
  const topA = useTopRatings(
    !offer ? "" : A?.game && !chess && A.game !== "trackmania" ? A.game : a ? "" : "cs2",
    FIRST,
  );
  const topB = useTopRatings(offer && !a ? "lol" : "", FIRST);
  const topC = useTopRatings(offer && !a ? "rocket-league" : "", FIRST);
  const prefs = usePrefs();
  const choose = useChoose();
  const waiting =
    (!!a && !A && (archived.loading || fa.waiting)) ||
    (!!b && !B0 && (archived.loading || fb.waiting));
  if (waiting) return <Waiting inner at="compare" />;

  // While the viewer hides results of either, nothing that adds results up is shown: the
  // meetings and the history read from the store are not veiled.
  const withheld = withheldOf(atlas);
  const involved = [...groundOf(atlas, ca), ...groundOf(atlas, cb)];
  const hide =
    prefs.scores === "all" ||
    involved.some(
      (id) => withheld.has(id) || (prefs.scores === "followed" && atlas.followsCompetitor(id)),
    );
  // A meeting kept back hides every count of the two, as a hidden result does on their pages.
  const hidden = hide || (!!a && !!b && veiledMeetings(atlas, a, b).length > 0);
  // The one the other is chosen for: the first, or the second where the first is to be changed
  // or was not found.
  const kept = changing === 0 || !A ? B : A;
  const mode: Mode = kept?.game
    ? { kind: kept.kind as "team" | "player", game: kept.game }
    : { kind: "any" };
  const [colA, colB] = colours(A?.side, B?.side);
  const style = { "--ca": colA, "--cb": colB } as CSSProperties;
  const matchesA = finishedOf(atlas, groundOf(atlas, ca)).filter((m) => !m.veiled);
  const matchesB = finishedOf(atlas, groundOf(atlas, cb)).filter((m) => !m.veiled);
  const lane = A && B && !teams && !chess ? laneMeetings(matchesA, A.id, B.id) : ([] as LaneGame[]);
  // Two of one team have no games against each other; what they have is their games together.
  const mates = A && B && !teams && !chess ? matesOf(atlas, A.id, B.id) : undefined;
  const met = chess
    ? withArchive(allMeetings(atlas, meetings, A?.id, B?.id), played.games, B?.id)
    : allMeetings(atlas, meetings, A?.id, B?.id);
  // Player against player is known only of the matches at hand: with none among them nothing is
  // said, for their teams may have met many times.
  const apart = !teams && !chess && A?.game !== "trackmania" && !lane.length && !mates;
  const tally: Tally | undefined =
    A && B && !apart
      ? teams || chess
        ? tallyOf(met)
        : {
            n: lane.length,
            a: lane.filter((g) => g.won === 0).length,
            b: lane.filter((g) => g.won === 1).length,
            unit: atlas
              .discipline(A.game as DisciplineId)
              .unit[lane.length === 1 ? "one" : "many"].toLowerCase(),
          }
      : undefined;
  // Drivers of one field have no games against each other: who came in ahead is counted.
  if (tally && A && B && A.game === "trackmania") {
    const shared = sharedRaces(board, matchesA, A.id, B.id);
    tally.n = shared.length;
    tally.a = shared.filter((x) => x.places[0] < x.places[1]).length;
    tally.b = shared.length - tally.a;
    tally.unit = shared.length === 1 ? "race" : "races";
  }
  if (tally && teams) tally.unit = tally.n === 1 ? "meeting" : "meetings";
  if (tally && chess) tally.unit = tally.n === 1 ? "game" : "games";
  // None on record can only be said once the archive has answered.
  const unread =
    !chess || !A || !B
      ? undefined
      : played.state === "waiting"
        ? "Looking up their games"
        : played.state === "failed"
          ? "The archive of games did not answer"
          : undefined;
  const pick = (o: Option) => {
    setChanging(undefined);
    if (o.kind === "organization") choose({ a: o.id, k: "org" });
    else if (!A || changing === 0) choose({ a: o.id, ...(B && { b: B.id }) });
    else choose({ a: A.id, b: o.id });
  };
  const top = [...(topA ?? []), ...(topB ?? []), ...(topC ?? [])].filter((r) => !r.kept);
  const people: PeopleOf = (id) => peopleOf(atlas, id, squads.get(id));
  const suggest = suggestionsFor(atlas, A, ca, top, people);
  const places = new Map(top.map((r) => [r.team, r.rank]));

  return (
    <div className="bx-cmp" style={style}>
      <Back />
      <Card
        style={style}
        A={A}
        B={B}
        tally={tally}
        none={mates ?? unread}
        lost={[
          a && !A ? "The one in this link was not found" : undefined,
          b && !B
            ? B0 && A
              ? `${B0.name} cannot be compared with ${A.name}`
              : "The one in this link was not found"
            : undefined,
        ]}
        now={
          A && B && (teams || chess)
            ? atlas
                .live()
                .find(
                  (m) =>
                    m.sides.some((x) => x.competitorId === A.id) &&
                    m.sides.some((x) => x.competitorId === B.id),
                )?.id
            : undefined
        }
        hide={hidden}
        onSwap={A && B && changing === undefined ? () => choose({ a: B.id, b: A.id }) : undefined}
        changing={changing}
        onChange={A ? setChanging : undefined}
      />
      {!A || !B || changing !== undefined ? (
        <Picker
          // Begun anew for each choice, so that the word searched for does not stay behind.
          key={`${changing ?? "first"} ${A?.id ?? ""} ${B?.id ?? ""}`}
          atlas={atlas}
          mode={mode}
          exclude={[A?.id ?? "", B?.id ?? ""]}
          suggest={
            kept !== A
              ? suggestionsFor(atlas, B, cb, top, people).filter((o) => o.id !== A?.id)
              : changing === 0
                ? suggestionsFor(atlas, undefined, undefined, top, people)
                : suggest.filter((o) => o.id !== B?.id)
          }
          places={places}
          onPick={pick}
          onCancel={changing !== undefined ? () => setChanging(undefined) : undefined}
          title={
            kept
              ? `Compare ${kept.name} with`
              : "Compare two teams, two players or two organisations"
          }
        />
      ) : teams ? (
        <TeamsCompare
          board={board}
          A={A}
          B={B}
          met={met}
          hide={hidden}
          people={people}
          past={[pastA, pastB]}
          ratings={[ratings.get(A.id), ratings.get(B.id)]}
          places={[A, B].map((x) => ratings.get(x.id)?.rank ?? ranked.get(x.id))}
        />
      ) : chess ? (
        <ChessCompare
          board={board}
          A={A}
          B={B}
          met={met}
          hide={hidden}
          fide={[fa.player, fb.player]}
          matches={[matchesA, matchesB]}
        />
      ) : (
        <PlayersCompare
          board={board}
          A={A}
          B={B}
          lane={lane}
          hide={hidden}
          matches={[linesOf(atlas, ca), linesOf(atlas, cb)]}
        />
      )}
    </div>
  );
}
