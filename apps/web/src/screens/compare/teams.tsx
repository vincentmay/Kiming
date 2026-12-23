import { Trophy } from "lucide-react";
import type { ReactNode } from "react";
import type { Atlas } from "@bearing/domain";
import { teamChance } from "@bearing/domain/predict";
import { isPredicted, type Rated } from "@bearing/domain/rating";
import { useHistory } from "~/data/meetings";
import { Go } from "~/parts/go";
import { Role } from "~/parts/marks/champion";
import { Disc } from "~/parts/marks/disc";
import { EventFace } from "~/parts/marks/event";
import { PastEvent } from "~/parts/record/past-event";
import { useFold } from "~/ui/kept";
import { More } from "~/ui/more";
import type { Board } from "~/view/board";
import { lineupOf } from "~/view/lineup";
import { type EventLine, eventsOf, plain } from "~/view/past-events";
import { positionOf } from "~/view/position";
import { rankingLabel, rankOf } from "~/view/ranking/systems";
import { memberOf } from "~/view/side";
import { capital } from "~/view/words";
import { ChanceRow, Duel, FormRow, Heads } from "./duel";
import { HeadToHead } from "./head-to-head";
import type { Met } from "./meetings";
import { MONTH_YEAR, type PeopleOf, shortDay, type Subject, year } from "./subject";

// ---------------------------------------------------------------------------------------------
// Teams

interface Result {
  at: string;
  won: boolean;
}

/** A team's series results, the latest first: Kiming's matches, then the store's looked-up past. */
export function resultsOf(atlas: Atlas, id: string, past: ReturnType<typeof useHistory>): Result[] {
  const own = atlas
    .matchesFor(id)
    .filter((m) => m.status === "finished" && !m.veiled && m.sides.length === 2)
    .flatMap((m): Result[] => {
      const me = m.sides.findIndex((s) => s.competitorId === id);
      const score = m.games.filter((g) => g.status === "finished" && typeof g.winner === "number");
      if (!score.length) return [];
      const mine = score.filter((g) => g.winner === me).length;
      const theirs = score.length - mine;
      return mine === theirs ? [] : [{ at: m.scheduledAt, won: mine > theirs }];
    });
  const older = past
    .filter((p) => !atlas.match(p.id) && p.won !== undefined)
    .map((p) => ({ at: p.at, won: p.won! }));
  return [...own, ...older].sort((x, y) => y.at.localeCompare(x.at));
}

export function TeamsCompare({
  board,
  A,
  B,
  met,
  hide,
  people,
  past,
  ratings,
  places,
}: {
  board: Board;
  A: Subject;
  B: Subject;
  met: Met[];
  hide: boolean;
  people: PeopleOf;
  past: [ReturnType<typeof useHistory>, ReturnType<typeof useHistory>];
  ratings: [Rated | undefined, Rated | undefined];
  /** Their places by Kiming's rating, which stand while a result kept back hides the rating. */
  places: (number | undefined)[];
}) {
  const { atlas } = board;
  const game = A.game!;
  const d = atlas.discipline(game);
  const y = year();
  const res = [resultsOf(atlas, A.id, past[0]), resultsOf(atlas, B.id, past[1])] as const;
  const thisYear = res.map((r) => r.filter((x) => x.at.startsWith(y)));
  // Kiming has some teams only from late in the year: then both are counted from the day it has
  // both, so that a few weeks are not set beside another team's whole year.
  const late = thisYear
    .map((r) => r.at(-1)?.at ?? "")
    .filter((at) => at.slice(5, 7) > "02")
    .sort()
    .at(-1);
  const ofYear = thisYear.map((r) => (late ? r.filter((x) => x.at >= late.slice(0, 10)) : r));
  const wins = ofYear.map((r) => r.filter((x) => x.won).length);
  const losses = ofYear.map((r) => r.filter((x) => !x.won).length);
  const share = (i: number) =>
    wins[i]! + losses[i]! ? wins[i]! / (wins[i]! + losses[i]!) : undefined;
  const rank = [rankOf(atlas, game, A.id), rankOf(atlas, game, B.id)];
  // Maps or games won, in the matches Kiming keeps: only these say who won each. Both are
  // counted from the day the later of the two begins.
  const over = [A.id, B.id].map((id) =>
    atlas.matchesFor(id).filter((m) => m.status === "finished" && !m.veiled),
  );
  const partsFrom = over
    .map((l) => l.reduce((x, m) => (!x || m.scheduledAt < x ? m.scheduledAt : x), ""))
    .sort()
    .at(-1)!;
  const parts = [A.id, B.id].map((id, i) => {
    let won = 0;
    let all = 0;
    for (const m of over[i]!) {
      if (m.scheduledAt < partsFrom.slice(0, 10)) continue;
      const me = m.sides.findIndex((s) => s.competitorId === id);
      for (const g of m.games)
        if (g.status === "finished" && typeof g.winner === "number") {
          all++;
          if (g.winner === me) won++;
        }
    }
    return { won, all };
  });
  const partsOf = (i: 0 | 1) => {
    const p = parts[i]!;
    return p.all ? `${p.won}–${p.all - p.won}` : undefined;
  };
  const pct = (n: number) => `${Math.round(n * 100)}%`;
  const recordOf = (i: number) => (ofYear[i]!.length ? `${wins[i]}–${losses[i]}` : undefined);
  const span = late ? `since ${shortDay(late)}` : `in ${y}`;
  const ra = ratings[0];
  const rb = ratings[1];
  // Kiming's chance, by the match page's rule (M4): a game whose chances passed their backtest,
  // both teams rated, and both known well enough. No match is at hand, so a best of three.
  const chance =
    !hide && ra && rb && isPredicted(game)
      ? teamChance(ra, rb, [A.id, B.id], game as Rated["game"], undefined, 3, board.now)?.forecast
      : undefined;
  return (
    <>
      <HeadToHead board={board} A={A} B={B} met={met} hide={hide} unit={d.unit.many} />
      <div className="bx-cmp-grid">
        <div>
          <h2 className="bx-h2">Side by side</h2>
          <div className="bx-panel bx-cmp-pad">
            <Heads A={A} B={B} />
            {hide ? (
              <Duel
                label="Kiming rating"
                a={places[0]}
                b={places[1]}
                lower
                bare
                show={(n) => `#${n}`}
              />
            ) : (
              <>
                <Duel
                  label="Kiming rating"
                  a={ra?.rating}
                  b={rb?.rating}
                  show={(n) => Math.round(n)}
                  sub={[ra?.rank ? `#${ra.rank}` : undefined, rb?.rank ? `#${rb.rank}` : undefined]}
                />
                {chance?.shown ? (
                  <ChanceRow
                    label="Kiming's chance in a best of 3"
                    win={chance.win}
                    draw={chance.draw}
                    rough={!chance.firm}
                  />
                ) : null}
              </>
            )}
            <Duel
              label={rankingLabel(atlas, game)}
              a={rank[0]}
              b={rank[1]}
              lower
              bare
              show={(n) => `#${n}`}
            />
            {hide ? null : (
              <>
                <Duel
                  label={`Series won ${span}`}
                  a={share(0)}
                  b={share(1)}
                  show={(n) => `${Math.round(n * 100)}%`}
                  sub={[recordOf(0), recordOf(1)]}
                />
                {/* A share of a handful says nothing. */}
                {Math.min(parts[0]!.all, parts[1]!.all) >= 10 ? (
                  <Duel
                    label={`${capital(d.unit.many)} won since ${shortDay(partsFrom)}`}
                    a={parts[0]!.won / parts[0]!.all}
                    b={parts[1]!.won / parts[1]!.all}
                    show={pct}
                    sub={[partsOf(0), partsOf(1)]}
                  />
                ) : null}
                <FormRow
                  label="Last 10 series"
                  a={res[0].slice(0, 10).map((r) => r.won)}
                  b={res[1].slice(0, 10).map((r) => r.won)}
                />
              </>
            )}
          </div>
          <Lineups board={board} A={A} B={B} people={people} />
        </div>
        {hide ? null : (
          <div>
            <BothEvents board={board} A={A} B={B} />
          </div>
        )}
      </div>
    </>
  );
}

const POSITIONS = ["top", "jungle", "mid", "bot", "support"];

/** The two line-ups, position against position where the game has positions (League). */
function Lineups({
  board,
  A,
  B,
  people,
}: {
  board: Board;
  A: Subject;
  B: Subject;
  people: PeopleOf;
}) {
  const { atlas } = board;
  const game = A.game!;
  const sides = [A.id, B.id].map((id) => {
    const matches = atlas.matchesFor(id);
    return { id, matches, playing: lineupOf(people(id), matches).playing };
  });
  if (!sides.some((s) => s.playing.length)) return null;
  const person = (i: number, p: (typeof sides)[number]["playing"][number] | undefined) => {
    if (!p) return <span className="bx-cmp-lp" data-end={i ? "" : undefined} />;
    return (
      <Go
        to={{ kind: "player", id: p.player.id }}
        className="bx-cmp-lp"
        data-end={i ? "" : undefined}
      >
        <Disc side={memberOf(atlas, p.player.id, sides[i]!.id)} size={34} />
        <span>
          <b>{p.player.handle}</b>
        </span>
      </Go>
    );
  };
  const byRole = game === "lol";
  const rows: [ReactNode, ReactNode, ReactNode][] = byRole
    ? POSITIONS.map((pos) => {
        const at = (s: (typeof sides)[number]) =>
          s.playing.find((p) => positionOf(p.stint.role) === pos);
        return [
          person(0, at(sides[0]!)),
          <Role key="r" role={pos} bare />,
          person(1, at(sides[1]!)),
        ];
      })
    : Array.from(
        { length: Math.max(sides[0]!.playing.length, sides[1]!.playing.length) },
        (_, i) => [
          person(0, sides[0]!.playing[i]),
          <span key="r" />,
          person(1, sides[1]!.playing[i]),
        ],
      );
  return (
    <>
      <h2 className="bx-h2">Line-ups</h2>
      <div className="bx-panel bx-cmp-pad">
        <Heads A={A} B={B} />
        {rows.map(([x, mid, y], i) => (
          <div key={i} className="bx-cmp-lu" data-role={byRole ? "" : undefined}>
            {x}
            <span className="bx-cmp-lr">{mid}</span>
            {y}
          </div>
        ))}
      </div>
    </>
  );
}

/** The events both played that Kiming has, and how each did there. */
function BothEvents({ board, A, B }: { board: Board; A: Subject; B: Subject }) {
  const { atlas } = board;
  const game = A.game!;
  const [all, setAll] = useFold("bothEvents");
  const older = [useHistory(A.id), useHistory(B.id)].map((l) =>
    l.filter((p) => !atlas.match(p.id)),
  );
  const la = eventsOf(board, A.id, game, atlas.matchesFor(A.id), older[0]);
  const lb = eventsOf(board, B.id, game, atlas.matchesFor(B.id), older[1]);
  const both = la.flatMap((x) => {
    const y = lb.find((e) => e.t.id === x.t.id);
    // One still to begin is neither's yet.
    return y && x.kind !== "later" ? [[x, y] as const] : [];
  });
  // Of events from before the weeks Kiming keeps as matches, how each did is its series won and
  // lost.
  const [pa, pb] = older.map((l) => {
    const known = new Set(both.flatMap(([x]) => [plain(x.t.name), plain(x.t.short)]));
    const by = new Map<
      string,
      { name: string; at: string; match: string; won: number; lost: number }
    >();
    for (const p of l) {
      const key = plain(p.event);
      if (!key || known.has(key)) continue;
      const line = by.get(key) ?? { name: p.event, at: p.at, match: p.id, won: 0, lost: 0 };
      if (p.won === true) line.won++;
      if (p.won === false) line.lost++;
      by.set(key, line);
    }
    return by;
  });
  const past = [...pa!].flatMap(([key, x]) => {
    const y = pb!.get(key);
    return y ? [{ key, x, y }] : [];
  });
  const shown = all ? past : past.slice(0, Math.max(0, 8 - both.length));
  if (!both.length && !past.length) return null;
  const record = (l: { won: number; lost: number }, end?: boolean) => (
    <span className="bx-cmp-eo" data-end={end ? "" : undefined}>
      <b>
        {l.won}–{l.lost}
      </b>
    </span>
  );
  const out = (e: EventLine, end?: boolean) => (
    <span className="bx-cmp-eo" data-end={end ? "" : undefined} data-k={e.kind}>
      <b>
        {e.kind === "won" ? <Trophy size={15} aria-hidden /> : null}
        {e.big || "–"}
      </b>
      {e.small ? <small>{e.small}</small> : null}
    </span>
  );
  return (
    <>
      <h2 className="bx-h2">
        Where both played
        {past.length > shown.length || all ? (
          <More open={all} count={both.length + past.length} onClick={() => setAll(!all)} />
        ) : null}
      </h2>
      <div className="bx-panel bx-cmp-pad">
        <Heads A={A} B={B} />
        {both.map(([x, y]) => (
          <Go key={x.t.id} to={{ kind: "tournament", id: x.t.id }} className="bx-cmp-ev">
            {out(x)}
            <span className="bx-cmp-en">
              <EventFace image={x.t.image} game={x.t.discipline} size={26} />
              <b>{x.t.name}</b>
            </span>
            {out(y, true)}
          </Go>
        ))}
        {shown.map(({ key, x, y }) => (
          <PastEvent key={key} name={x.name} game={game} match={x.match} className="bx-cmp-ev">
            {record(x)}
            <span className="bx-cmp-en">
              <span>
                <b>{x.name}</b>
                <small>{MONTH_YEAR.format(Date.parse(x.at))}</small>
              </span>
            </span>
            {record(y, true)}
          </PastEvent>
        ))}
      </div>
    </>
  );
}
