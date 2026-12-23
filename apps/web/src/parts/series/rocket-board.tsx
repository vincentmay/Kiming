import type { GameResult, PlayerLine } from "@bearing/domain";
import { useAtlas } from "~/data/world/atlas";
import { Go } from "~/parts/go";
import { useWhole } from "~/ui/kept";
import { Segmented } from "~/ui/segmented";
import type { MatchView } from "~/view/match";

export function rocketSpan(game: GameResult): number {
  return Math.max(300, game.clock ?? 0);
}

/** A Rocket League line's figures, in the order the board shows them, and what each is. */
const ROCKET: {
  key: "goals" | "assists" | "saves" | "shots" | "boost";
  short: string;
  one: string;
  many: string;
  /** A figure of three digits, which needs a wider column. */
  wide?: true;
}[] = [
  { key: "goals", short: "G", one: "goal", many: "goals" },
  { key: "assists", short: "A", one: "assist", many: "assists" },
  { key: "saves", short: "SV", one: "save", many: "saves" },
  { key: "shots", short: "SH", one: "shot", many: "shots", wide: true },
  { key: "boost", short: "Boost/min", one: "boost a minute", many: "boost a minute", wide: true },
];

/** A line written out, for whoever holds the pointer over it or reads the page aloud. */
function rocketWords(line: PlayerLine): string {
  const parts = ROCKET.flatMap(({ key, one, many }) => {
    const n = line[key];
    return n === undefined
      ? []
      : [key === "boost" ? `${n} ${one}` : `${n} ${n === 1 ? one : many}`];
  });
  return [...parts, line.score !== undefined ? `score ${line.score}` : ""]
    .filter(Boolean)
    .join(", ");
}

/** "All 5 games", "Both games": what a table over a whole series counts. */
export const allOf = (n: number, many: string) => (n === 2 ? `Both ${many}` : `All ${n} ${many}`);

/** Each player's lines over several games as one, everything added up but boost, a rate. */
function added(games: GameResult[]): PlayerLine[] {
  const by = new Map<string, PlayerLine[]>();
  for (const l of games.flatMap((g) => g.lines ?? [])) {
    const key = `${l.side}${l.playerId ?? l.handle ?? ""}`;
    by.set(key, [...(by.get(key) ?? []), l]);
  }
  return [...by.values()].map((lines) => {
    const out: PlayerLine = { ...lines[0]! };
    for (const key of ["goals", "assists", "saves", "shots", "score"] as const)
      if (lines.some((l) => l[key] !== undefined))
        out[key] = lines.reduce((sum, l) => sum + (l[key] ?? 0), 0);
    const boost = lines.flatMap((l) => l.boost ?? []);
    if (boost.length) out.boost = Math.round(boost.reduce((s, n) => s + n, 0) / boost.length);
    return out;
  });
}

/**
 * A game of Rocket League as each player played it: a small table per side, best score first,
 * with their goals, assists, saves, shots and boost a minute. The game's own score closes each
 * line, and the game's best is marked.
 */
export function RocketBoard({ game, view }: { game: GameResult; view: MatchView }) {
  const atlas = useAtlas();
  const { sides } = view;
  const [whole, setWhole] = useWhole();
  const told = view.match.games.filter((g) => g.lines?.some((l) => l.goals !== undefined));
  const own = (game.lines ?? []).filter((l) => l.goals !== undefined);
  if (!own.length) return null;
  const all = whole && told.length > 1;
  const lines = all ? added(told) : own;
  const idOf = (line: PlayerLine) => {
    if (line.playerId) return line.playerId;
    const team = sides[line.side]?.id;
    const name = line.handle?.toLowerCase();
    return team && name
      ? atlas.roster(team).find((r) => r.player.handle.toLowerCase() === name)?.player.id
      : undefined;
  };
  // The best score of the game, whichever side it is on.
  const top = Math.max(...lines.map((l) => l.score ?? 0));
  const row = (line: PlayerLine, i: number) => {
    const id = idOf(line);
    const who = (id ? atlas.player(id)?.handle : undefined) ?? line.handle ?? "";
    return (
      <div key={i} className="bx-mp-rbr" title={`${who}: ${rocketWords(line)}`}>
        {id ? (
          <Go to={{ kind: "player", id }} className="bx-mp-sbn">
            {who}
          </Go>
        ) : (
          <span className="bx-mp-sbn">{who}</span>
        )}
        {ROCKET.map(({ key, wide }) => (
          <span
            key={key}
            className="bx-mp-rbn"
            data-wide={wide ? "" : undefined}
            data-lead={key === "goals" ? "" : undefined}
          >
            {line[key] ?? "–"}
          </span>
        ))}
        <span className="bx-mp-rbs" data-top={line.score === top && top > 0 ? "" : undefined}>
          {line.score ?? "–"}
        </span>
      </div>
    );
  };
  return (
    <div className="bx-mp-x bx-mp-rb">
      {told.length > 1 ? (
        <Segmented
          label="Which games are counted"
          options={[
            { value: "one", label: game.label },
            { value: "all", label: allOf(told.length, "games") },
          ]}
          value={all ? "all" : "one"}
          onChange={(v) => setWhole(v === "all")}
        />
      ) : null}
      <div className="bx-mp-rbs2">
        {sides.slice(0, 2).map((side, s) => (
          <div key={s} className="bx-mp-rbt">
            <div className="bx-mp-rbr bx-mp-rbh">
              <span className="bx-mp-sbn">
                <i className="bx-mp-dot" style={{ background: side.color }} aria-hidden />
                {side.label}
              </span>
              {ROCKET.map(({ key, short, wide }) => (
                <span key={key} className="bx-mp-rbn" data-wide={wide ? "" : undefined}>
                  {short}
                </span>
              ))}
              <span className="bx-mp-rbs">Score</span>
            </div>
            {lines
              .filter((l) => l.side === s)
              .sort((x, y) => (y.score ?? 0) - (x.score ?? 0))
              .map(row)}
          </div>
        ))}
      </div>
    </div>
  );
}
