import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { countryName, type Match, ordinal } from "@bearing/domain";
import { useFold } from "~/ui/kept";
import { More } from "~/ui/more";
import { Ping } from "~/ui/ping";
import type { Board } from "~/view/board";
import { achievements } from "~/view/live";
import { rankingLabel, rankOf } from "~/view/ranking/systems";
import { fieldPlace } from "~/view/match";
import { Duel, Heads } from "./duel";
import type { Subject } from "./subject";

/** Two plain facts beside each other: no contest, no one ahead. */
export function Facing({ label, a, b }: { label: string; a: ReactNode; b: ReactNode }) {
  if (!a && !b) return null;
  return (
    <div className="bx-cmp-duel" data-plain="">
      <span className="bx-cmp-fig">
        <b>{a || "–"}</b>
      </span>
      <span className="bx-cmp-mid">
        <small>{label}</small>
      </span>
      <span className="bx-cmp-fig" data-end="">
        <b>{b || "–"}</b>
      </span>
    </div>
  );
}

/** A race both drove in, with the place of each. */
interface Shared {
  match: Match;
  places: [number, number];
}

/** The races two drivers were both placed in, the latest first. */
export function sharedRaces(board: Board, matches: Match[], a: string, b: string): Shared[] {
  return matches
    .filter((m) => m.sides.length > 2 && !m.veiled)
    .flatMap((m): Shared[] => {
      const view = board.view(m);
      const x = fieldPlace(view, a);
      const y = fieldPlace(view, b);
      return x && y ? [{ match: m, places: [x, y] }] : [];
    })
    .sort((x, y) => y.match.scheduledAt.localeCompare(x.match.scheduledAt));
}

/**
 * Two Trackmania drivers: who came in ahead where both drove, and what each has done on its own.
 * They have no games against each other to count, only places in the same field.
 */
export function RaceCompare({
  board,
  A,
  B,
  matches,
}: {
  board: Board;
  A: Subject;
  B: Subject;
  matches: [Match[], Match[]];
}) {
  const { atlas } = board;
  const [all, setAll] = useFold("raceCompare");
  const shared = sharedRaces(board, matches[0], A.id, B.id);
  const own = ([0, 1] as const).map((i) => {
    const id = i ? B.id : A.id;
    // A race still being driven has no places yet.
    const places = matches[i].flatMap((m) => {
      const place =
        m.sides.length > 2 && m.status === "finished" ? fieldPlace(board.view(m), id) : undefined;
      return place ? [{ place, of: m.sides.length }] : [];
    });
    // Where the event's own table has them; a single race only for who has no event over yet.
    const top = achievements(atlas, id)[0];
    const race = [...places].sort((x, y) => x.place - y.place || y.of - x.of)[0];
    const best = top
      ? { place: top.p.rank, said: top.t.short || top.t.name }
      : race && { place: race.place, said: `of ${race.of} in a race` };
    return {
      races: places.length,
      // In the front half of the field: a place says little without how many drove.
      front: places.length
        ? places.filter((p) => p.place <= p.of / 2).length / places.length
        : undefined,
      best,
      country: (atlas.player(id)?.country && countryName(atlas.player(id)!.country)) || "",
    };
  });
  const shown = all ? shared : shared.slice(0, 5);
  return (
    <>
      {shared.length ? (
        <>
          <h2 className="bx-h2">
            Races both drove
            {shared.length > 5 ? (
              <More open={all} count={shared.length} onClick={() => setAll(!all)} />
            ) : null}
          </h2>
          <div className="bx-panel bx-cmp-list">
            {shown.map(({ match, places }) => {
              const t = atlas.tournamentOf(match);
              const live = match.status === "live";
              return (
                <Link
                  key={match.id}
                  to="/match/$matchId"
                  params={{ matchId: match.id }}
                  className="bx-cmp-mr"
                >
                  <span className="bx-cmp-mw">
                    <b>{t.short || t.name}</b>
                    <small>
                      {live ? (
                        <em className="bx-cmp-live">
                          <Ping /> Live
                        </em>
                      ) : (
                        board.times.date(match.scheduledAt)
                      )}
                      <span>{board.view(match).where}</span>
                    </small>
                  </span>
                  <span className="bx-cmp-ms" data-w={places[0] < places[1] ? "a" : "b"}>
                    <b data-s="a">{ordinal(places[0])}</b>
                    <i />
                    <b data-s="b">{ordinal(places[1])}</b>
                    <small aria-hidden>
                      {places[0] < places[1] ? A.side.label : B.side.label} ahead
                    </small>
                  </span>
                </Link>
              );
            })}
          </div>
        </>
      ) : null}
      <h2 className="bx-h2">Side by side</h2>
      <div className="bx-panel bx-cmp-pad">
        <Heads A={A} B={B} />
        <Duel
          label={rankingLabel(atlas, "trackmania")}
          a={rankOf(atlas, "trackmania", A.id)}
          b={rankOf(atlas, "trackmania", B.id)}
          lower
          bare
          show={(n) => `#${n}`}
        />
        <Duel label="Races on record" a={own[0]!.races} b={own[1]!.races} plain />
        <Duel
          label="Best place"
          a={own[0]!.best?.place}
          b={own[1]!.best?.place}
          lower
          bare
          show={(n) => ordinal(n)}
          sub={[own[0]!.best?.said, own[1]!.best?.said]}
        />
        <Duel
          label="In the front half of the field"
          a={own[0]!.front}
          b={own[1]!.front}
          show={(n) => `${Math.round(n * 100)}%`}
        />
        <Facing label="Country" a={own[0]!.country} b={own[1]!.country} />
      </div>
    </>
  );
}
