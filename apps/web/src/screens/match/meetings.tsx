import { Link } from "@tanstack/react-router";
import { formatPoints } from "@bearing/domain";
import type { HistoryGame } from "@bearing/domain/chess-history";
import { dayOrdinal } from "@bearing/domain/positions";
import { hintGame, usePlayerHistory } from "~/data/history";
import { type Meeting, useMeetings } from "~/data/meetings";
import { archivedMeetings } from "~/parts/chess/meetings";
import { Disc } from "~/parts/marks/disc";
import { Later } from "~/parts/score/score";
import { Block } from "~/ui/block";
import { Meta } from "~/ui/facts";
import { useFold } from "~/ui/kept";
import { ShowAll } from "~/ui/show-all";
import type { Board } from "~/view/board";
import { dayLabel } from "~/view/history-days";
import type { MatchView } from "~/view/match";
import { counted } from "~/view/words";
import { useHidesPast } from "~/viewer/hidden-scores";
import { inked } from "./lineups";

/** How many meetings are listed before the rest is asked for. */
const SOME = 6;

/** The pace of an archive game, where it is not the usual one. */
const PACE: Record<string, string> = { r: "Rapid", b: "Blitz" };

/** The day of an archived game, written as the days beside it are: "11 Jul 2023". */
const archivedDay = (day: string) => {
  const said = dayLabel(day);
  return [said.day, said.year].filter(Boolean).join(" ");
};

/**
 * How the two sides have done against each other before: the count of who won, and their
 * latest meetings. For teams it reaches back years; two chess players' are every game between
 * them on record, those of these weeks' events and before them the archive's.
 */
export function Meetings({ view, board }: { view: MatchView; board: Board }) {
  const [a, b] = view.sides;
  const near = useMeetings(board.atlas, a?.id ?? null, b?.id ?? null, view.match.id);
  const chess = view.discipline.id === "chess" && view.sides.length === 2 && !!a?.id && !!b?.id;
  const archive = usePlayerHistory(chess ? a.id! : "");
  const [all, setAll] = useFold("meetings");
  const hides = useHidesPast(board.atlas);
  // The count is of all of them or it is wrong: it waits for the archive.
  // Sides that are still open, or kept back, have met nobody: their words are not a team.
  if (view.sides.length !== 2 || !a?.id || !b?.id) return null;
  if (chess && archive.state === "waiting") return null;
  const days = new Set(
    board.atlas.world.matches
      .filter((m) => [a.id, b.id].every((id) => m.sides.some((s) => s.competitorId === id)))
      .map((m) => m.scheduledAt.slice(0, 10)),
  );
  const today = dayOrdinal(view.match.scheduledAt.slice(0, 10), false);
  const past = hides(a.id) || hides(b.id);
  // Kept back like every other result: that they met is said, how it ended is not.
  const kept = board.atlas.world.matches.filter(
    (m) =>
      m.veiled &&
      m.status === "finished" &&
      m.id !== view.match.id &&
      m.scheduledAt < view.match.scheduledAt &&
      [a.id, b.id].every((id) => m.sides.some((s) => s.competitorId === id)),
  );
  const list: (Meeting & { archived?: HistoryGame })[] = [
    ...near,
    ...kept.map((m) => ({
      matchId: m.id,
      at: m.scheduledAt,
      event: board.atlas.tournament(m.tournamentId)?.name ?? "",
      score: [],
    })),
    ...(chess ? archivedMeetings(archive.games, b.id, days) : []).filter(
      (m) => dayOrdinal(m.archived.day, true) < today,
    ),
  ].sort((x, y) => y.at.localeCompare(x.at));
  if (!list.length) return null;
  const secret = new Set(kept.map((m) => m.id));
  const isKept = (m: Meeting) => past || secret.has(m.matchId ?? "");
  // One result of several would read as the whole record: with one hidden, none is counted.
  const counts = !past && !kept.length;
  const wins = [0, 1].map((i) => list.filter((m) => m.winner === i).length) as [number, number];
  const draws = list.length - wins[0] - wins[1];
  const year = String(new Date(board.now).getFullYear());
  const when = (at: string) =>
    at.startsWith(year) ? board.times.date(at) : `${board.times.date(at)} ${at.slice(0, 4)}`;
  const since = list.at(-1)!.at.slice(0, 4);
  // In chess the colours are the pieces' each has in this game, as on the board above; two sides
  // drawn in the same ink are told apart by the second one stepping back.
  const pieces = chess && a.color !== b.color;
  const [one, two] = pieces
    ? [a.color, b.color]
    : [inked(a).color, inked(b).color === inked(a).color ? "var(--ink3)" : b.color];
  return (
    <Block
      cap={view.match.status === "scheduled" ? "Head to head" : "Head to head before this match"}
      aside={`${counted(list.length, chess ? "game" : "meeting")}${
        since === year ? "" : ` since ${since}`
      }${counts && chess && draws ? `, ${draws} drawn` : ""}`}
    >
      {counts ? (
        <div className="bx-mp-h2h" data-pieces={pieces ? "" : undefined}>
          <b>{wins[0]}</b>
          <span aria-hidden>
            <i style={{ flexGrow: wins[0], background: one }} />
            <i style={{ flexGrow: draws, background: "var(--sunk)" }} />
            <i style={{ flexGrow: wins[1], background: two }} />
          </span>
          <b>{wins[1]}</b>
        </div>
      ) : null}
      {(all ? list : list.slice(0, SOME)).map((m, i) => {
        const hidden = isKept(m);
        // In chess White stands first, as 0–1 says who won; elsewhere the winner does.
        const met = chess && m.matchId ? board.atlas.match(m.matchId) : undefined;
        const white = m.archived
          ? m.archived.colour
          : met?.games.length === 1
            ? met.sides[0]?.competitorId === b.id
              ? 1
              : 0
            : undefined;
        const w = hidden ? 0 : (white ?? (m.winner === 1 ? 1 : 0));
        const [first, other] = w === 1 ? [b, a] : [a, b];
        const body = (
          <>
            {hidden ? (
              <Later size="s" />
            ) : m.winner === undefined ? (
              <span className="bx-mp-even" aria-hidden>
                ½
              </span>
            ) : (
              <Disc side={m.winner === 1 ? b : a} size={30} />
            )}
            <span className="bx-mp-t">
              <b>
                {hidden
                  ? `${first.name} vs ${other.name}`
                  : `${first.name} ${formatPoints(m.score[w] ?? 0)}–${formatPoints(m.score[1 - w] ?? 0)} ${other.name}`}
              </b>
              {/* When, then where: the day stays whole and the event's long name gives way. */}
              <small>
                <Meta
                  facts={[
                    m.archived ? archivedDay(m.archived.day) : when(m.at),
                    m.archived ? PACE[m.archived.speed] : "",
                    m.event || (chess ? "Event not on record" : "Meeting"),
                  ]}
                />
              </small>
            </span>
          </>
        );
        return m.archived ? (
          <Link
            key={m.archived.id}
            to="/game/$gameId"
            params={{ gameId: m.archived.id }}
            className="bx-mp-li"
            onClick={() => hintGame(m.archived!)}
          >
            {body}
          </Link>
        ) : m.matchId ? (
          <Link
            key={m.matchId}
            to="/match/$matchId"
            params={{ matchId: m.matchId }}
            className="bx-mp-li"
          >
            {body}
          </Link>
        ) : (
          <div key={`${m.at}-${i}`} className="bx-mp-li">
            {body}
          </div>
        );
      })}
      {list.length > SOME ? (
        <ShowAll
          open={all}
          onChange={setAll}
          count={list.length}
          what={chess ? "games" : "meetings"}
        />
      ) : null}
    </Block>
  );
}
