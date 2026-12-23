import { ArrowUpRight } from "lucide-react";
import type { PersonCard } from "@bearing/domain/chess-history";
import { Disc } from "~/parts/marks/disc";
import type { Fact } from "~/parts/people/facts";
import { light } from "~/ui/sky/sky";
import type { SideView } from "~/view/side";
import { DAY, noonOf } from "@bearing/domain/days";

/** The player's picture, large, lighting the card's sky in their colour. */
/**
 * The face on a player's top card. It lights the sky in its colour, and a second light a little
 * beyond it, in `second`, blends the card from one tone into the other.
 */
export function Face({ side, second }: { side: SideView; second?: string }) {
  return (
    <span className="bx-pp-mark" {...light(side.color, 620, 1)}>
      {second && second !== side.color ? (
        <span className="bx-pp-glow" {...light(second, 460, 0.8)} />
      ) : null}
      <Disc side={side} size={84} />
    </span>
  );
}

/**
 * Where a chess person is written about, and where their picture comes from: Wikipedia, Wikidata,
 * Commons with the picture's author and licence.
 */
export function PersonLinks({ card, credit }: { card: PersonCard; credit?: string }) {
  return (
    <div className="bx-panel bx-pp-links">
      {card.wiki ? (
        <a className="bx-pp-bm" href={card.wiki} target="_blank" rel="noreferrer">
          <b>Wikipedia</b>
          <span />
          <ArrowUpRight size={16} aria-hidden />
        </a>
      ) : null}
      <a
        className="bx-pp-bm"
        href={`https://www.wikidata.org/wiki/${card.q}`}
        target="_blank"
        rel="noreferrer"
      >
        <b>Wikidata</b>
        <span />
        <ArrowUpRight size={16} aria-hidden />
      </a>
      {credit ? (
        <p className="bx-pp-src bx-pp-credit">
          <span>Picture: {credit}</span>
        </p>
      ) : null}
    </div>
  );
}

/** A person's years: "1943–2008", or "Born 1987". */
export function lifeFacts(card: PersonCard | undefined, born?: number): Fact[] {
  const from = card?.born ?? born;
  if (card?.died)
    return [{ label: "Lived", value: from ? `${from}–${card.died}` : `Died ${card.died}` }];
  return from ? [{ label: "Born", value: String(from) }] : [];
}

const BORN = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

/** A player's age as a fact that turns to the day they were born. */
export function ageFact(born: string | undefined, now: number): Fact | undefined {
  if (!born) return undefined;
  const years = Math.floor((now - Date.parse(born)) / (365.25 * DAY));
  if (!Number.isFinite(years)) return undefined;
  return {
    label: "Age",
    value: String(years),
    alt: { label: "Born", value: BORN.format(noonOf(born)) },
  };
}
