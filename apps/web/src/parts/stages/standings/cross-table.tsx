import { Link } from "@tanstack/react-router";
import type { CSSProperties } from "react";
import { formatPoints, roundRobinStandings, type Stage, type Tournament } from "@bearing/domain";
import { Go } from "~/parts/go";
import { Flag } from "~/parts/marks/flag";
import { Ping } from "~/ui/ping";
import type { Board } from "~/view/board";

// ---------------------------------------------------------------------------------------------
// Round robin: everyone against everyone, as a table

export function CrossTable({
  stage,
  tournament,
  board,
  order,
}: {
  stage: Stage;
  tournament: Tournament;
  board: Board;
  /** The organiser's order and points, where it publishes a table: they stand over a count. */
  order?: { competitorId: string; points: number; rank: number }[];
}) {
  const { atlas } = board;
  const counted = roundRobinStandings(atlas, stage, tournament.participantIds);
  const rows = order
    ? order.flatMap((o) => {
        const row = counted.find((r) => r.competitorId === o.competitorId);
        return row ? [{ ...row, points: o.points, rank: o.rank }] : [];
      })
    : counted;
  // A column by the surname's first letters, as many as tell it from the others: "Carl", "Caru".
  const surname = (id: string) => atlas.name(id).split(" ").at(-1) ?? "";
  const heads = new Map(
    rows.map(({ competitorId: id }) => {
      const own = surname(id);
      const alike = rows.some(
        (o) => o.competitorId !== id && surname(o.competitorId).slice(0, 3) === own.slice(0, 3),
      );
      return [id, own.slice(0, alike ? 4 : 3)];
    }),
  );
  // Each pair's game, the one a result leads to.
  const games = new Map(
    stage.rounds
      .flatMap((r) => r.matchIds.flatMap((id) => atlas.match(id) ?? []))
      .flatMap((m) => {
        const [a, b] = m.sides.map((x) => x.competitorId);
        return [
          [`${a}|${b}`, m.id],
          [`${b}|${a}`, m.id],
        ] as const;
      }),
  );
  // Who is playing whom right now: that cell is not simply still to come.
  const playing = new Set(
    stage.rounds
      .flatMap((r) => r.matchIds.flatMap((id) => atlas.match(id) ?? []))
      .filter((m) => m.status === "live")
      .flatMap((m) => {
        const [a, b] = m.sides.map((x) => x.competitorId);
        return [`${a}|${b}`, `${b}|${a}`];
      }),
  );
  return (
    <div className="bx-xt" style={{ "--n": rows.length } as CSSProperties}>
      <span className="bx-xt-head" />
      <span className="bx-xt-head" />
      {/* The columns by the surname's first letters: two of one place would share a number. */}
      {rows.map((r) => (
        <span key={r.competitorId} className="bx-xt-head" title={atlas.name(r.competitorId)}>
          {heads.get(r.competitorId)}
        </span>
      ))}
      <span className="bx-xt-head" data-end="">
        Pts
      </span>
      {rows.map((r) => (
        <div
          key={r.competitorId}
          className="bx-xt-row"
          style={{ gridColumn: "1 / -1" } as CSSProperties}
        >
          <Go
            to={{ kind: "player", id: r.competitorId }}
            className="bx-xt-go"
            aria-label={atlas.name(r.competitorId)}
          />
          <span className="bx-xt-n">{r.rank}</span>
          <span className="bx-xt-name">
            <Flag country={atlas.player(r.competitorId)?.country} keep />
            <b>{atlas.name(r.competitorId)}</b>
          </span>
          {rows.map((o) => {
            const res =
              o.competitorId === r.competitorId ? undefined : r.versus.get(o.competitorId);
            const k =
              res === undefined
                ? "self"
                : res === null
                  ? "none"
                  : res === 1
                    ? "win"
                    : res === 0.5
                      ? "draw"
                      : "loss";
            const words =
              res === undefined || res === null
                ? undefined
                : `${atlas.name(r.competitorId)} ${res === 1 ? "beat" : res === 0.5 ? "drew with" : "lost to"} ${atlas.name(o.competitorId)}`;
            const match = games.get(`${r.competitorId}|${o.competitorId}`);
            const live = playing.has(`${r.competitorId}|${o.competitorId}`);
            const mark = live ? (
              <Ping />
            ) : res === undefined ? null : res === null ? (
              <i data-k={k} />
            ) : (
              <b data-k={k}>{res === 1 ? "1" : res === 0.5 ? "½" : "0"}</b>
            );
            return match && (live || words) ? (
              <Link
                key={o.competitorId}
                to="/match/$matchId"
                params={{ matchId: match }}
                className="bx-xt-cell"
                title={words}
                aria-label={
                  words ??
                  `${atlas.name(r.competitorId)} against ${atlas.name(o.competitorId)}, live`
                }
              >
                {mark}
              </Link>
            ) : (
              <span
                key={o.competitorId}
                className="bx-xt-cell"
                data-self={res === undefined ? "" : undefined}
              >
                {mark}
              </span>
            );
          })}
          <span className="bx-xt-pts">{formatPoints(r.points)}</span>
        </div>
      ))}
    </div>
  );
}
