import { useLocation } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { type Atlas, form, type Match, type PlayerLine, type Squad } from "@bearing/domain";
import { useHistory } from "~/data/meetings";
import { useTeamHistory } from "~/data/rosters";
import { CompareLink } from "~/parts/compare-link";
import { FollowStar } from "~/parts/follow/star";
import { Go } from "~/parts/go";
import { Role } from "~/parts/marks/champion";
import { Disc } from "~/parts/marks/disc";
import { Dots } from "~/parts/score/dots";
import { stranger } from "~/parts/series/maps";
import { Block } from "~/ui/block";
import { fact, type FactIn, Meta } from "~/ui/facts";
import type { Board } from "~/view/board";
import type { Dot } from "~/view/dots";
import { lineupOf, onBench, peopleOf } from "~/view/lineup";
import type { MatchView } from "~/view/match";
import { positionOf } from "~/view/position";
import { memberOf, type SideView } from "~/view/side";
import { usePrefs } from "~/viewer/prefs";
import { DAY } from "@bearing/domain/days";

/** A side's colour as a small dot, beside its name over a panel. */
function Mark({ side }: { side: SideView }) {
  return <i className="bx-mp-dot" style={{ background: side.color }} aria-hidden />;
}

/**
 * Whether the viewer's choice hides the results of someone's matches from before the weeks at
 * hand: those come from the store's history and the archive, which carry no veil of their own.
 */
export function useHidesPast(atlas: Atlas): (id: string | null | undefined) => boolean {
  const { scores } = usePrefs();
  return (id) => scores === "all" || (scores === "followed" && !!id && atlas.followsCompetitor(id));
}

/** How each side has done lately, with the way to follow it, and the two side by side. */
export function Form({ view, board }: { view: MatchView; board: Board }) {
  const known = view.sides.filter((s): s is SideView & { id: string } => !!s.id);
  const [a, b] = known;
  const older = [useHistory(a?.id), useHistory(b?.id)];
  if (!known.length) return null;
  return (
    <Block
      cap={view.match.status === "finished" ? "Form before the match" : "Form"}
      aside={
        known.some((s, i) => form(board.atlas, s.id).length + (older[i]?.length ?? 0) > 1)
          ? "Latest on the right"
          : undefined
      }
    >
      {known.map((side) => (
        <FormRow
          key={side.id}
          side={side}
          board={board}
          // Beside a match that is over, how each side came to it.
          before={view.match.status === "finished" ? view.match.scheduledAt : undefined}
        />
      ))}
      {a && b ? (
        <CompareLink a={a.id} b={b.id} className="bx-mp-li bx-mp-cmp">
          Compare {a.label} and {b.label}
        </CompareLink>
      ) : null}
    </Block>
  );
}

/** A side as drawn on the page's own ground: whoever has the white pieces is not drawn white. */
export function inked(side: SideView): SideView {
  return /^#(fff|000)$|--surface/.test(side.color) ? { ...side, color: "var(--ink)" } : side;
}

/**
 * One side's last five, the latest at the right. For a team the count reaches back past the
 * weeks Bearing keeps as matches, to its earlier series, where those have been looked up.
 */
function FormRow({
  side,
  board,
  before,
}: {
  side: SideView & { id: string };
  board: Board;
  before?: string;
}) {
  const past = useHistory(side.id);
  const kind = board.atlas.competitor(side.id)?.kind === "player" ? "player" : "team";
  const own = form(board.atlas, side.id, 5, before);
  const hides = useHidesPast(board.atlas);
  const hidden =
    hides(side.id) ||
    board.atlas
      .matchesFor(side.id)
      .filter((m) => m.status === "finished" && (!before || m.scheduledAt < before))
      .slice(-5)
      .some((m) => m.veiled);
  // The history has the same series the store has, and the ones before them.
  const earlier = past
    .filter((p) => !board.atlas.match(p.id) && p.won !== undefined && (!before || p.at < before))
    .slice(0, Math.max(0, 5 - own.length))
    .map((p): "W" | "L" => (p.won ? "W" : "L"));
  // With one of the last five hidden, the others are not the last five: nothing is counted.
  const results = hidden ? [] : [...own, ...earlier].reverse();
  const count = (what: "W" | "D") => results.filter((r) => r === what).length;
  const dots: Dot[] = results.map((r) =>
    r === "W"
      ? { k: "won", side: 0, label: "Won" }
      : r === "D"
        ? { k: "shared", label: "Draw" }
        : { k: "open" },
  );
  return (
    <div className="bx-mp-li bx-mp-form">
      <Disc side={side} size={30} />
      <span className="bx-mp-t">
        <b>{side.name}</b>
        <small>
          {results.length > 1
            ? `Won ${count("W")}${count("D") ? `, drew ${count("D")}` : ""} of the last ${results.length}`
            : results.length
              ? `${results[0] === "W" ? "Won" : results[0] === "D" ? "Drew" : "Lost"} the one match on record`
              : hidden
                ? "Results hidden"
                : "No results on record"}
        </small>
      </span>
      {/* A draw is half a dot, filled as far as the point was theirs. */}
      <Dots dots={dots} sides={[inked(side), { ...side, color: "var(--edge)" }]} size={11} fix />
      <FollowStar follow={{ kind, id: side.id }} name={side.name} />
    </div>
  );
}

/** One who played for a team: who, the position they played, and in how many games. */
interface Fielded {
  /** Empty where the source names a player Kiming does not know. */
  id?: string;
  handle: string;
  role?: string;
  /** Games with a line of theirs; none where the line-up comes from the roster. */
  games: number;
  /** On the roster behind those who play. */
  bench?: boolean;
  lines: PlayerLine[];
}

/** How many play for a team at once, in the games where that is fixed. */
const SQUAD: Record<string, number> = {
  lol: 5,
  cs2: 5,
  valorant: 5,
  dota2: 5,
  "rocket-league": 3,
};

const LANES = ["top", "jungle", "mid", "bot", "support"];

const STAFF = /coach|manager|analyst/i;

/**
 * Who played for a team in some matches, from the games' player lines where the source has
 * them. Still to come or under way, today's roster is who is expected, those behind the first
 * five marked. Over and without lines, nobody is named: the store keeps only who is in a team
 * now, not who has left it, so today's roster may not be who played, and a wrong line-up is
 * worse than none. Only days after the end is today's roster still taken, where a full side
 * of it was in the team by then.
 */
function fielded(
  atlas: Atlas,
  matches: Match[],
  teamId: string,
  since: string,
  over: boolean,
  now: number,
  /** The team's squad as Leaguepedia has it (League): newer than the events' own list. */
  squad?: Squad | null,
): Fielded[] | undefined {
  const byKey = new Map<string, Fielded>();
  for (const m of matches) {
    const side = m.sides.findIndex((s) => s.competitorId === teamId);
    if (side < 0) continue;
    for (const g of m.games)
      for (const line of g.lines ?? []) {
        if (line.side !== side) continue;
        const key = line.playerId || `@${(line.handle ?? "").toLowerCase()}`;
        if (key === "@") continue;
        const had = byKey.get(key);
        if (had) {
          had.games += 1;
          had.lines.push(line);
          had.role ??= line.role;
          continue;
        }
        byKey.set(key, {
          id: line.playerId || undefined,
          handle:
            (line.playerId ? atlas.player(line.playerId)?.handle : undefined) ?? line.handle ?? "",
          role: line.role,
          games: 1,
          lines: [line],
        });
      }
  }
  if (byKey.size) {
    const stints = atlas.stints(teamId);
    const people = [...byKey.values()];
    for (const p of people) p.role ??= stints.find((s) => s.playerId === p.id)?.role;
    const lane = (p: Fielded) => {
      const at = LANES.indexOf(positionOf(p.role) ?? "");
      return at < 0 ? LANES.length : at;
    };
    return people.sort(
      (x, y) => lane(x) - lane(y) || y.games - x.games || x.handle.localeCompare(y.handle),
    );
  }
  const { playing, bench } = lineupOf(
    peopleOf(atlas, teamId, over ? undefined : squad).filter(
      (r) => !STAFF.test(r.stint.role) && !(!over && onBench(squad, r.player.id)),
    ),
    atlas.matchesFor(teamId),
  );
  const waiting = new Set(bench);
  const people = [...playing, ...bench];
  const of = (r: (typeof people)[number]): Fielded => ({
    id: r.player.id,
    handle: r.player.handle,
    role: r.stint.role,
    games: 0,
    bench: waiting.has(r) || undefined,
    lines: [],
  });
  if (!over) return people.map(of);
  if (now - Date.parse(since) > 3 * DAY) return undefined;
  const day = since.slice(0, 10);
  const there = people.filter((r) => !r.stint.from || r.stint.from.slice(0, 10) <= day);
  const need = SQUAD[atlas.team(teamId)?.discipline ?? ""];
  return need && there.length >= need ? there.map(of) : undefined;
}

/** Every game played has the players' lines in its own panel, where they are named. */
function listed(view: MatchView): boolean {
  const played = view.match.games.filter((g) => g.status !== "scheduled");
  return !!played.length && played.every((g) => g.lines?.length);
}

/**
 * Who plays for each side, face to face: position against position, each player with their
 * line across the series. Those who played it once it has been played, those expected while it
 * is still to come; a side whose players then are not known is left empty rather than guessed.
 */
export function Lineups({ view, board }: { view: MatchView; board: Board }) {
  const chosen = useLocation({ select: (at) => (at.search as { game?: number }).game });
  const { match } = view;
  // Who is expected is who the teams' own pages list: in League, Leaguepedia's squads.
  const asked = view.discipline.id === "lol" && match.status !== "finished";
  const one = useTeamHistory(board.atlas, (asked && view.sides[0]?.id) || undefined);
  const two = useTeamHistory(one.atlas, (asked && view.sides[1]?.id) || undefined);
  const atlas = two.atlas;
  if (asked && [one, two].some((x, s) => x.loading && view.sides[s]?.id)) return null;
  if (view.discipline.competitor !== "team" || view.sides.length !== 2) return null;
  // Each game's own table names the players already, and so does the one of the game chosen.
  if (listed(view) || (chosen && match.games[chosen - 1]?.lines?.length)) return null;
  const played = match.games.filter((g) => g.lines?.length).length;
  const teams = view.sides.map((side, s) =>
    side.id
      ? (fielded(
          atlas,
          [match],
          side.id,
          match.scheduledAt,
          match.status === "finished",
          board.now,
          [one, two][s]?.squad,
        ) ?? [])
      : [],
  );
  const rows = Math.max(...teams.map((t) => t.length));
  if (!rows) return null;
  const lanes = teams.every((t) => t.every((p) => positionOf(p.role)));
  // The figures stand in each game's own table; here it is who plays.
  const said = (p: Fielded): FactIn[] => [
    // A role that is a lane is drawn between the two; any other is said.
    lanes || /^player$/i.test(p.role ?? "") ? "" : p.role,
    p.bench ? fact.tag("Sub") : "",
    // Someone who played only part of the series says how much of it.
    played > 1 && p.games && p.games < played ? `${p.games} of ${played}` : "",
  ];
  const half = (side: SideView, p: Fielded | undefined, s: number, row: number) => {
    // A side with nobody known says so, once, instead of leaving half the card blank.
    if (!p)
      return row || teams[s]?.length ? (
        <span />
      ) : (
        <span className="bx-mp-lunone" data-side={s}>
          {!side.id
            ? "Known once this side is decided"
            : match.status === "finished"
              ? "Not on record"
              : "Not announced"}
        </span>
      );
    const body = (
      <>
        <Disc
          side={p.id ? memberOf(atlas, p.id, side.id ?? undefined) : stranger(p.handle, side)}
          size={32}
        />
        <span className="bx-mp-t">
          <b>{p.handle}</b>
          <small>{said(p).some(Boolean) ? <Meta facts={said(p)} /> : " "}</small>
        </span>
      </>
    );
    return p.id ? (
      <Go to={{ kind: "player", id: p.id }} className="bx-mp-luh" data-side={s}>
        {body}
      </Go>
    ) : (
      <span className="bx-mp-luh" data-side={s}>
        {body}
      </span>
    );
  };
  return (
    <Block cap="Line-ups">
      <div className="bx-mp-lur bx-mp-luhead">
        {view.sides.map((side, s) => (
          <span key={s} className="bx-mp-lus" data-side={s}>
            <Mark side={side} />
            <span className="bx-mp-side">{side.name}</span>
          </span>
        ))}
      </div>
      {Array.from({ length: rows }, (_, row) => {
        const [a, b] = [teams[0]?.[row], teams[1]?.[row]];
        return (
          <div key={row} className="bx-mp-lur">
            {half(view.sides[0]!, a, 0, row)}
            {lanes ? <Role role={a?.role ?? b?.role} bare /> : <span />}
            {half(view.sides[1]!, b, 1, row)}
          </div>
        );
      })}
    </Block>
  );
}

/** Who races in a heat still to begin: names and nothing else, each the way to their page. */
export function Starters({ view }: { view: MatchView }) {
  const team = view.discipline.competitor === "team";
  return (
    <Block cap={team ? "Teams" : "Players"} className="bx-mp-field">
      {view.sides.map((side, i) =>
        side.id ? (
          <Go
            key={side.id}
            to={{ kind: team ? "team" : "player", id: side.id }}
            className="bx-mp-li bx-mp-lane bx-mp-plain"
          >
            <span>
              <Disc side={side} size={26} />
              <b>{side.name}</b>
            </span>
            <ChevronRight size={18} className="bx-mp-go" aria-hidden />
          </Go>
        ) : (
          <div key={`open-${i}`} className="bx-mp-li bx-mp-lane bx-mp-plain">
            <span>
              <b>{side.name}</b>
            </span>
          </div>
        ),
      )}
    </Block>
  );
}
