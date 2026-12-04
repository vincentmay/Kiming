import { ordinal } from "@bearing/domain";
import {
  LEVELS,
  MEASURES,
  MIN_MAPS,
  type MeasureResult,
  ROLES,
  formatMeasure,
  isDifference,
} from "@bearing/domain/performance";
import { ArrowUpRight } from "lucide-react";
import type { CSSProperties } from "react";
import type { Performance } from "../lib/performance";

/**
 * "How they played" on a League or Dota 2 player's page (PLAYER-RATINGS.md §7.2): each measure as
 * the player's own figure and a band of percentiles among the players of the same role at the same
 * level over the last 12 months. Never a rating, never one number, never a rank: the band says
 * where the player stands give or take how far players move in a year, and a line under it says
 * that the statistics carry their team. Under 30 maps it says how many there are, and nothing
 * else.
 */

const SOURCE = {
  lol: { name: "Leaguepedia", url: "https://lol.fandom.com/" },
  dota2: { name: "OpenDota", url: "https://www.opendota.com/" },
} as const;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function Row({ m, game }: { m: MeasureResult; game: Performance["game"] }) {
  const label = MEASURES.find((x) => x.key === m.key)!.label[game];
  const range = `${ordinal(m.low)}–${ordinal(m.high)}`;
  return (
    <div className="bx-pf-row">
      <span className="bx-pf-name">
        <b>{label}</b>
        <span className="bx-pf-val">{formatMeasure(m.key, m.value)}</span>
      </span>
      <span
        className="bx-pf-track"
        role="img"
        aria-label={`Between the ${ordinal(m.low)} and the ${ordinal(m.high)} percentile`}
        style={{ "--lo": `${m.low}%`, "--hi": `${m.high}%` } as CSSProperties}
      >
        <i />
      </span>
      <span className="bx-pf-pct" aria-hidden>
        {range}
      </span>
    </div>
  );
}

export function PerformanceBlock({ perf }: { perf: Performance }) {
  const role = ROLES[perf.game][perf.role];
  const level = LEVELS[perf.game][perf.level] ?? "";
  const source = SOURCE[perf.game];
  const heading = (
    <h2 className="bx-h2">
      How they played
      <a href={source.url} target="_blank" rel="noreferrer" className="bx-sq-src">
        {source.name}
        <ArrowUpRight size={14} aria-hidden />
      </a>
    </h2>
  );
  const many = role?.many ?? "players in the role";
  if (perf.maps < MIN_MAPS || !perf.measures.length) {
    return (
      <>
        {heading}
        <div className="bx-panel bx-pf bx-pf-few">
          <p>
            <b>{plural(perf.maps, "map")}</b>
            {role ? ` as ${role.name}` : ""} at {level} in the last 12 months.{" "}
            {perf.maps < MIN_MAPS
              ? `The statistics appear from ${MIN_MAPS}.`
              : `Too few ${many} there have ${MIN_MAPS} maps to compare with.`}
          </p>
        </div>
      </>
    );
  }
  const own = perf.measures.filter((m) => !isDifference(m.key));
  const against = perf.measures.filter((m) => isDifference(m.key));
  return (
    <>
      {heading}
      <section className="bx-panel bx-pf" aria-label="How they played">
        <p className="bx-pf-lede">
          <span>
            Compared with{" "}
            <b>
              {perf.pool - 1} other {many}
            </b>{" "}
            at {level} with {MIN_MAPS} maps or more, over the last 12 months
          </span>
          <span>{plural(perf.maps, "map")}</span>
        </p>
        {own.map((m) => (
          <Row key={m.key} m={m} game={perf.game} />
        ))}
        {against.length ? (
          <>
            <p className="bx-pf-sub">Against the opponent in the same role</p>
            {against.map((m) => (
              <Row key={m.key} m={m} game={perf.game} />
            ))}
          </>
        ) : null}
        <p className="bx-pf-note">
          Statistics carry their team: a player's numbers rise and fall with how the team plays.
          Each band is the percentile give or take how far players typically move from one year to
          the next.
        </p>
      </section>
    </>
  );
}
