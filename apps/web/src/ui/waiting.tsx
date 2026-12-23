import type { CSSProperties } from "react";
import { CardSky } from "~/ui/sky/sky";
import { TopCard } from "~/ui/sky/top-card";
import { usePrevious } from "~/view/trail";

/** A few rows of a list that is on its way. */
function WaitingRows({ count }: { count: number }) {
  return Array.from({ length: count }, (_, i) => [58, 44, 66, 50][i % 4]!).map((w, i) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: placeholders have nothing else to go by
    <div key={i} className="bx-wt-row">
      <i />
      <span>
        <i style={{ width: `${w}%` }} />
        <i style={{ width: `${w - 22}%` }} />
      </span>
    </div>
  ));
}

/**
 * While a page loads: its own shape, so that nothing jumps when it arrives. The top card
 * already holds the sky; the rest breathes slowly. `live` is the Live page (a card, the other
 * matches, two lists); every other page is a card over a wide and a narrow column. `inner` is a
 * page further in, which has a way back above its card.
 */
/** How high each page's top card is, with room and on a phone, so that nothing under it moves. */
const CARD: Record<string, [wide: number, phone: number]> = {
  live: [232, 221],
  schedule: [204, 245],
  rankings: [146, 194],
  ranking: [146, 194],
  following: [126, 122],
  match: [232, 218],
  team: [274, 558],
  player: [315, 517],
  tournament: [338, 500],
  org: [210, 334],
  season: [258, 221],
  organizer: [156, 238],
  compare: [185, 160],
  settings: [169, 228],
  privacy: [187, 215],
  imprint: [165, 170],
  eras: [126, 154],
};

export function Waiting({
  title,
  shape = "page",
  inner = false,
  greets = false,
  at,
}: {
  /** The first visit's welcome stands over the card, in place of the row of games. */
  greets?: boolean;
  title?: string;
  shape?: "live" | "page";
  inner?: boolean;
  /** Which page it is ("schedule", "team"…): its top card has that page's height. */
  at?: string;
}) {
  // The way back stands over a page come to from another one; opened first, only the eras of a
  // game have one, to its ranking.
  const back = usePrevious();
  const [wide, phone] = CARD[at ?? ""] ?? [190, 232];
  if (at === "watch")
    return (
      <div className="bx-wt" role="status" data-at={at}>
        <span className="bx-only">Loading Multi-view</span>
        <div className="bx-wt-rest" aria-hidden>
          <i className="bx-wt-h" />
          <div className="bx-wt-cards">
            {Array.from({ length: 8 }, (_, i) => (
              <i key={i} />
            ))}
          </div>
        </div>
      </div>
    );
  return (
    <div
      className="bx-wt"
      role="status"
      data-shape={shape}
      data-at={at}
      style={{ "--card": `${wide}px`, "--card-phone": `${phone}px` } as CSSProperties}
    >
      <span className="bx-only">{title ? `Loading ${title}` : "Loading"}</span>
      {(inner && back) || at === "eras" ? <i className="bx-wt-back" aria-hidden /> : null}
      {greets ? <i className="bx-wt-greets" aria-hidden /> : null}
      {/* The row of games stands over the card on these. */}
      {greets ? null : shape === "live" ||
        at === "schedule" ||
        at === "rankings" ||
        at === "ranking" ? (
        <div className="bx-wt-chips" aria-hidden>
          {[96, 70, 70, 70, 84, 66].map((w, i) => (
            <i key={i} style={{ width: w }} />
          ))}
        </div>
      ) : null}
      <TopCard className="bx-stage bx-wt-card" aria-hidden>
        <CardSky />
        <i style={{ width: "34%", height: 38 }} />
        <i style={{ width: "52%" }} />
      </TopCard>
      {shape === "live" ? (
        <div className="bx-wt-rest" aria-hidden>
          <i className="bx-wt-h" />
          <div className="bx-wt-cards">
            <i />
            <i />
            <i />
            <i />
          </div>
          <div className="bx-wt-two">
            <div>
              <i className="bx-wt-h" />
              <WaitingRows count={3} />
            </div>
            <div>
              <i className="bx-wt-h" />
              <WaitingRows count={3} />
            </div>
          </div>
        </div>
      ) : (
        <div className="bx-wt-rest" aria-hidden>
          <div className="bx-wt-two" data-k="side">
            <div>
              <i className="bx-wt-h" />
              <WaitingRows count={4} />
            </div>
            <div>
              <i className="bx-wt-h" />
              <i className="bx-wt-panel" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** A list on its way, in a page that already stands. */
export function WaitingList({ count = 4 }: { count?: number }) {
  return (
    <div className="bx-wt" role="status">
      <span className="bx-only">Loading</span>
      <div className="bx-wt-rest" aria-hidden>
        <WaitingRows count={count} />
      </div>
    </div>
  );
}
