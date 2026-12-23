import "./compare.css";

import { type CSSProperties, useMemo, useState } from "react";
import { usePlayerHistory } from "~/data/history";
import { useHistory, useMeetings } from "~/data/meetings";
import { useRatingsOf } from "~/data/ratings";
import { Back } from "~/parts/back";
import { Waiting } from "~/ui/waiting";
import { useKeepsBack } from "~/viewer/hidden-scores";
import { Card } from "./card";
import { ChessCompare } from "./chess";
import { type CompareSearch, useChoose } from "./choose";
import { allMeetings, veiledMeetings, withArchive } from "./meetings";
import { type Option, suggestionsFor, useTop } from "./options";
import { OrgCompare } from "./orgs";
import { usePair } from "./pair";
import { Picker } from "./picker";
import { type LaneGame, laneMeetings, PlayersCompare } from "./players";
import { colours, finishedOf, groundOf, linesOf, matesOf, type Mode } from "./subject";
import { tallyBetween } from "./tally";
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
  const { board, asked, A, B, second, known, fide, people, waiting } = usePair(a, b);
  const { atlas } = board;
  const [ca, cb] = known;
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
  const top = useTop(!a || !b || changing !== undefined, a, A);
  const keepsBack = useKeepsBack(atlas);
  const choose = useChoose();
  if (waiting) return <Waiting inner at="compare" />;

  // While the viewer hides results of either, nothing that adds results up is shown: the
  // meetings and the history read from the store are not veiled.
  const hide = keepsBack([...groundOf(atlas, ca), ...groundOf(atlas, cb)]);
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
  const tally =
    A && B && !apart ? tallyBetween(board, A, B, { met, lane, matches: matchesA }) : undefined;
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
            ? second && A
              ? `${second.name} cannot be compared with ${A.name}`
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
          fide={fide}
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
