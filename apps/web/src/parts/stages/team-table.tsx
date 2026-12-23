import { ChevronDown } from "lucide-react";
import { type CSSProperties, Fragment, useMemo, useRef } from "react";
import { formatPoints, type Match, type Tournament } from "@bearing/domain";
import { Go } from "~/parts/go";
import { Flag } from "~/parts/marks/flag";
import { useKeptValue } from "~/ui/kept";
import { useWidth } from "~/ui/width";
import type { Board } from "~/view/board";
import { plainName } from "~/view/side";
import { boardPoints, repeated } from "~/view/standings";
import { CELL } from "./standings/read";

/**
 * A competition between teams of players, as the organiser keeps it: the teams by match points,
 * then game points, with how each match went. A team is pressed to see its players, board by
 * board, with what each has scored.
 */
export function TeamTable({ tournament, board }: { tournament: Tournament; board: Board }) {
  const frame = useRef<HTMLDivElement>(null);
  const width = useWidth(frame);
  const [open, setOpen] = useKeptValue<string | undefined>(
    `team:${tournament.id}`,
    () => undefined,
  );
  const { atlas } = board;
  // The source counts a board it lists twice for both teams twice: once is taken off again.
  const extra = useMemo(() => {
    const out = new Map<string, { score: number; played: number }>();
    const rounds = new Map<string, Match[]>();
    for (const m of tournament.teams ? atlas.matchesOf(tournament.id) : []) {
      const list = rounds.get(m.roundId);
      if (list) list.push(m);
      else rounds.set(m.roundId, [m]);
    }
    for (const m of [...rounds.values()].flatMap(repeated)) {
      const points = boardPoints(m);
      m.sides.forEach((s, i) => {
        if (!points || !s.competitorId) return;
        const had = out.get(s.competitorId) ?? { score: 0, played: 0 };
        out.set(s.competitorId, { score: had.score + points[i]!, played: had.played + 1 });
      });
    }
    return out;
  }, [atlas, tournament]);
  const teams = useMemo(
    () =>
      (tournament.teams ?? [])
        .map((team) => ({
          ...team,
          gamePoints:
            team.gamePoints - team.playerIds.reduce((n, id) => n + (extra.get(id)?.score ?? 0), 0),
        }))
        .sort((x, y) =>
          extra.size
            ? y.matchPoints - x.matchPoints || y.gamePoints - x.gamePoints || x.rank - y.rank
            : 0,
        )
        .map((team, i) => (extra.size ? { ...team, rank: i + 1 } : team)),
    [tournament, extra],
  );
  if (!teams.length) return null;
  const wide = width >= 560;
  const rounds = Math.max(...teams.map((t) => t.matches.length));
  // On a phone the strip goes under the team's name, and has the width of the row.
  const cells = Math.max(
    1,
    Math.min(rounds, wide ? 11 : width ? Math.floor((width - 52) / CELL) : 7),
  );
  // A match won counts the most a match can count, whatever the organiser makes that.
  const most = Math.max(0, ...teams.flatMap((t) => t.matches.map((m) => m.matchPoints)));
  const scores = new Map((tournament.standings ?? []).map((s) => [s.competitorId, s]));
  return (
    <div className="bx-st-wrap" ref={frame}>
      <div
        className="bx-st"
        data-team=""
        data-narrow={wide ? undefined : ""}
        style={{ "--cells": cells, "--cell": `${CELL}px` } as CSSProperties}
      >
        <div className="bx-st-head">
          <span />
          <span />
          <span>Points</span>
          <span className="bx-st-wide">Board points</span>
          <span className="bx-st-strip">
            {cells < rounds ? "Latest" : wide ? "Round by round" : ""}
          </span>
          <span />
        </div>
        {teams.map((team) => {
          const shown = open === team.name;
          return (
            <Fragment key={team.name}>
              <div
                className="bx-st-row"
                data-on={shown ? "" : undefined}
                onClick={() => setOpen(shown ? undefined : team.name)}
              >
                <span className="bx-st-n">{team.rank}</span>
                <span className="bx-st-who">
                  {/* The whole row opens at a click; for the keyboard it is a button, whose
                      press comes up to the row. */}
                  <button type="button" className="bx-st-open" aria-expanded={shown}>
                    <b>{team.name}</b>
                  </button>
                </span>
                <span className="bx-st-pts bx-num">{formatPoints(team.matchPoints)}</span>
                <span className="bx-st-sub bx-st-wide bx-num">{formatPoints(team.gamePoints)}</span>
                <span className="bx-st-strip">
                  {Array.from({ length: cells }, (_, i) => {
                    const m = team.matches.slice(-cells)[i];
                    if (!m)
                      return (
                        <span key={i} className="bx-st-cell">
                          <i data-k="next" />
                        </span>
                      );
                    const k = m.matchPoints >= most ? "W" : m.matchPoints > 0 ? "D" : "L";
                    const words = `${team.name} ${k === "W" ? "beat" : k === "D" ? "drew with" : "lost to"} ${m.opponent}, ${formatPoints(m.gamePoints)} game points`;
                    return (
                      <span key={i} className="bx-st-cell" title={words} aria-label={words}>
                        <b data-k={k}>{formatPoints(m.matchPoints)}</b>
                      </span>
                    );
                  })}
                </span>
                <span className="bx-st-to">
                  <ChevronDown size={16} strokeWidth={2.4} className="bx-st-chev" aria-hidden />
                </span>
              </div>
              {shown
                ? team.playerIds.map((id) => {
                    const c = atlas.player(id);
                    const line = scores.get(id);
                    return (
                      <div key={id} className="bx-st-row" data-sub="">
                        <span className="bx-st-n" />
                        <span className="bx-st-who">
                          <Flag country={c?.country} keep />
                          <Go to={{ kind: "player", id }}>
                            <b>{plainName(atlas, id)}</b>
                          </Go>
                          {c?.title && wide ? <i>{c.title}</i> : null}
                        </span>
                        <span className="bx-st-pts bx-num">
                          {line ? formatPoints(line.score - (extra.get(id)?.score ?? 0)) : ""}
                        </span>
                        <span className="bx-st-sub bx-st-wide bx-num">
                          {line ? `of ${line.played - (extra.get(id)?.played ?? 0)}` : ""}
                        </span>
                        <span className="bx-st-strip" />
                        <span className="bx-st-to" />
                      </div>
                    );
                  })
                : null}
            </Fragment>
          );
        })}
      </div>
    </div>
  );
}
