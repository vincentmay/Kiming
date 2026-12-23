import { type PointerEvent, useId, useState } from "react";
import { type GameResult, seriesScore } from "@bearing/domain";
import type { MatchView } from "~/view/match";
import type { SideView } from "~/view/side";
import { capital, thousands } from "~/view/words";

/**
 * Rounds above the line for one side and below it for the other: the momentum of a map. Each
 * side's short name stands at the start of its own row.
 */
export function Momentum({ game, sides }: { game: GameResult; sides: SideView[] }) {
  const rounds = game.rounds ?? [];
  const slots = Array.from({ length: 24 }, (_, i) => rounds[i]?.winner);
  const said = (i: number, side: number) => `Round ${i + 1}: ${sides[side]?.label ?? ""}`;
  const row = (side: number) => [
    <span key={`n-${side}`} className="bx-mp-mom-n">
      {sides[side]?.label}
    </span>,
    ...slots.flatMap((winner, i) => [
      i === 12 ? <span key={`gap-${side}`} /> : null,
      <i
        key={`${side}-${i}`}
        data-on={winner === side ? "" : undefined}
        title={winner === side ? said(i, side) : undefined}
        style={winner === side ? { background: sides[side]?.color } : undefined}
      />,
    ]),
  ];
  return (
    <div className="bx-mp-x bx-mp-mom" aria-label="Momentum, round by round">
      {row(0)}
      <span />
      <i className="bx-mp-mom-axis" />
      {row(1)}
    </div>
  );
}

const TAKEN = [
  ["tower", "towers"],
  ["dragon", "dragons"],
  ["baron", "barons"],
] as const;

/** What the marks on a League game's clock are, each beside its shape. */
export function Taken({ events }: { events: { kind: string }[] }) {
  return (
    <span className="bx-mp-taken">
      {TAKEN.filter(([k]) => events.some((e) => e.kind === k)).map(([k, many]) => (
        <span key={k}>
          <i data-k={k} aria-hidden />
          {capital(many)}
        </span>
      ))}
    </span>
  );
}

/** A game not yet played is either certain to come or only needed if the series goes on. */
export function toCome(view: MatchView, index: number): string {
  if (view.match.status === "finished") return "not needed";
  const played = view.match.games.filter((g) => g.status === "finished").length;
  const need = Math.floor(view.match.bestOf / 2) + 1;
  const lead = Math.max(0, ...seriesScore(view.match));
  return index < played + (need - lead) ? "to come" : "if needed";
}

/**
 * Who led in gold through a game of League, minute by minute: above the line the first side
 * is ahead, below it the second, each in its own colour, and at the end by how much.
 */
export function GoldLead({
  lead,
  sides,
  span,
}: {
  lead: number[];
  sides: SideView[];
  span: number;
}) {
  const id = useId();
  // The minute under the pointer; without one, how it stands at the end.
  const [at, setAt] = useState<number | undefined>();
  const top = Math.max(1500, ...lead.map(Math.abs));
  const last = lead.length - 1;
  const y = (value: number) => 20 - (value / top) * 18;
  const line = lead.map((value, i) => `${i ? "L" : "M"}${i},${y(value).toFixed(2)}`).join("");
  const area = `${line}L${last},20L0,20Z`;
  const end = lead[Math.min(at ?? last, last)] ?? 0;
  const ahead = sides[end >= 0 ? 0 : 1];
  const point = (e: PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    setAt(Math.max(0, Math.min(last, Math.round(((e.clientX - box.left) / box.width) * last))));
  };
  return (
    <div className="bx-mp-x bx-mp-gold">
      <span>
        {at === undefined ? "Gold" : `Gold at ${at}:00`}{" "}
        {Math.abs(end) >= 100 && ahead ? (
          <b>
            {ahead.label} +{thousands(Math.abs(end))}
          </b>
        ) : (
          <b>level</b>
        )}
      </span>
      {/* As long as the game's clock above it, so that a minute stands under itself. */}
      <svg
        viewBox={`0 0 ${last} 40`}
        preserveAspectRatio="none"
        aria-hidden
        style={{ width: `${Math.min(100, (last * 6000) / Math.max(1, span)).toFixed(1)}%` }}
        onPointerMove={point}
        onPointerDown={point}
        onPointerLeave={() => setAt(undefined)}
      >
        <clipPath id={`${id}a`}>
          <rect x="0" y="0" width={last} height="20" />
        </clipPath>
        <clipPath id={`${id}b`}>
          <rect x="0" y="20" width={last} height="20" />
        </clipPath>
        <path d={area} fill={sides[0]?.color} clipPath={`url(#${id}a)`} />
        <path d={area} fill={sides[1]?.color} clipPath={`url(#${id}b)`} />
        {at === undefined ? null : (
          <path d={`M${at},0V40`} className="bx-mp-goldat" vectorEffect="non-scaling-stroke" />
        )}
      </svg>
    </div>
  );
}

/** Each side's net worth at the end of a game, from its players' lines; undefined without them. */
export function netWorths(game: GameResult): number[] | undefined {
  const lines = game.lines ?? [];
  if (!lines.length || lines.some((l) => l.gold === undefined)) return undefined;
  return [0, 1].map((side) =>
    lines.filter((l) => l.side === side).reduce((sum, l) => sum + (l.gold ?? 0), 0),
  );
}
