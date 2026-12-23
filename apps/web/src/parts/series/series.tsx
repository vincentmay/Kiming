import { type KeyboardEvent, useId } from "react";
import { Block } from "~/ui/block";
import { useInAddress } from "~/ui/in-address";
import { useFold } from "~/ui/kept";
import { Ping } from "~/ui/ping";
import { bestOf, type MatchView } from "~/view/match";
import { capital } from "~/view/words";
import { Field } from "./field";
import { GameRow } from "./game-row";
import { MapLines, ordered, Veto } from "./maps";

/**
 * The games or maps of a series. Where each has much to show (a League game's lanes, a Rocket
 * League board) they are tabs: each tab says who won it and by how much, so the row of them
 * tells the series at a glance, and the one picked opens below. Otherwise a short list.
 */
export function Series({ view }: { view: MatchView }) {
  const id = useId();
  const [picked, keep] = useInAddress("game");
  const [, setWhole] = useFold("whole");
  const { match, sides } = view;
  const pick = picked === undefined ? undefined : picked - 1;
  // A game asked for is that game, also where all of them were counted together before.
  const setPick = (index: number) => {
    setWhole(false);
    keep(index + 1, { whole: undefined });
  };
  const unit = view.discipline.unit.many;
  const cap = capital(unit);
  const aside = match.bestOf > 1 ? bestOf(match.bestOf) : undefined;
  const all = match.games.map((game, index) => ({ game, index }));
  const played = all.filter((x) => x.game.status !== "scheduled");
  const rich = match.games.some((g) => g.lines?.length || g.draft || g.events?.length);
  const byMap = view.discipline.id === "cs2" || view.discipline.id === "valorant";
  // Only who won each game is known: the series in one row, each game its winner.
  const bare = played.every(
    ({ game: g }) =>
      !g.scores && !g.rounds && !g.lines && !g.events && !g.chess && !g.cup && !g.moves,
  );
  if (bare && played.length > 1 && played.length <= 7)
    return (
      <Block cap={cap} aside={aside}>
        <div className="bx-mp-tabs" data-static="">
          {played.map(({ game: g, index }) => {
            const won = typeof g.winner === "number" ? sides[g.winner] : undefined;
            return (
              <span key={index} data-live={g.status === "live" ? "" : undefined}>
                <span>{g.label}</span>
                <b>
                  {g.status === "live" ? (
                    <Ping />
                  ) : won ? (
                    <i className="bx-mp-dot" style={{ background: won.color }} aria-hidden />
                  ) : null}
                  <span>
                    {g.status === "live"
                      ? "Now"
                      : played.length > 4
                        ? won?.short || won?.label || "–"
                        : (won?.label ?? "–")}
                  </span>
                </b>
              </span>
            );
          })}
        </div>
        <Veto view={view} />
      </Block>
    );
  if (!rich || played.length < 2)
    return (
      <Block cap={cap} aside={aside}>
        {ordered(match.games).map(({ game, index }) => (
          <GameRow key={index} game={game} index={index} view={view} />
        ))}
        {/* A series of one map has no tabs: its players stand right under it. */}
        {played.length === 1 && byMap ? <MapLines game={played[0]!.game} view={view} /> : null}
        <Veto view={view} />
      </Block>
    );
  // Once the series is over, games it did not need are not games.
  const shown = match.status === "finished" ? played : all;
  const live = played.find((x) => x.game.status === "live");
  const at =
    pick !== undefined && match.games[pick]?.status !== "scheduled"
      ? pick
      : (live ?? played.at(-1)!).index;
  const game = match.games[at]!;
  const move = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    const order = played.map((x) => x.index);
    const next = order[(order.indexOf(at) + step + order.length) % order.length];
    if (next === undefined) return;
    e.preventDefault();
    setPick(next);
    document.getElementById(`${id}t${next}`)?.focus();
  };
  return (
    <Block cap={cap} aside={aside}>
      <div className="bx-mp-tabs" role="tablist" aria-label={cap} onKeyDown={move}>
        {shown.map(({ game: g, index }) => {
          const won = typeof g.winner === "number" ? sides[g.winner] : undefined;
          const open = g.status === "scheduled";
          return (
            <button
              key={index}
              id={`${id}t${index}`}
              type="button"
              role="tab"
              aria-selected={index === at}
              aria-controls={`${id}p`}
              tabIndex={index === at ? 0 : -1}
              disabled={open}
              data-live={g.status === "live" ? "" : undefined}
              onClick={() => setPick(index)}
            >
              {/* Five or more tabs: "Game 4" says just "4", under the block's own heading. */}
              <span>{shown.length > 4 ? g.label.replace(/^(game|map) /i, "") : g.label}</span>
              <b>
                {g.status === "live" ? (
                  <Ping />
                ) : won ? (
                  <i className="bx-mp-dot" style={{ background: won.color }} aria-hidden />
                ) : null}
                {/* Five or more tabs leave a winner's short code room, not its name. */}
                <span>
                  {open
                    ? "–"
                    : g.scores
                      ? g.scores.join("–")
                      : shown.length > 4
                        ? won?.short || won?.label || ""
                        : (won?.label ?? "")}
                </span>
              </b>
            </button>
          );
        })}
      </div>
      <div role="tabpanel" id={`${id}p`} aria-labelledby={`${id}t${at}`} className="bx-mp-tp">
        <GameRow game={game} index={at} view={view} tabbed />
        {byMap ? <MapLines game={game} view={view} /> : null}
        {/* The game's recording goes here, once a source gives one (`parts/streams`). */}
      </div>
      <Veto view={view} />
    </Block>
  );
}

/** What is going on in a match that has begun, as the multi-view shows it under one in focus. */
export function HowItGoes({ view }: { view: MatchView }) {
  if (view.veiled || view.match.games.every((g) => g.status === "scheduled")) return null;
  return view.solo ? <Field view={view} /> : <Series view={view} />;
}
