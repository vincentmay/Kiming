import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { type Match, ordinal, type Player } from "@bearing/domain";
import { Champ } from "~/parts/marks/champion";
import { Disc } from "~/parts/marks/disc";
import { Later } from "~/parts/score/score";
import { fact, Meta } from "~/ui/facts";
import { Ping } from "~/ui/ping";
import type { Board } from "~/view/board";
import { didWin, scoreLine } from "~/view/live";
import { fieldPlace } from "~/view/match";

/** A figure of a row with its word under it: "38" over "Kills". */
function Cell({ value, label, dim }: { value: ReactNode; label: string; dim?: boolean }) {
  return (
    <span className="bx-pl-c" data-dim={dim ? "" : undefined}>
      <b>{value}</b>
      <small>{label}</small>
    </span>
  );
}

/** What a player did in one match: their lines of its maps or games, added up. */
export function ownFigures(match: Match, playerId: string, patch: string | undefined): ReactNode[] {
  const lines = match.games.flatMap((g) => g.lines?.filter((l) => l.playerId === playerId) ?? []);
  if (!lines.length) return [];
  const sum = (f: (l: (typeof lines)[number]) => number | undefined) =>
    lines.reduce((n, l) => n + (f(l) ?? 0), 0);
  if (lines.some((l) => l.goals !== undefined))
    return [
      <Cell key="g" value={sum((l) => l.goals)} label="Goals" />,
      <Cell key="a" value={sum((l) => l.assists)} label="Assists" />,
      <Cell key="s" value={sum((l) => l.saves)} label="Saves" />,
      <Cell key="h" value={sum((l) => l.shots)} label="Shots" />,
    ];
  const rated = lines.filter((l) => l.rating !== undefined);
  const champions = [...new Set(lines.flatMap((l) => l.champion ?? []))];
  return [
    ...(champions.length
      ? [
          <span key="c" className="bx-pl-champs" aria-label={`Played ${champions.join(", ")}`}>
            {champions.slice(0, 5).map((name) => (
              <Champ
                key={name}
                champion={{ name, key: name.replace(/[^A-Za-z]/g, "") }}
                patch={patch}
                size={24}
              />
            ))}
          </span>,
        ]
      : []),
    <Cell key="k" value={sum((l) => l.kills)} label="Kills" />,
    <Cell key="d" value={sum((l) => l.deaths)} label="Deaths" />,
    <Cell key="a" value={sum((l) => l.assists)} label="Assists" />,
    ...(rated.length
      ? [
          <Cell
            key="r"
            value={(rated.reduce((n, l) => n + l.rating!, 0) / rated.length).toFixed(2)}
            label="Map rating"
          />,
        ]
      : []),
  ];
}

/** The names of the figures over their columns, said once; a phone says them in each row. */
export function FiguresHead({ matches, playerId }: { matches: Match[]; playerId: string }) {
  const lines = matches.flatMap((m) =>
    m.games.flatMap((g) => g.lines?.filter((l) => l.playerId === playerId) ?? []),
  );
  if (!lines.length) return null;
  const names = lines.some((l) => l.goals !== undefined)
    ? ["Goals", "Assists", "Saves", "Shots"]
    : [
        ...(lines.some((l) => l.champion) ? ["Champions"] : []),
        "Kills",
        "Deaths",
        "Assists",
        ...(lines.some((l) => l.rating !== undefined) ? ["Map rating"] : []),
      ];
  return (
    <div className="bx-pl-row bx-pl-head" aria-hidden>
      <span />
      <span />
      <span className="bx-pl-cells">
        <span>Result</span>
        {names.map((n) => (
          <span key={n}>{n}</span>
        ))}
      </span>
    </div>
  );
}

/**
 * One match as the player's own row: the day, whom it was against (or which race), and what the
 * player did in it. In a team: won or lost with the series' score from their side, then their
 * own figures. Alone in a game of two: the colour played (chess) and the result. In a field of
 * many: their own place of how many, never the names of others.
 */
export function OwnRow({
  board,
  match,
  player,
  subject,
}: {
  board: Board;
  match: Match;
  player: Player;
  /** Whose side the player is on: their team, or themselves. */
  subject: string;
}) {
  const { atlas, times } = board;
  const view = board.view(match);
  const live = match.status === "live";
  const done = match.status === "finished";
  const me = match.sides.findIndex((s) => s.competitorId === subject);
  const two = !view.solo && view.sides.length === 2;
  const other = two ? view.sides[1 - Math.max(0, me)] : undefined;
  const hidden = view.veiled && match.status !== "scheduled";
  const cells: ReactNode[] = [];
  if (two) {
    // Chess: who has white is the first game's to say, else the side named first.
    if (player.discipline === "chess" && match.bestOf <= 1) {
      const white = (match.games[0]?.firstSide ?? 0) === me;
      cells.push(
        <span key="col" className="bx-pl-col" data-w={white ? "" : undefined}>
          <i aria-hidden />
          {white ? "White" : "Black"}
        </span>,
      );
    }
    const score = scoreLine(match).split("–");
    // A game of chess is written White's result first ("0–1": Black won), whoever's page it is.
    const chessGame = player.discipline === "chess" && match.bestOf <= 1;
    const whiteAt = match.games[0]?.firstSide ?? 0;
    const mine = chessGame
      ? (whiteAt === 1 ? [...score].reverse() : score).join("–")
      : (me === 1 ? [...score].reverse() : score).join("–");
    const won = done ? didWin(match, subject) : undefined;
    if (hidden) cells.push(<Later key="res" id={match.id} />);
    else if (done)
      cells.push(
        <Cell
          key="res"
          value={won === "draw" ? "Draw" : won ? "Won" : "Lost"}
          label={mine}
          dim={won === false}
        />,
      );
    else if (live) cells.push(<Cell key="res" value={mine} label="so far" />);
    else cells.push(<Cell key="res" value={times.clock(match.scheduledAt)} label="Starts" />);
    if (done && !hidden && subject !== player.id) {
      const patch = match.games.find((g) => g.draft?.patch)?.draft?.patch;
      cells.push(...ownFigures(match, player.id, patch));
    }
  } else {
    const field = match.sides.length;
    const place = fieldPlace(view, player.id);
    if (hidden) cells.push(<Later key="res" id={match.id} />);
    else if (place)
      cells.push(
        <Cell
          key="res"
          value={ordinal(place)}
          label={live && view.race !== "knockout" ? `of ${field} now` : `of ${field}`}
        />,
      );
    else if (live)
      // Of a knockout, nobody without a place is out yet: they are one of those left.
      cells.push(
        view.race === "knockout" ? (
          <Cell
            key="res"
            value="Still in"
            label={`of ${field - (match.ranking?.length ?? 0)} left`}
          />
        ) : (
          <Cell key="res" value="Racing" label={`${field} began`} />
        ),
      );
    else if (!done)
      cells.push(<Cell key="res" value={times.clock(match.scheduledAt)} label="Starts" />);
  }
  const event = atlas.tournamentOf(match);
  return (
    <Link
      to="/match/$matchId"
      params={{ matchId: match.id }}
      className="bx-pl-row"
      data-s={live ? "live" : done ? "done" : "next"}
      data-figs={cells.length > 2 ? "" : undefined}
    >
      <span className="bx-pl-when">
        {live ? (
          <>
            <Ping />
            Live
          </>
        ) : (
          times.date(match.scheduledAt).replace(/^\S+ /, "")
        )}
      </span>
      <span className="bx-pl-who">
        <b>
          {other ? (
            <>
              <Disc side={other} size={22} />
              <span>{other.name}</span>
            </>
          ) : (
            <span>{view.where}</span>
          )}
        </b>
        <Meta facts={[fact.lead(event.short || event.name), two ? view.where : ""]} />
      </span>
      <span className="bx-pl-cells">{cells}</span>
    </Link>
  );
}
