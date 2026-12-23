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
import type { Performance } from "~/data/performance";

/**
 * "How they played" on a League or Dota 2 player's page (PLAYER-RATINGS.md §7.2): each measure as
 * the player's own figure, how much of the same role at the same level over the last 12 months it
 * is ahead of, and the band of percentiles around that. Never a rating, never one number for the
 * player, never a rank: the band is how far players move in a year, and a line under it says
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
  // Read as "ahead of 71% of them": for deaths, whoever dies less is ahead.
  const flip = m.key === "deaths10";
  const [pct, low, high] = flip ? [100 - m.pct, 100 - m.high, 100 - m.low] : [m.pct, m.low, m.high];
  return (
    <div className="bx-pf-row">
      <span className="bx-pf-name">
        <b>{label}</b>
        <span className="bx-pf-val">{formatMeasure(m.key, m.value)}</span>
      </span>
      <span
        className="bx-pf-track"
        role="img"
        aria-label={`Ahead of ${pct}%, give or take: ${low}% to ${high}%`}
        style={{ "--lo": `${low}%`, "--hi": `${high}%`, "--at": `${pct}%` } as CSSProperties}
      >
        <i />
        <b />
      </span>
      <span className="bx-pf-pct" aria-hidden>
        ahead of <b>{pct}%</b>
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
  // League counts games; Dota 2 calls them maps too, but its players say games as well.
  const unit = "game";
  if (perf.maps < MIN_MAPS || !perf.measures.length) {
    return (
      <>
        {heading}
        <div className="bx-panel bx-pf bx-pf-few">
          <p>
            <b>{plural(perf.maps, unit)}</b>
            {role ? ` as ${role.name}` : ""} at {level} in the last 12 months.{" "}
            {perf.maps < MIN_MAPS
              ? `The statistics appear from ${MIN_MAPS}.`
              : `Too few ${many} there have ${MIN_MAPS} games to compare with.`}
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
          {plural(perf.maps, unit)} over the last 12 months, against{" "}
          <b>
            {perf.pool - 1} other {many}
          </b>{" "}
          at {level}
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
          <span>
            <i data-k="band" aria-hidden />
            Usual range in a year
          </span>
          <span>
            <i data-k="mid" aria-hidden />
            Middle of the role
          </span>
          <span>Players on stronger teams get better figures here</span>
        </p>
      </section>
    </>
  );
}
