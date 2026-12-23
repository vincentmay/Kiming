import { ChevronRight } from "lucide-react";
import { type CSSProperties, useMemo, useState } from "react";
import { type Atlas, positionIndex, type Tenure } from "@bearing/domain";
import { Go } from "~/parts/go";
import { Role } from "~/parts/marks/champion";
import { Disc } from "~/parts/marks/disc";
import { useFold } from "~/ui/kept";
import { DAY } from "~/view/dates";
import { memberOf, plainName } from "~/view/side";
import { once, spanWords, spells, startDay } from "~/view/tenure";

const MON = new Intl.DateTimeFormat("en-GB", { month: "short", timeZone: "UTC" });

/** The marks along the top of the chart: years over a long stretch, months over a short one. */
function ticksOf(start: number, now: number, at: (day: string) => number) {
  const first = new Date(start);
  const last = new Date(now);
  const months =
    (last.getUTCFullYear() - first.getUTCFullYear()) * 12 +
    last.getUTCMonth() -
    first.getUTCMonth();
  if (months >= 20) {
    const step = Math.ceil((last.getUTCFullYear() - first.getUTCFullYear() + 1) / 7);
    const out: { key: string; label: string; left: number }[] = [];
    for (let y = first.getUTCFullYear() + 1; y <= last.getUTCFullYear(); y += step)
      out.push({ key: String(y), label: String(y), left: at(`${y}-01-01`) });
    return out.filter((t) => t.left > 3 && t.left < 97);
  }
  const step = months > 8 ? 3 : months > 3 ? 2 : 1;
  const out: { key: string; label: string; left: number }[] = [];
  const d = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 1));
  for (; d.getTime() <= now; d.setUTCMonth(d.getUTCMonth() + step)) {
    const day = d.toISOString().slice(0, 10);
    // January says its year; the other months go without.
    out.push({
      key: day,
      label: d.getUTCMonth() === 0 ? String(d.getUTCFullYear()) : MON.format(d),
      left: at(day),
    });
  }
  return out.filter((t) => t.left > 3 && t.left < 97);
}

/** The span a chart shows unless all years are asked for. */
const YEARS_SHOWN = 6;

const YEAR = 365.25 * DAY;

const handleOf = (atlas: Atlas, id: string) =>
  (atlas.player(id)?.handle ?? plainName(atlas, id)).trim();

interface Bar {
  t: Tenure;
  from: number;
  to: number;
  /** It began before the chart's left edge, or before the team's records: it fades in. */
  cut: boolean;
}

/**
 * Who was in the team and when: a line for each player, named at its start, in League by position
 * from top to support with the player's sign before the name. A stretch going on is drawn in the
 * team's colour; one that began before the team's records, or before the chart's edge, fades in.
 * Hovering or pressing a stretch tells it in the line above, with the way to the player.
 */
export function WhoPlayedWhen({
  tenures,
  atlas,
  color,
  ink,
  now,
  unknown,
}: {
  tenures: Tenure[];
  atlas: Atlas;
  color: string;
  ink?: string;
  now: number;
  /** The stretches whose start is not known, by id. */
  unknown: Set<string>;
}) {
  const [all, setAll] = useFold("whoPlayedWhen");
  const [picked, setPicked] = useState<string | undefined>();
  // A press holds the choice, so that the way up to the card does not change whom it names.
  const [held, setHeld] = useState(false);
  const players = useMemo(
    () =>
      spells(
        once(
          tenures.filter((t) => startDay(t) && !/coach|manager|analyst/i.test(t.role ?? "")),
          (id) => handleOf(atlas, id),
        ),
      ),
    [tenures, atlas],
  );
  const byPosition =
    new Set(players.filter((t) => positionIndex(t.role) >= 0).map((t) => t.player)).size >= 3;
  const earliest = Math.min(...players.map((t) => Date.parse(`${startDay(t)}T00:00:00Z`)));
  const long = now - earliest > YEARS_SHOWN * YEAR;
  const start = all || !long ? earliest - (now - earliest) * 0.04 : now - YEARS_SHOWN * YEAR;
  const span = Math.max(1, now - start);
  const at = (ms: number) => Math.min(100, Math.max(0, ((ms - start) / span) * 100));
  const ms = (day: string) => Date.parse(`${day}T00:00:00Z`);
  const bars: Bar[] = players
    .map((t) => {
      const from = ms(startDay(t)!);
      const to = t.to ? ms(t.to) : now;
      return { t, from: Math.max(from, start), to, cut: from < start || unknown.has(t.id) };
    })
    .filter((b) => b.to > start);
  const lanes = [...new Set(bars.map((b) => b.t.player))]
    .map((player) => {
      const mine = bars.filter((b) => b.t.player === player);
      const latest = mine.reduce((x, b) => (b.to > x.to ? b : x));
      const place = positionIndex(latest.t.role);
      return {
        player,
        name: handleOf(atlas, player),
        role: byPosition && place >= 0 ? latest.t.role : undefined,
        order: byPosition ? (place < 0 ? 9 : place) : 0,
        bars: mine,
        end: latest.to,
      };
    })
    .sort((a, b) => b.end - a.end || a.name.localeCompare(b.name))
    .slice(0, all ? 40 : 10)
    // The latest ten, then by position: each position's own players stand together.
    .sort((a, b) => a.order - b.order);
  if (!bars.length) return null;
  // Unless one is picked, the latest to arrive of those still in the team is told.
  const shown =
    bars.find((b) => b.t.id === picked) ??
    [...bars].sort((a, b) => Number(!!a.t.to) - Number(!!b.t.to) || b.from - a.from)[0]!;
  const who = atlas.player(shown.t.player);
  const name = handleOf(atlas, shown.t.player);
  const ticks = ticksOf(start, now, (day) => at(ms(day)));
  // More to see: someone who had left before the years shown, or more names than the lanes hold.
  const gone = players.some((t) => t.to && ms(t.to) <= now - YEARS_SHOWN * YEAR);
  const many = all || gone || new Set(bars.map((b) => b.t.player)).size > 10;
  const readout = (
    <>
      <Disc side={memberOf(atlas, shown.t.player, shown.t.team)} size={32} />
      <span>
        <b>{name}</b>
        <small>{spanWords(shown.t, unknown.has(shown.t.id))}</small>
      </span>
      {who ? <ChevronRight size={17} aria-hidden /> : <span />}
    </>
  );
  return (
    <>
      <h2 className="bx-h2">
        Who played when
        {many ? (
          <button type="button" onClick={() => setAll(!all)} aria-expanded={all}>
            {all ? `Last ${YEARS_SHOWN} years` : "All years"}
          </button>
        ) : null}
      </h2>
      <div
        className="bx-panel bx-wp"
        style={{ "--tl-c": color, "--tl-ink": ink ?? "#fff" } as CSSProperties}
      >
        {who ? (
          <Go to={{ kind: "player", id: who.id }} className="bx-wp-read" aria-live="polite">
            {readout}
          </Go>
        ) : (
          <div className="bx-wp-read" aria-live="polite">
            {readout}
          </div>
        )}
        <div className="bx-wp-axis" aria-hidden>
          <span />
          <span className="bx-wp-tr">
            {ticks.map((y) => (
              <i key={y.key} style={{ left: `${y.left}%` }}>
                {y.label}
              </i>
            ))}
          </span>
        </div>
        {lanes.map((lane) => (
          // The whole line can be pressed: the name for the latest stretch, beside a bar the nearest.
          <div
            key={lane.player}
            className="bx-wp-lane"
            onClick={(event) => {
              if ((event.target as Element).closest(".bx-wp-bar")) return;
              setHeld(true);
              const track = event.currentTarget.lastElementChild!.getBoundingClientRect();
              const x = ((event.clientX - track.left) / Math.max(1, track.width)) * 100;
              const off = (b: Bar) => Math.max(0, at(b.from) - x, x - at(b.to));
              setPicked(
                lane.bars.reduce((a, b) =>
                  x < 0 ? (b.to > a.to ? b : a) : off(b) < off(a) ? b : a,
                ).t.id,
              );
            }}
          >
            <span className="bx-wp-lab" title={lane.name}>
              {lane.role ? <Role role={lane.role} bare /> : null}
              <b>{lane.name}</b>
            </span>
            <span className="bx-wp-tr">
              {lane.bars.map((bar) => {
                const left = at(bar.from);
                const words = `${lane.name}: ${spanWords(bar.t, unknown.has(bar.t.id))}`;
                return (
                  <button
                    key={bar.t.id}
                    type="button"
                    className="bx-wp-bar"
                    style={{ left: `${left}%`, width: `${Math.max(0.8, at(bar.to) - left)}%` }}
                    data-on={bar.t.to ? undefined : ""}
                    data-cut={bar.cut ? "" : undefined}
                    aria-pressed={shown.t.id === bar.t.id}
                    aria-label={words}
                    title={words}
                    onClick={() => {
                      setHeld(true);
                      setPicked(bar.t.id);
                    }}
                    onFocus={() => setPicked(bar.t.id)}
                    onPointerEnter={(e) => {
                      if (e.pointerType === "mouse" && !held) setPicked(bar.t.id);
                    }}
                  />
                );
              })}
            </span>
          </div>
        ))}
      </div>
    </>
  );
}
