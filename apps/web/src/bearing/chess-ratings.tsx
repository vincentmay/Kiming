import "./pages-rank.css";
import { type Speed, SPEEDS, isActive, liveRating, overallRating } from "@bearing/domain/predict";
import { useChessLive } from "../lib/live-rating";
import { useFidePlayer } from "../lib/fide";

/**
 * A chess player's ratings side by side (RATINGS-V2.md §8.3, §8.6–8.7): FIDE's three lists as
 * FIDE's, and beside each Kiming's live rating, with Kiming's change since; then Kiming's
 * overall view. A control the player has not played in for a year says since when, its rating
 * kept, as FIDE keeps it.
 */

/**
 * Kiming's change to a live chess rating since FIDE's: up in the accent, down quietly, as
 * places moved are.
 */
export function LiveChange({ change }: { change: number }) {
  return (
    <small
      className="bx-rr-d"
      data-up={change > 0 ? "" : undefined}
      aria-label={`${change > 0 ? "up" : "down"} ${Math.abs(change)} since FIDE's rating`}
    >
      {change > 0 ? `+${change}` : `−${-change}`}
    </small>
  );
}

const LABEL: Record<Speed, string> = { standard: "Standard", rapid: "Rapid", blitz: "Blitz" };
const MONTH = new Intl.DateTimeFormat("en", { month: "short", year: "numeric", timeZone: "UTC" });

export function ChessRatings({ id, now }: { id: string; now: number }) {
  const { states, loading } = useChessLive([id]);
  // FIDE's own three, by way of Lichess, for a player with a FIDE number.
  const { player: fide } = useFidePlayer(id);
  if (loading) return null;
  const state = states.get(id) ?? {};
  const listed: Partial<Record<Speed, number>> = {};
  for (const r of fide?.ratings ?? []) {
    const speed = r.label === "Classical" ? "standard" : (r.label.toLowerCase() as Speed);
    listed[speed] = r.value;
  }
  const rows = SPEEDS.flatMap((speed) => {
    const list = state[speed];
    const fideValue = listed[speed] ?? list?.base;
    const live = list ? liveRating(state, speed) : undefined;
    if (fideValue === undefined && live === undefined) return [];
    const idle = list && !isActive(list, now);
    return [
      { speed, fideValue, live, change: list ? Math.round(list.delta) : 0, idle, last: list?.last },
    ];
  });
  // Nothing Kiming rates: FIDE's ratings stand in the card above already.
  if (!rows.some((r) => r.live !== undefined)) return null;
  const overall = overallRating(state, now);
  return (
    <>
      <h2 className="bx-h2">Ratings</h2>
      <div className="bx-panel bx-crt" role="table" aria-label="Ratings">
        <div className="bx-crt-row bx-crt-head" role="row">
          <span role="columnheader" />
          <span role="columnheader">FIDE</span>
          <span role="columnheader">Kiming live</span>
        </div>
        {rows.map((r) => (
          <div key={r.speed} className="bx-crt-row" role="row" data-idle={r.idle ? "" : undefined}>
            <span role="rowheader" className="bx-crt-k">
              <b>{LABEL[r.speed]}</b>
              {r.idle ? (
                <small>{r.last ? `Inactive since ${MONTH.format(r.last)}` : "Inactive"}</small>
              ) : null}
            </span>
            <span role="cell">{r.fideValue ?? "–"}</span>
            <span role="cell" className="bx-crt-live">
              <span>
                {r.live !== undefined ? Math.round(r.live) : "–"}
                {r.change && !r.idle ? <LiveChange change={r.change} /> : null}
              </span>
            </span>
          </div>
        ))}
        {overall !== undefined ? (
          <div className="bx-crt-row bx-crt-all" role="row">
            <b role="rowheader">Overall</b>
            <span role="cell" />
            <span role="cell" className="bx-crt-live">
              <span>{Math.round(overall)}</span>
            </span>
          </div>
        ) : null}
      </div>
    </>
  );
}
