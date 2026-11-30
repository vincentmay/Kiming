import { Link } from "@tanstack/react-router";
import { useMemo } from "react";
import { groupHistoryKey, groupName, useRatingGroups, useStrengthHistories } from "../lib/ratings";
import { useArchived } from "../lib/world";
import type { Board } from "./board";
import { Mark, RangeBar, Spark } from "./charts";

const NONE: string[] = [];

/**
 * Where the groups of a game's teams stand against each other in Kiming's strengths
 * (RATINGS.md §4.6): for now PandaScore's tiers, each the middle its teams are measured
 * against, with how sure it is, its weeks as a line, how many teams play mostly at it and its
 * best three. A group leads to its own teams' table. Nothing until the store keeps groups.
 */
export function Leagues({ game, board }: { game: string; board: Board }) {
  const groups = useRatingGroups(game);
  const keys = useMemo(
    () => groups?.map((g) => groupHistoryKey(game, g.key)) ?? NONE,
    [groups, game],
  );
  const trends = useStrengthHistories(keys, board.now);
  const best = useMemo(() => groups?.flatMap((g) => g.best) ?? NONE, [groups]);
  const atlas = useArchived(board.atlas, NONE, best).atlas;
  const seen = useMemo(() => ({ ...board, atlas }), [board, atlas]);
  if (!groups?.length) return null;
  const lo = Math.min(...groups.map((g) => g.rating - g.deviation));
  const hi = Math.max(...groups.map((g) => g.rating + g.deviation));
  const trend = groups.some((g) => (trends.get(groupHistoryKey(game, g.key))?.length ?? 0) > 1);
  return (
    <section className="bx-lg" aria-label="Leagues by Kiming rating">
      <h2 className="bx-h2">
        Leagues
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
            aria-label={`${groupName(g.key)}: ${g.rating}, ${g.teams} teams`}
          >
            <span className="bx-rr-n">{i + 1}</span>
            <span className="bx-lg-mark" aria-hidden>
              {g.kind === "tier" ? g.key.slice(-1).toUpperCase() : groupName(g.key).slice(0, 2)}
            </span>
            <span className="bx-rr-who">
              <b>{groupName(g.key)}</b>
              <small className="bx-lg-best">
                <span>
                  {g.teams} {g.teams === 1 ? "team" : "teams"}
                </span>
                {g.best.map((id) => (
                  <Mark
                    key={id}
                    place={{ id, name: "", rank: 0, value: 0 }}
                    board={seen}
                    size={16}
                  />
                ))}
              </small>
            </span>
            {trend ? (
              <Spark values={trends.get(groupHistoryKey(game, g.key))?.map((p) => p.rating)} />
            ) : null}
            <span className="bx-rr-v">
              {g.rating}
              <RangeBar value={g.rating} deviation={g.deviation} lo={lo} hi={hi} />
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}

/**
 * The groups of a game as a row of picks over its Kiming table: all its teams, or one group's.
 * Nothing until the store keeps groups.
 */
export function LeaguePicks({ game, league }: { game: string; league?: string }) {
  const groups = useRatingGroups(game);
  if (!groups?.length) return null;
  return (
    <nav className="bx-picks bx-lg-picks" aria-label="League">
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
      {groups.map((g) => (
        <Link
          key={g.key}
          to="/ranking/$discipline"
          params={{ discipline: game }}
          search={{ by: "kiming", league: g.key }}
          replace
          resetScroll={false}
          aria-current={league === g.key ? "page" : undefined}
        >
          {groupName(g.key)}
        </Link>
      ))}
    </nav>
  );
}
