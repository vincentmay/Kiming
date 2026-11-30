import type { GameResult, PlayerLine } from "@bearing/domain";
import { formatPoints, ordinal, raceTime, seriesScore } from "@bearing/domain";
import { type CSSProperties, type ReactNode, useId } from "react";
import {
  type Dot,
  type MatchView,
  type SideView,
  rocketClock,
  roundDots,
  roundSlots,
} from "./model";
import { useAtlas } from "../lib/world";
import { Go } from "./links";
import { gameClock } from "./time";
import { Champ, Clockline, Disc, Dots, Meta, Role } from "./ui";

/** How much of a League game the line shows: thirty-six minutes, or more once a game runs long. */
function lolSpan(game: GameResult): number {
  return Math.max(36 * 60, (game.clock ?? 0) * 1.04);
}

function rocketSpan(game: GameResult): number {
  return Math.max(300, game.clock ?? 0);
}

function tally(dots: Dot[]): string {
  const won = (side: number) => dots.filter((x) => x.k === "won" && x.side === side).length;
  return `${won(0)}–${won(1)}`;
}

const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * One row of a series in its panel: the name large, the score at the right, a small line under
 * it, and under that whatever the game draws (rounds, a clock, a scoreboard) across the width.
 */
function Row({
  name,
  score,
  line,
  live = false,
  dim = false,
  aside,
  children,
}: {
  name: ReactNode;
  score?: ReactNode;
  line: string;
  live?: boolean;
  dim?: boolean;
  /** Something small at the right of the line, such as the goals of a game. */
  aside?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="bx-mp-g" data-live={live ? "" : undefined} data-dim={dim ? "" : undefined}>
      <b>{name}</b>
      <span className="bx-mp-r">{score}</span>
      <small>
        <Meta facts={[line]} />
      </small>
      <span className="bx-mp-aside">{aside}</span>
      {children}
    </div>
  );
}

/**
 * Rounds above the line for one side and below it for the other: the momentum of a map. Each
 * side's short name stands at the start of its own row.
 */
function Momentum({ game, sides }: { game: GameResult; sides: SideView[] }) {
  const rounds = game.rounds ?? [];
  const slots = Array.from({ length: 24 }, (_, i) => rounds[i]?.winner);
  const row = (side: number) => [
    <span key={`n-${side}`} className="bx-mp-mom-n">
      {sides[side]?.label}
    </span>,
    ...slots.flatMap((winner, i) => [
      i === 12 ? <span key={`gap-${side}`} /> : null,
      <i
        key={`${side}-${i}`}
        data-on={winner === side ? "" : undefined}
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

/** A game not yet played is either certain to come or only needed if the series goes on. */
function toCome(view: MatchView, index: number): string {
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
function GoldLead({ lead, sides }: { lead: number[]; sides: SideView[] }) {
  const id = useId();
  const top = Math.max(1500, ...lead.map(Math.abs));
  const last = lead.length - 1;
  const y = (value: number) => 20 - (value / top) * 18;
  const line = lead.map((value, i) => `${i ? "L" : "M"}${i},${y(value).toFixed(2)}`).join("");
  const area = `${line}L${last},20L0,20Z`;
  const end = lead[last] ?? 0;
  const ahead = sides[end >= 0 ? 0 : 1];
  return (
    <div className="bx-mp-x bx-mp-gold">
      <span>
        Gold{" "}
        {Math.abs(end) >= 100 && ahead ? (
          <b>
            {ahead.label} +{thousands(Math.abs(end))}
          </b>
        ) : (
          <b>level</b>
        )}
      </span>
      <svg viewBox={`0 0 ${last} 40`} preserveAspectRatio="none" aria-hidden>
        <clipPath id={`${id}a`}>
          <rect x="0" y="0" width={last} height="20" />
        </clipPath>
        <clipPath id={`${id}b`}>
          <rect x="0" y="20" width={last} height="20" />
        </clipPath>
        <path d={area} fill={sides[0]?.color} clipPath={`url(#${id}a)`} />
        <path d={area} fill={sides[1]?.color} clipPath={`url(#${id}b)`} />
      </svg>
    </div>
  );
}

const LANE = ["top", "jungle", "mid", "bot", "support"];
const lane = (line: PlayerLine) => {
  const at = LANE.indexOf((line.role ?? "").toLowerCase());
  return at < 0 ? LANE.length : at;
};
const thousands = (n: number) => `${(n / 1000).toFixed(1)}k`;

/**
 * A game of League of Legends as it was played: lane against lane, each player with the
 * champion they took and their kills, deaths and assists, and beneath them what each side
 * denied the other.
 */
function Scoreboard({ game, sides }: { game: GameResult; sides: SideView[] }) {
  const atlas = useAtlas();
  // A line that names a player without saying who they are is matched to the side's own
  // people by that name, so that it still leads to their page.
  const idOf = (line: PlayerLine) => {
    if (line.playerId) return line.playerId;
    const team = sides[line.side]?.id;
    const name = line.handle?.toLowerCase();
    return team && name
      ? atlas.roster(team).find((r) => r.player.handle.toLowerCase() === name)?.player.id
      : undefined;
  };
  const { draft, lines } = game;
  if (!draft && !lines?.length) return null;
  const patch = draft?.patch;
  const of = (side: number) =>
    (lines ?? []).filter((l) => l.side === side).sort((x, y) => lane(x) - lane(y));
  const [left, right] = [of(0), of(1)];
  const rows = Math.max(left.length, right.length, lines?.length ? 0 : 5);
  const half = (line: PlayerLine | undefined, side: number, row: number) => {
    const name = line?.champion ?? draft?.picks[side]?.[row]?.name;
    const champion = name
      ? (draft?.picks[side]?.find((c) => c.name === name) ?? { name })
      : undefined;
    const id = line ? idOf(line) : undefined;
    const who = (id ? atlas.player(id)?.handle : undefined) ?? line?.handle;
    return (
      <span className="bx-mp-sbh" data-side={side}>
        {champion ? <Champ champion={champion} patch={patch} /> : <span className="bx-champ" />}
        {line ? (
          <>
            {id ? (
              <Go to={{ kind: "player", id }} className="bx-mp-sbn">
                {who ?? champion?.name}
              </Go>
            ) : (
              <span className="bx-mp-sbn">{who ?? champion?.name}</span>
            )}
            {line.gold !== undefined ? (
              <span className="bx-mp-sbg">{thousands(line.gold)}</span>
            ) : null}
            <span className="bx-mp-sbk">
              <b>{line.kills}</b>–{line.deaths}–{line.assists}
            </span>
          </>
        ) : (
          <span className="bx-mp-sbn">{champion?.name}</span>
        )}
      </span>
    );
  };
  return (
    <div className="bx-mp-x bx-mp-sb">
      {Array.from({ length: rows }, (_, row) => (
        <div key={row} className="bx-mp-sbr">
          {half(left[row], 0, row)}
          <Role role={left[row]?.role ?? right[row]?.role ?? LANE[row]} bare />
          {half(right[row], 1, row)}
        </div>
      ))}
      {draft?.bans.some((b) => b.length) ? (
        <div className="bx-mp-sbr bx-mp-sbb">
          {[0, 1].flatMap((side) => [
            side ? <span key="mid" /> : null,
            <span key={side} className="bx-mp-sbh" data-side={side}>
              {(draft.bans[side] ?? []).map((c) => (
                <Champ key={c.name} champion={c} patch={patch} size={20} out />
              ))}
            </span>,
          ])}
        </div>
      ) : null}
    </div>
  );
}

/**
 * A game of Dota 2 as OpenDota records it: each side's five, the richest first, with the hero
 * they played, their net worth and their kills, deaths and assists; beneath them the heroes each
 * side banned. Dota's positions are not in the record, so players are not set against one
 * another position by position as League's lanes are.
 */
function DotaBoard({ game }: { game: GameResult }) {
  const atlas = useAtlas();
  const { draft, lines } = game;
  if (!draft && !lines?.length) return null;
  const of = (side: number) =>
    (lines ?? []).filter((l) => l.side === side).sort((x, y) => (y.gold ?? 0) - (x.gold ?? 0));
  const [left, right] = [of(0), of(1)];
  const rows = Math.max(left.length, right.length, lines?.length ? 0 : 5);
  const half = (line: PlayerLine | undefined, side: number, row: number) => {
    const name = line?.champion ?? draft?.picks[side]?.[row]?.name;
    const hero = name ? (draft?.picks[side]?.find((c) => c.name === name) ?? { name }) : undefined;
    const who = (line?.playerId ? atlas.player(line.playerId)?.handle : undefined) ?? line?.handle;
    return (
      <span className="bx-mp-sbh" data-side={side}>
        {hero ? (
          <Champ champion={hero} patch={undefined} game="dota2" />
        ) : (
          <span className="bx-champ" />
        )}
        {line ? (
          <>
            {line.playerId ? (
              <Go to={{ kind: "player", id: line.playerId }} className="bx-mp-sbn">
                {who ?? hero?.name}
              </Go>
            ) : (
              <span className="bx-mp-sbn">{who ?? hero?.name}</span>
            )}
            {line.gold !== undefined ? (
              <span className="bx-mp-sbg">{thousands(line.gold)}</span>
            ) : null}
            <span className="bx-mp-sbk">
              <b>{line.kills}</b>–{line.deaths}–{line.assists}
            </span>
          </>
        ) : (
          <span className="bx-mp-sbn">{hero?.name}</span>
        )}
      </span>
    );
  };
  // Over the five of each side: which side of the map it played, and its net worth at the end.
  const worth = netWorths(game);
  const head = [0, 1].map((side) =>
    [
      game.firstSide === undefined ? "" : game.firstSide === side ? "Radiant" : "Dire",
      worth ? `${thousands(worth[side]!)} net worth` : "",
    ]
      .filter(Boolean)
      .join(" · "),
  );
  return (
    <div className="bx-mp-x bx-mp-sb" data-game="dota2">
      {head.some(Boolean) ? (
        <div className="bx-mp-sbr">
          {head.map((text, side) => [
            side ? <span key="mid" /> : null,
            <span key={side} className="bx-mp-sbh" data-side={side}>
              <small>{text}</small>
            </span>,
          ])}
        </div>
      ) : null}
      {Array.from({ length: rows }, (_, row) => (
        <div key={row} className="bx-mp-sbr">
          {half(left[row], 0, row)}
          <span />
          {half(right[row], 1, row)}
        </div>
      ))}
      {draft?.bans.some((b) => b.length) ? (
        <div className="bx-mp-sbr bx-mp-sbb">
          {[0, 1].flatMap((side) => [
            side ? <span key="mid" /> : null,
            <span key={side} className="bx-mp-sbh" data-side={side}>
              {(draft.bans[side] ?? []).map((c) => (
                <Champ key={c.name} champion={c} patch={undefined} game="dota2" size={20} out />
              ))}
            </span>,
          ])}
        </div>
      ) : null}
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
  { key: "boost", short: "BPM", one: "boost a minute", many: "boost a minute", wide: true },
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

/**
 * A game of Rocket League as each player played it: a small table per side, best score first,
 * with their goals, assists, saves, shots and boost a minute. The game's own score closes each
 * line, and the game's best is marked.
 */
function RocketBoard({ game, sides }: { game: GameResult; sides: SideView[] }) {
  const atlas = useAtlas();
  const lines = (game.lines ?? []).filter((l) => l.goals !== undefined);
  if (!lines.length) return null;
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

/** Every round of a Counter-Strike map on one line: the halves, then each overtime, apart. */
function roundLine(game: GameResult, sides: SideView[]): { dots: Dot[]; parts: string[] } {
  const slots = roundSlots(game);
  const dots: Dot[] = [];
  const parts: string[] = [];
  for (let from = 0; from < slots; from += from < 24 ? 12 : 6) {
    const row = roundDots(game, sides, from, from + (from < 24 ? 12 : 6));
    if (!row.length) continue;
    if (dots.length) dots.push({ k: "gap" });
    dots.push(...row);
    if (row.some((x) => x.k === "won")) parts.push(tally(row));
  }
  return { dots, parts };
}

/** One map or game of a series, in the full form for its game. */
export function GameRow({
  game,
  index,
  view,
}: {
  game: GameResult;
  index: number;
  view: MatchView;
}) {
  const { sides, discipline } = view;
  const d = discipline.id;
  const live = game.status === "live";
  const done = game.status === "finished";
  // "Map 2" leads the line under a map's name; a game called "Game 2" needs no second telling.
  const unit = upper(`${discipline.unit.one} ${index + 1}`);
  const lead = game.label === unit ? [] : [unit];
  const winner = typeof game.winner === "number" ? sides[game.winner]?.name : undefined;
  const said = (...parts: (string | false | undefined)[]) =>
    [...lead, ...parts].filter(Boolean).join(" · ");
  const score = game.scores?.join("–");

  if (game.status === "scheduled") {
    return <Row name={game.label} line={said(toCome(view, index))} dim />;
  }

  // Only the result of the game is known, not what happened in it.
  if (!game.rounds && !game.events && !game.scores && !game.chess && !game.cup && !game.lines) {
    const length = game.clock ? ` · ${Math.round(game.clock / 60)} min` : "";
    return (
      <Row
        name={game.label}
        live={live}
        line={said(
          live ? "being played" : winner ? `won by ${winner}${length}` : "played",
          game.detail,
        )}
      />
    );
  }

  if (d === "cs2") {
    const { dots, parts } = roundLine(game, sides);
    const round = (game.rounds?.length ?? 0) + 1;
    return (
      <Row
        name={game.label}
        score={score}
        live={live}
        line={
          live
            ? said(`round ${round}, first to 13`)
            : said(
                winner && `won by ${winner}`,
                game.detail,
                parts.length > 1 && `by half ${parts.join(", ")}`,
              )
        }
      >
        {dots.length ? (
          <div className="bx-mp-x bx-mp-rounds">
            <Dots dots={dots} sides={sides} size={live ? 11 : 9} gap={live ? 5 : 4} />
          </div>
        ) : null}
        {live ? <Momentum game={game} sides={sides} /> : null}
      </Row>
    );
  }

  if (d === "lol") {
    const span = lolSpan(game);
    const marks = Array.from({ length: Math.floor(span / 600) + 1 }, (_, i) => ({
      at: i * 600,
      text: String(i * 10),
    }));
    const minutes = Math.round((game.clock ?? 0) / 60);
    return (
      <Row
        name={game.label}
        live={live}
        score={
          score ? (
            <>
              {score}
              <small>kills</small>
            </>
          ) : undefined
        }
        line={
          live
            ? said(gameClock(game.clock ?? 0))
            : said(winner && `won by ${winner}`, `${minutes} min`)
        }
      >
        {game.events ? (
          <div className="bx-mp-x bx-mp-clock">
            <Clockline
              events={game.events}
              sides={sides}
              span={span}
              at={game.clock ?? 0}
              live={live}
              two
              labels={marks}
            />
          </div>
        ) : null}
        {game.lead && game.lead.length > 2 ? <GoldLead lead={game.lead} sides={sides} /> : null}
        <Scoreboard game={game} sides={sides} />
      </Row>
    );
  }

  if (d === "dota2") {
    // What OpenDota gives of a game that is over: the kills and the length here; who played
    // Radiant, each side's net worth, the draft and every player's line on the board.
    return (
      <Row
        name={game.label}
        live={live}
        score={
          score ? (
            <>
              {score}
              <small>kills</small>
            </>
          ) : undefined
        }
        line={said(
          live ? "being played" : winner && `won by ${winner}`,
          game.clock ? `${Math.round(game.clock / 60)} min` : undefined,
        )}
      >
        <DotaBoard game={game} />
      </Row>
    );
  }

  if (d === "rocket-league") {
    if (live) {
      const overtime = (game.clock ?? 0) > 300;
      return (
        <Row
          name={game.label}
          score={score}
          live
          line={said(overtime ? `overtime ${rocketClock(game)}` : `${rocketClock(game)} left`)}
        >
          <div className="bx-mp-x bx-mp-clock">
            <Clockline
              events={game.events ?? []}
              sides={sides}
              span={rocketSpan(game)}
              at={game.clock ?? 0}
              live
              labels={[
                { at: 0, text: "5:00" },
                { at: 150, text: "2:30" },
                { at: 300, text: "0:00", end: !overtime },
              ]}
            />
          </div>
        </Row>
      );
    }
    // The goals in the order they fell, each saying when.
    const goals: Dot[] = (game.events ?? []).map((e) => ({
      k: "won",
      side: e.side,
      label: `${sides[e.side]?.name ?? ""}, ${e.at > 300 ? "overtime" : gameClock(300 - e.at)}`,
    }));
    return (
      <Row
        name={game.label}
        score={score}
        line={said(winner && `won by ${winner}`, game.detail)}
        aside={goals.length ? <Dots dots={goals} sides={sides} size={10} gap={3} fix /> : undefined}
      >
        <RocketBoard game={game} sides={sides} />
      </Row>
    );
  }

  if (d === "chess") {
    // The board itself stands under the top card; a row says how the game went.
    const parts = game.detail?.split(" · ") ?? [];
    const result =
      game.winner === "draw" ? "½–½" : game.winner === 0 ? "1–0" : game.winner === 1 ? "0–1" : "";
    return (
      <Row
        name={game.label}
        live={live}
        score={live ? `Move ${game.chess?.move ?? 1}` : done ? result : undefined}
        line={said(
          done && (game.winner === "draw" ? "draw" : winner && `won by ${winner}`),
          ...parts,
        )}
      />
    );
  }

  return (
    <Row
      name={game.label}
      live={live}
      score={score}
      line={said(live ? "being played" : winner && `won by ${winner}`, game.detail)}
    />
  );
}

/**
 * A field of drivers: a row each, with the rounds they have won and their points; in a time
 * attack their best time, in a knockout the place they went out in.
 */
export function CupStandings({ view }: { view: MatchView }) {
  const game = view.game ?? view.match.games.at(-1);
  const rounds = game?.cup?.rounds ?? [];
  const limit = game?.cup?.limit;
  const atLimit = view.standings.filter((s) => s.finalist).map((s) => s.side.name);
  const race = view.tournament.stages.find((s) => s.id === view.match.stageId)?.rules?.race;
  const times = game?.times;
  const out = view.match.ranking ?? [];
  const left = view.sides.length - out.length;
  const valueOf = (index: number, points: number): string => {
    if (times) return raceTime(times[index] ?? -1);
    if (race === "knockout") {
      const at = out.indexOf(index);
      return at < 0 ? "" : ordinal(left + at + 1);
    }
    return formatPoints(points);
  };
  return (
    <>
      <Row
        name={game?.label ?? "Standings"}
        live={game?.status === "live"}
        score={
          game?.cup
            ? `Round ${game.cup.round}`
            : race === "knockout" && view.live
              ? `${left} left`
              : undefined
        }
        line={
          limit
            ? `first to ${limit}, then one round`
            : times
              ? "best time on the track"
              : race === "knockout"
                ? "the slowest out after each round"
                : "points"
        }
      />
      {view.standings.map(({ side, index, points, finalist }) => (
        <Go
          key={index}
          to={{ kind: "player", id: side.id ?? "" }}
          className={rounds.length ? "bx-mp-li bx-mp-lane" : "bx-mp-li bx-mp-lane bx-mp-plain"}
        >
          <span>
            <Disc side={side} size={26} />
            <b>{side.name}</b>
          </span>
          {/* The rounds each won, where they are on record. */}
          {rounds.length ? (
            <Dots
              dots={rounds
                .filter((order) => order[0] === index)
                .map((): Dot => ({ k: "won", side: index, label: "Round won" }))}
              sides={view.sides}
              size={11}
              gap={4}
              fix
              wrap
            />
          ) : null}
          <em data-at={finalist ? "" : undefined}>{valueOf(index, points)}</em>
        </Go>
      ))}
      {atLimit.length && view.live ? (
        <p className="bx-mp-foot">
          {atLimit.join(" and ")} {atLimit.length === 1 ? "is" : "are"} at the limit and{" "}
          {atLimit.length === 1 ? "wins" : "win"} the match with a round win.
        </p>
      ) : null}
    </>
  );
}

/** The places one driver took, round by round. Filled when they won the round. */
export function CupPlaces({ view, index }: { view: MatchView; index: number }) {
  const game = view.game ?? view.match.games.at(-1);
  const rounds = game?.cup?.rounds ?? [];
  const side = view.sides[index];
  if (!side || !rounds.length) return null;
  const wins = rounds.filter((order) => order[0] === index).length;
  return (
    <Row
      name={
        <span className="bx-mp-who">
          <Disc side={side} size={26} />
          {side.name}
        </span>
      }
      score={`${wins} of ${rounds.length}`}
      line="place in each round"
    >
      <div className="bx-mp-x bx-mp-places">
        <span
          className="bx-dots bx-fix bx-wrap"
          style={{ "--ds": "22px", "--dg": "5px" } as CSSProperties}
        >
          {rounds.map((order, i) => {
            const place = order.indexOf(index) + 1;
            return (
              <i
                key={i}
                className={place === 1 ? "bx-dot-num" : "bx-dot-num bx-dot-open"}
                style={place === 1 ? { background: side.color } : undefined}
                title={`Round ${i + 1}, place ${place}`}
              >
                {place}
              </i>
            );
          })}
          {game?.status === "live" ? <i className="bx-dot-now" /> : null}
        </span>
      </div>
    </Row>
  );
}
