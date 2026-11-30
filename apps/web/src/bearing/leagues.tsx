import { Link } from "@tanstack/react-router";
import { useMemo } from "react";
import {
  type RatingGroup,
  groupHistoryKey,
  groupName,
  useLeagueView,
  useStrengthHistories,
} from "../lib/ratings";
import { useArchived } from "../lib/world";
import { AboutRatings } from "./about-ratings";
import type { Board } from "./board";
import { Mark, RangeBar, Spark } from "./charts";

const NONE: string[] = [];

/** How many of a league's teams its row shows as marks. */
const MARKS = 3;

/**
 * Where a game's leagues stand against each other in Kiming's strengths (RATINGS.md §11.6).
 *
 * - League: its own leagues (LCK, LPL, LEC, LCS, LCK CL…), each where a typical team of it
 *   stands, with how sure that is as a bar, its weeks as a line, how many usual teams it has,
 *   its best three, and the chance it stands above the next one down. Only the leagues that are
 *   tied well enough to the others are sent at all.
 * - CS2 and Rocket League: the level of each tier's events instead, since their "leagues" are
 *   organisers' circuits and lopsided regions; never CS2's tier S, whose level swings.
 *
 * A row leads to that league's or tier's own table. Nothing until the store keeps groups.
 */
export function Leagues({ game, board }: { game: string; board: Board }) {
  const view = useLeagueView(game);
  const groups = view?.groups;
  const keys = useMemo(
    () => groups?.map((g) => groupHistoryKey(game, g.key)) ?? NONE,
    [groups, game],
  );
  const trends = useStrengthHistories(keys, board.now);
  const best = useMemo(() => groups?.flatMap((g) => g.best.slice(0, MARKS)) ?? NONE, [groups]);
  const atlas = useArchived(board.atlas, NONE, best).atlas;
  const seen = useMemo(() => ({ ...board, atlas }), [board, atlas]);
  if (!view || !groups?.length) return null;
  const leagues = view.kind === "league";
  const lo = Math.min(...groups.map((g) => g.rating - g.deviation));
  const hi = Math.max(...groups.map((g) => g.rating + g.deviation));
  const trend = groups.some((g) => (trends.get(groupHistoryKey(game, g.key))?.length ?? 0) > 1);
  return (
    <section className="bx-lg" aria-label={leagues ? "Leagues by Kiming rating" : "Tier levels"}>
      <h2 className="bx-h2">
        <span className="bx-rr-h">
          {leagues ? "Leagues" : "Tier levels"}
          <AboutRatings />
        </span>
        <small>Kiming rating</small>
      </h2>
      <div className="bx-panel bx-rr" data-trend={trend ? "" : undefined}>
        {groups.map((g, i) => (
          <Link
            key={g.key}
            to="/ranking/$discipline"
            params={{ discipline: game }}
            search={{ by: "kiming", league: g.key }}
            className="bx-rr-row bx-lg-row"
            aria-label={`${nameOf(g)}: ${g.rating}, give or take ${g.deviation}, ${g.teams} teams${
              g.above !== undefined ? `, ${Math.round(g.above * 100)}% chance above the next` : ""
            }`}
          >
            <span className="bx-rr-n">{g.rank ?? i + 1}</span>
            <LeagueMark group={g} />
            <span className="bx-rr-who">
              <b>{nameOf(g)}</b>
              <small className="bx-lg-best">
                <span>
                  {g.above !== undefined
                    ? `${Math.round(g.above * 100)}% above next`
                    : `${g.teams} ${g.teams === 1 ? "team" : "teams"}`}
                </span>
                <i className="bx-lg-marks">
                  {g.best.slice(0, MARKS).map((id) => (
                    <Mark
                      key={id}
                      place={{ id, name: "", rank: 0, value: 0 }}
                      board={seen}
                      size={16}
                    />
                  ))}
                </i>
              </small>
            </span>
            {trend ? (
              <Spark values={trends.get(groupHistoryKey(game, g.key))?.map((p) => p.rating)} />
            ) : null}
            <span className="bx-rr-v">
              <span>
                {g.rating}
                <small> ±{g.deviation}</small>
              </span>
              <RangeBar value={g.rating} deviation={g.deviation} lo={lo} hi={hi} />
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}

/** A league's name, or what a tier's row stands for: "Tier A events". */
function nameOf(g: RatingGroup): string {
  return g.kind === "league" ? groupName(g.key, g.name) : `${groupName(g.key)} events`;
}

/** A league's picture where it has one; a tier's letter, or a league's first letters. */
function LeagueMark({ group }: { group: RatingGroup }) {
  if (group.image)
    return (
      <span className="bx-lg-mark" data-image="" aria-hidden>
        <img src={group.image} alt="" loading="lazy" />
      </span>
    );
  return (
    <span className="bx-lg-mark" aria-hidden>
      {group.kind === "tier"
        ? group.key.slice(-1).toUpperCase()
        : groupName(group.key, group.name).slice(0, 2)}
    </span>
  );
}

/**
 * The leagues (or tiers) of a game as a row of picks over its Kiming table: all its teams, or
 * one league's. Nothing until the store keeps groups.
 */
export function LeaguePicks({ game, league }: { game: string; league?: string }) {
  const view = useLeagueView(game);
  if (!view?.groups.length) return null;
  return (
    <nav className="bx-picks bx-lg-picks" aria-label={view.kind === "league" ? "League" : "Tier"}>
      <Link
        to="/ranking/$discipline"
        params={{ discipline: game }}
        search={{ by: "kiming" }}
        replace
        resetScroll={false}
        aria-current={!league ? "page" : undefined}
      >
        All
      </Link>
      {view.groups.map((g) => (
        <Link
          key={g.key}
          to="/ranking/$discipline"
          params={{ discipline: game }}
          search={{ by: "kiming", league: g.key }}
          replace
          resetScroll={false}
          aria-current={league === g.key ? "page" : undefined}
        >
          {groupName(g.key, g.name)}
        </Link>
      ))}
    </nav>
  );
}
