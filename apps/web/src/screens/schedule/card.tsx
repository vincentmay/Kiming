import { CalendarDays } from "lucide-react";
import type { ReactNode } from "react";
import { Subscribe } from "~/parts/alerts/subscribe";
import { Meta } from "~/ui/facts";
import { CardSky } from "~/ui/sky/sky";
import { TopCard } from "~/ui/sky/top-card";
import type { Heading } from "./heading";
import type { useSwipe } from "./strip";

const SCOPES = [
  { value: "all", label: "All" },
  { value: "mine", label: "Following" },
] as const;

/** The day on the sky, large, with what to show of it, and its week or its month under it. */
export function DayCard({
  heading,
  isToday,
  onToday,
  mineOnly,
  onMine,
  monthly,
  turning,
  onTurn,
  week,
  month,
  swipes,
}: {
  heading: Heading;
  isToday: boolean;
  onToday: () => void;
  mineOnly: boolean;
  onMine: (only: boolean) => void;
  /** The month is in sight, not the week. */
  monthly: boolean;
  /** The one folds away and the other opens. */
  turning: boolean;
  onTurn: () => void;
  week: ReactNode;
  month: ReactNode;
  /** A swipe across the month leafs it. */
  swipes: ReturnType<typeof useSwipe>;
}) {
  return (
    <TopCard className="bx-stage bx-dayc">
      <CardSky />
      <div className="bx-ent-in">
        <div className="bx-eh">
          <div>
            <h1>{heading.name}</h1>
            <p>
              <Meta facts={heading.line} />
            </p>
          </div>
          <div className="bx-eh-acts">
            {/* Its place is kept while today is shown, so that nothing beside it jumps. */}
            <button
              type="button"
              className="bx-btn bx-today"
              data-k="quiet"
              disabled={isToday}
              aria-hidden={isToday}
              onClick={onToday}
            >
              Today
            </button>
            <button type="button" className="bx-jump" aria-pressed={monthly} onClick={onTurn}>
              <CalendarDays size={17} strokeWidth={2.2} aria-hidden />
              Month
            </button>
            <div className="bx-scope" role="group" aria-label="Which matches">
              {SCOPES.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  aria-pressed={(o.value === "mine") === mineOnly}
                  onClick={() => onMine(o.value === "mine")}
                >
                  {o.label}
                </button>
              ))}
            </div>
            <Subscribe />
          </div>
        </div>
        {/* The week of days and the month fold into one another: the one closes as the
            other opens, and only the one in sight can be reached. */}
        <div className="bx-cal" data-moving={turning ? "" : undefined}>
          <div className="bx-fold" data-open={monthly ? undefined : ""} inert={monthly}>
            <div>{week}</div>
          </div>
          <div className="bx-fold" data-open={monthly ? "" : undefined} inert={!monthly}>
            <div {...swipes}>{month}</div>
          </div>
        </div>
      </div>
    </TopCard>
  );
}
