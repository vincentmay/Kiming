import { CalendarDays, Milestone, Trophy } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { type Atlas, dateRange } from "@bearing/domain";
import type { SeasonRead } from "@bearing/domain/seasons";
import { whenOf } from "~/parts/seasons/words";
import { fact, Meta } from "~/ui/facts";
import { Ping } from "~/ui/ping";
import { CardSky, light } from "~/ui/sky/sky";
import { TopCard } from "~/ui/sky/top-card";
import { plainName } from "~/view/side";

const TINT = { "--event": "var(--accent)" } as CSSProperties;

/** The season on its card: where it stands, its games, its days, and who won it. */
export function SeasonCard({
  read,
  kept,
  atlas,
  children,
}: {
  read: SeasonRead;
  /** Results of it are hidden: who won is not said. */
  kept: boolean;
  atlas: Atlas;
  /** The way through its steps. */
  children: ReactNode;
}) {
  const { season } = read;
  const shown = read.steps.filter((s) => !s.rule.hidden);
  // The World Cup begins with its first game's event, not with the qualifiers of the spring.
  const first =
    (season.game === "multi" && shown.find((s) => !s.rule.key.endsWith("qualifiers"))) || shown[0];
  const last = shown.at(-1);
  const state = shown.every((s) => s.state === "done")
    ? "done"
    : shown.every((s) => s.state === "later")
      ? "later"
      : "now";
  const games =
    season.game === "multi"
      ? [...new Set(season.steps.flatMap((s) => (s.game ? [s.game] : [])))]
      : [season.game];
  // Of a festival of games the club that won it all, else whoever won the last step of its own:
  // Worlds ends the LCK's year, but does not make a Chinese team the LCK's champion.
  const crown = shown.findLast((s) => !s.rule.international) ?? last;
  const winner = kept
    ? undefined
    : season.clubs
      ? season.clubs.final?.[0]?.club
      : crown?.state === "done"
        ? crown.winner
        : undefined;
  const ends = shown.map((s) => s.end).sort();
  return (
    <TopCard className="bx-stage bx-e-card bx-se-card" style={TINT}>
      <CardSky />
      <div className="bx-ent-in">
        <div className="bx-eh">
          <div>
            <div className="bx-hrow">
              {state === "now" ? (
                <span className="bx-tag" data-k="later">
                  <Ping />
                  Under way
                </span>
              ) : (
                <span className="bx-tag" data-k={state === "done" ? "done" : "later"}>
                  {state === "done" ? "Finished" : `From ${first ? whenOf(first) : ""}`}
                </span>
              )}
              {/* Two games are named; more would run off the line, and the steps below name them. */}
              <span>
                {games.length > 2
                  ? `${games.length} of its games on Kiming`
                  : games.map((g) => atlas.discipline(g).name).join(", ")}
              </span>
            </div>
            <h1 className="bx-e-name" {...light("var(--accent)", 560, 0.9)}>
              {season.name}
            </h1>
            <p className="bx-e-facts">
              <Meta
                wrap
                facts={[
                  first && last
                    ? fact.lead(
                        <>
                          <CalendarDays size={14} aria-hidden />
                          {dateRange(first.start, ends.at(-1)!)}
                        </>,
                      )
                    : null,
                  <>
                    <Milestone size={14} aria-hidden />
                    {season.game === "multi" ? `${shown.length} parts` : `${shown.length} steps`}
                  </>,
                  winner ? (
                    <span className="bx-se-crown">
                      <Trophy size={14} aria-hidden />
                      Won by {atlas.competitor(winner) ? plainName(atlas, winner) : winner}
                    </span>
                  ) : null,
                ]}
              />
            </p>
          </div>
        </div>
        {children}
      </div>
    </TopCard>
  );
}
