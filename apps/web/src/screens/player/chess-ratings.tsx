import type { Player } from "@bearing/domain";
import { type Speed, SPEEDS, isActive, overallRating, ownLive } from "@bearing/domain/predict";
import { useChessLive, useChessLiveTop } from "~/data/live-rating";
import { useFidePlayer, useFideTop } from "~/data/fide";
import { withheldOf } from "~/viewer/hidden-scores";
import { useAtlas } from "~/data/world/atlas";
import { AboutRatings } from "~/parts/ratings/about";

/**
 * A chess player's ratings side by side (RATINGS-V2.md §8.3, §8.6–8.7): FIDE's three lists, and
 * where games since have moved one, Kiming's live rating with FIDE's under it; then Kiming's
 * overall view. A control the player has not played in for a year says since when, its rating
 * kept, as FIDE keeps it.
 */

/**
 * Kiming's change to a live chess rating since FIDE's: up in the accent, down quietly, as
 * places moved are.
 */
function LiveChange({ change }: { change: number }) {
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

const LABEL: Record<Speed, string> = { standard: "Classical", rapid: "Rapid", blitz: "Blitz" };
const MONTH = new Intl.DateTimeFormat("en", { month: "short", year: "numeric", timeZone: "UTC" });

function useSpeeds(id: string, now: number) {
  const { states, loading } = useChessLive([id]);
  // FIDE's own three, by way of Lichess, for a player with a FIDE number.
  const { player: fide } = useFidePlayer(id);
  // A live rating moves with every round: not shown while a result of theirs is kept back.
  const kept = withheldOf(useAtlas()).has(id);
  const state = states.get(id) ?? {};
  const listed: Partial<Record<Speed, number>> = {};
  for (const r of fide?.ratings ?? []) {
    const speed = r.label === "Classical" ? "standard" : (r.label.toLowerCase() as Speed);
    listed[speed] = r.value;
  }
  const rows = SPEEDS.flatMap((speed) => {
    const list = state[speed];
    const fideValue = listed[speed] ?? list?.base;
    const live = kept ? undefined : ownLive(state, speed);
    if (fideValue === undefined && live === undefined) return [];
    const idle = list && !isActive(list, now);
    return [
      {
        speed,
        fideValue,
        live,
        change: live !== undefined && fideValue !== undefined ? Math.round(live - fideValue) : 0,
        idle,
        last: list?.last,
      },
    ];
  });
  // The top card says the first of FIDE's; with no more than that there is nothing to add.
  const lives = rows.some((r) => r.live !== undefined);
  return { rows, lives, state, kept, loading, shown: loading || lives || rows.length > 1 };
}

/**
 * What the top card says of a rating, and the place in FIDE's classical list: an event says only
 * the rating it is played on.
 */
export function useChessFigures(player: Player, now: number) {
  const chess = player.discipline === "chess";
  const id = chess ? player.id : "";
  const strip = useSpeeds(id, now).shown;
  const fide = useFidePlayer(id);
  const top = useFideTop(chess);
  const classical = fide.player?.ratings.find((r) => r.label === "Classical")?.value;
  const figs =
    // Where there is more than one, they have their own strip right under the card.
    strip
      ? []
      : classical !== undefined
        ? [{ value: classical, label: "FIDE classical rating" }]
        : player.rating && !fide.waiting
          ? [{ value: player.rating.value, label: `${player.rating.system} rating` }]
          : [];
  return { figs, rank: top?.standard.find((p) => p.id === player.id)?.rank };
}

export function ChessRatings({ id, now }: { id: string; now: number }) {
  const { rows, state, kept, loading, shown } = useSpeeds(id, now);
  // The place in Kiming's live tables, which the Rankings tab opens on: not FIDE's place.
  const top = useChessLiveTop(true);
  const placeIn = (table: Speed | "overall") => {
    const rank = kept ? undefined : top?.[table].find((p) => p.id === id)?.rank;
    return rank ? `#${rank}` : "";
  };
  if (!shown) return null;
  // The place it will take, so that what stands under it does not move when it comes.
  if (loading)
    return (
      <>
        <h2 className="bx-h2">Ratings</h2>
        <div className="bx-panel bx-crt-wait" aria-busy />
      </>
    );
  // Over the controls they are active in: with one there is nothing to put together.
  const active = SPEEDS.filter((speed) => isActive(state[speed], now)).length;
  const overall = kept || active < 2 ? undefined : overallRating(state, now);
  return (
    <>
      <h2 className="bx-h2">
        <span className="bx-rr-h">
          Ratings
          <AboutRatings topic="chess" />
        </span>
      </h2>
      <dl className="bx-panel bx-crt">
        {rows.map((r) => {
          const since = r.idle ? 0 : r.change;
          return (
            <div key={r.speed} data-idle={r.idle ? "" : undefined}>
              <dt>{LABEL[r.speed]}</dt>
              <dd>
                <b>{since ? Math.round(r.live!) : (r.fideValue ?? Math.round(r.live!))}</b>
                {since ? <LiveChange change={since} /> : null}
              </dd>
              <dd>
                {r.idle
                  ? r.last
                    ? `Inactive since ${MONTH.format(r.last)}`
                    : "Inactive"
                  : since
                    ? `${["Live", placeIn(r.speed)].filter(Boolean).join(" ")}, FIDE's list ${r.fideValue}`
                    : r.fideValue !== undefined
                      ? placeIn(r.speed)
                        ? `FIDE rating, live ${placeIn(r.speed)}`
                        : "FIDE rating"
                      : ["Live", placeIn(r.speed)].filter(Boolean).join(" ")}
              </dd>
            </div>
          );
        })}
        {overall !== undefined ? (
          <div>
            <dt>Overall</dt>
            <dd>
              <b>{Math.round(overall)}</b>
            </dd>
            <dd>
              {["Kiming", placeIn("overall")].filter(Boolean).join(" ")},{" "}
              {active === 3 ? "all three" : "both active"} together
            </dd>
          </div>
        ) : null}
      </dl>
    </>
  );
}
