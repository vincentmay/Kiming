import { Link } from "@tanstack/react-router";
import { ArrowLeftRight, Plus } from "lucide-react";
import { type CSSProperties, type ReactNode, useEffect, useRef } from "react";
import { Go } from "~/parts/go";
import { Disc } from "~/parts/marks/disc";
import { Later } from "~/parts/score/score";
import { CardSky } from "~/ui/sky/sky";
import { TopCard } from "~/ui/sky/top-card";
import { Split, type Tally } from "./duel";
import type { Subject } from "./subject";

export function Card({
  A,
  B,
  tally,
  none,
  now,
  hide,
  onSwap,
  changing,
  onChange,
  extra,
  lost,
  style,
}: {
  style?: CSSProperties;
  A?: Subject;
  B?: Subject;
  tally?: Tally;
  /** What the two are to each other where they have never met: team-mates. */
  none?: string;
  /** Their match being played now: a meeting is counted only once it is over. */
  now?: string;
  hide: boolean;
  onSwap?: () => void;
  /** The side being changed, and the way to begin or give up changing one. */
  changing?: 0 | 1;
  onChange?: (side: 0 | 1 | undefined) => void;
  /** Asked for in the address and not to be had: why. */
  lost?: [string | undefined, string | undefined];
  /** Under the sides, beside the tally: for organisations, their games. */
  extra?: [ReactNode, ReactNode];
}) {
  const draws = tally ? tally.n - tally.a - tally.b : 0;
  // Won and lost, with the draws beside them, as the page of a match of the two counts them.
  const count = (wins: number) => String(wins);
  const long = !!tally && Math.max(count(tally.a).length, count(tally.b).length) > 3;
  return (
    <TopCard className="bx-stage bx-cmp-card" style={style}>
      <CardSky />
      <div className="bx-cmp-in">
        <div className="bx-cmp-vs">
          <Slot
            s={A}
            lost={lost?.[0]}
            changing={changing === 0}
            onChange={onChange && (() => onChange(changing === 0 ? undefined : 0))}
            extra={extra?.[0]}
          />
          {onSwap ? (
            <button
              type="button"
              className="bx-cmp-swap"
              aria-label="Swap sides"
              title="Swap sides"
              onClick={onSwap}
            >
              <ArrowLeftRight size={18} aria-hidden />
            </button>
          ) : (
            <span className="bx-cmp-v" aria-hidden>
              vs
            </span>
          )}
          <Slot
            s={B}
            lost={lost?.[1]}
            changing={changing === 1}
            onChange={onChange && (() => onChange(changing === 1 ? undefined : 1))}
            extra={extra?.[1]}
            end
          />
        </div>
        {tally ? (
          tally.n && !hide ? (
            <div className="bx-cmp-tally">
              <b
                data-s="a"
                data-on={tally.a > tally.b ? "" : undefined}
                data-long={long ? "" : undefined}
              >
                {count(tally.a)}
              </b>
              <span>
                <em>
                  {tally.n} {tally.unit}
                </em>
                {draws ? <small>{draws} drawn</small> : null}
              </span>
              <b
                data-s="b"
                data-on={tally.b > tally.a ? "" : undefined}
                data-long={long ? "" : undefined}
              >
                {count(tally.b)}
              </b>
              <Split a={tally.a} b={tally.b} draw={draws} />
            </div>
          ) : (
            <p className="bx-cmp-none">
              {tally.n ? (
                <>
                  <Later size="s" />
                  {tally.n} {tally.unit}
                </>
              ) : hide ? (
                "Meetings are hidden with your scores"
              ) : (
                (none ??
                `No ${tally.unit
                  .replace(/^meetings?$/, "meetings")
                  .replace(/^(game|map)s?$/, "$1s against each other")
                  .replace(/^races?$/, "races of both")} on record`)
              )}
            </p>
          )
        ) : null}
        {now ? (
          <Link to="/match/$matchId" params={{ matchId: now }} className="bx-cmp-now">
            <i aria-hidden />
            Playing each other now
          </Link>
        ) : null}
      </div>
    </TopCard>
  );
}

/** One side of the card: its mark, its name and what it is; or the place to choose one. */
function Slot({
  s,
  lost,
  onChange,
  changing,
  extra,
  end,
}: {
  s?: Subject;
  lost?: string;
  onChange?: () => void;
  changing?: boolean;
  extra?: ReactNode;
  end?: boolean;
}) {
  // The search field a choice is made in goes with the choice: the focus returns to where it began.
  const button = useRef<HTMLButtonElement>(null);
  const was = useRef(changing);
  useEffect(() => {
    if (was.current && !changing && document.activeElement === document.body)
      button.current?.focus({ preventScroll: true });
    was.current = changing;
  }, [changing]);
  if (!s)
    return (
      <label htmlFor="bx-cmp-q" className="bx-cmp-slot" data-end={end ? "" : undefined}>
        <span className="bx-cmp-empty" aria-hidden>
          <Plus size={26} />
        </span>
        <b className="bx-cmp-nm" data-quiet="">
          Choose
        </b>
        {lost ? <span className="bx-cmp-ln">{lost}</span> : null}
      </label>
    );
  const name = s.to ? (
    <Go to={s.to} className="bx-cmp-nm">
      {s.name}
    </Go>
  ) : (
    <b className="bx-cmp-nm">{s.name}</b>
  );
  return (
    <div
      className="bx-cmp-slot"
      data-end={end ? "" : undefined}
      data-changing={changing ? "" : undefined}
    >
      <Disc side={s.side} size={72} />
      {name}
      {s.line ? <span className="bx-cmp-ln">{s.line}</span> : null}
      {extra}
      {onChange ? (
        <button
          ref={button}
          type="button"
          className="bx-cmp-chg"
          onClick={onChange}
          aria-label={changing ? `Keep ${s.name}` : `Change ${s.name}`}
        >
          {changing ? "Keep" : "Change"}
        </button>
      ) : null}
    </div>
  );
}
