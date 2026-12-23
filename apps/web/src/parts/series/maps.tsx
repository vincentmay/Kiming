import type { GameResult, PlayerLine } from "@bearing/domain";
import { useAtlas } from "~/data/world/atlas";
import { Go } from "~/parts/go";
import { Disc } from "~/parts/marks/disc";
import { useWhole } from "~/ui/kept";
import { Segmented } from "~/ui/segmented";
import type { MatchView } from "~/view/match";
import { memberOf, type SideView } from "~/view/side";
import { allOf } from "./rocket-board";

/** A player named by a source without a page of their own, drawn in their team's colour. */
export function stranger(handle: string, team: SideView): SideView {
  return {
    id: null,
    name: handle,
    label: handle,
    short: handle.slice(0, 2).toUpperCase(),
    color: team.color,
    ink: team.ink,
    plural: false,
  };
}

/** The games in the order they are played, so that the list tells the series as it went. */
export function ordered(games: GameResult[]) {
  return games.map((game, index) => ({ game, index }));
}

/**
 * A player's lines summed: kills and the rest, and the averages where the source rates, each
 * line counting for as much as `weights` says (a map's rounds).
 */
function totalsOf(lines: PlayerLine[], weights?: number[]) {
  if (!lines.length) return undefined;
  const sum = (f: (l: PlayerLine) => number | undefined) =>
    lines.reduce((s, l) => s + (f(l) ?? 0), 0);
  const mean = (f: (l: PlayerLine) => number | undefined) => {
    let sum = 0;
    let over = 0;
    for (const [i, l] of lines.entries()) {
      const n = f(l);
      if (n === undefined) continue;
      const w = weights?.[i] ?? 1;
      sum += n * w;
      over += w;
    }
    return over ? sum / over : undefined;
  };
  return {
    kills: sum((l) => l.kills),
    deaths: sum((l) => l.deaths),
    assists: sum((l) => l.assists),
    rating: mean((l) => l.rating),
    adr: mean((l) => l.adr),
    goals: lines.some((l) => l.goals !== undefined) ? sum((l) => l.goals) : undefined,
    saves: sum((l) => l.saves),
    score: mean((l) => l.score),
  };
}

/** The maps' veto before a series: who banned and who picked what, and the map left over. */
export function Veto({ view }: { view: MatchView }) {
  const veto = view.match.veto;
  if (!veto?.length) return null;
  return (
    <div className="bx-mp-veto" aria-label="Map veto">
      {veto.map((v, i) => {
        const side = v.side === undefined ? undefined : view.sides[v.side];
        return (
          <span key={i} data-k={v.action}>
            {side && v.action === "pick" ? (
              <i className="bx-mp-dot" style={{ background: side.color }} aria-hidden />
            ) : null}
            <small>{v.action === "decider" ? "Decider" : `${side?.label ?? ""} ${v.action}`}</small>
            <b>{v.label}</b>
          </span>
        );
      })}
    </div>
  );
}

/**
 * Each player's line on a Counter-Strike or Valorant map, or over every map played so far, where
 * the source has them. The players are named here and nowhere else on the page.
 */
export function MapLines({ game, view }: { game: GameResult; view: MatchView }) {
  const atlas = useAtlas();
  const [whole, setWhole] = useWhole();
  const told = view.match.games.filter((g) => g.lines?.length);
  if (!game.lines?.length) return null;
  const all = whole && told.length > 1;
  // Valorant's lines (GRID's) have the agent played and the assists, not damage or a rating.
  const agents = view.discipline.id === "valorant";
  const lines = all ? summed(told) : game.lines;
  return (
    <div className="bx-mp-ml">
      {told.length > 1 ? (
        <Segmented
          label="Which maps are counted"
          options={[
            { value: "one", label: game.label },
            { value: "all", label: allOf(told.length, "maps") },
          ]}
          value={all ? "all" : "one"}
          onChange={(v) => setWhole(v === "all")}
        />
      ) : null}
      <div className="bx-mp-mls">
        {view.sides.slice(0, 2).map((side, s) => (
          <div key={s}>
            <div className="bx-mp-mlr bx-mp-mlh">
              <span>
                <i className="bx-mp-dot" style={{ background: side.color }} aria-hidden />
                {side.label}
              </span>
              <span title={agents ? "Kills, deaths, assists" : "Kills, deaths"}>
                {agents ? "K–D–A" : "K–D"}
              </span>
              <span title="Average damage per round">{agents ? "" : "ADR"}</span>
              <span title="How much a player did for the team; 1.00 is average">
                {agents ? (all ? "" : "Agent") : "Rating"}
              </span>
            </div>
            {lines
              .filter((l) => l.side === s)
              .sort((x, y) => (y.rating ?? 0) - (x.rating ?? 0) || y.kills - x.kills)
              .map((l) => {
                const who =
                  (l.playerId ? atlas.player(l.playerId)?.handle : undefined) ?? l.handle ?? "";
                const name = (
                  <>
                    <Disc
                      side={
                        l.playerId
                          ? memberOf(atlas, l.playerId, side.id ?? undefined)
                          : stranger(who, side)
                      }
                      size={24}
                    />
                    <b>{who}</b>
                  </>
                );
                return (
                  <div key={l.playerId ?? who} className="bx-mp-mlr">
                    {l.playerId ? (
                      <Go to={{ kind: "player", id: l.playerId }} className="bx-mp-mln">
                        {name}
                      </Go>
                    ) : (
                      <span className="bx-mp-mln">{name}</span>
                    )}
                    <span>
                      {l.kills}–{l.deaths}
                      {agents ? `–${l.assists}` : ""}
                    </span>
                    <span>{agents ? "" : l.adr === undefined ? "–" : Math.round(l.adr)}</span>
                    <span>
                      {agents
                        ? all
                          ? ""
                          : (l.champion ?? "–")
                        : l.rating === undefined
                          ? "–"
                          : l.rating.toFixed(2)}
                    </span>
                  </div>
                );
              })}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Each player's lines over several maps as one: the counts added up, the rates by round. */
function summed(games: GameResult[]): PlayerLine[] {
  const by = new Map<string, { lines: PlayerLine[]; rounds: number[] }>();
  for (const g of games) {
    const rounds = g.scores?.reduce((s, n) => s + n, 0) || g.rounds?.length || 1;
    for (const l of g.lines ?? []) {
      const key = `${l.side}${l.playerId ?? l.handle ?? ""}`;
      const had = by.get(key) ?? { lines: [], rounds: [] };
      had.lines.push(l);
      had.rounds.push(rounds);
      by.set(key, had);
    }
  }
  return [...by.values()].map(({ lines, rounds }) => {
    const t = totalsOf(lines, rounds)!;
    return {
      ...lines[0]!,
      kills: t.kills,
      deaths: t.deaths,
      assists: t.assists,
      adr: t.adr,
      rating: t.rating,
    };
  });
}
