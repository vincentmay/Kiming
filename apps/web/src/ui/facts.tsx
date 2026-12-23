import { isValidElement, type ReactNode } from "react";

/**
 * One fact in a `Meta` line, and how it stands: `tag` is a short mark in a small chip (a
 * game's "LoL", "Bo3"), `lead` the fact that names the thing (an event), `live` what is
 * happening now, `num` a figure that lines up with the ones above and below it.
 */
export type Fact = { k?: "tag" | "lead" | "live" | "num"; v: ReactNode; title?: string };

export type FactIn = Fact | ReactNode;

/** Builders for the facts that stand out: `fact.tag("LoL")`, `fact.lead(event)`, `fact.bo(3)`. */
export const fact = {
  tag: (v: ReactNode): Fact | undefined => (v ? { k: "tag", v } : undefined),
  lead: (v: ReactNode): Fact | undefined => (v ? { k: "lead", v } : undefined),
  live: (v: ReactNode): Fact | undefined => (v ? { k: "live", v } : undefined),
  num: (v: ReactNode): Fact | undefined => (v || v === 0 ? { k: "num", v } : undefined),
  /**
   * A series' length as a small chip: "Bo3", with the words for it on hover. A chess match is
   * not won by a majority of games but by points over all of them: "14 games".
   */
  bo: (n: number, game?: string): Fact | undefined =>
    n < 2
      ? undefined
      : game === "chess"
        ? { v: `${n} games` }
        : { k: "tag", v: `Bo${n}`, title: `Best of ${WORD[n] ?? n}` },
};

const WORD: Record<number, string> = { 3: "three", 5: "five", 7: "seven" };

const isFact = (x: FactIn): x is Fact =>
  typeof x === "object" && x !== null && !isValidElement(x) && "v" in x;

/**
 * Words that arrive already joined ("Live · game 2 · 12:34", "Round 5 | Board 3", made by the
 * model or written so by a source) come apart into their facts, so that no line is ever a row
 * of words with dots between them.
 */
export function factsOf(said: string | undefined): string[] {
  return (said ?? "")
    .split(/\s+[·|]\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * A line of facts about one thing: each its own word group, set apart by space and weight, the
 * game as a small chip, the name a step brighter than what follows. It is the one way the app
 * says several small things side by side. On one line (the default) the longest facts give way
 * first; `wrap` lets it break between facts, never inside one, for a hero or a card.
 */
export function Meta({
  facts,
  wrap,
  className,
}: {
  facts: FactIn[];
  wrap?: boolean;
  className?: string;
}) {
  const shown: Fact[] = [];
  for (const f of facts) {
    if (f === undefined || f === null || f === false || f === "") continue;
    if (isFact(f)) {
      if (f.v === undefined || f.v === null || f.v === false || f.v === "") continue;
      // Joined words come apart; the first part keeps the standing ("Round 5" leads,
      // "Board 3" follows). A tag stays whole.
      if (typeof f.v === "string" && f.k !== "tag")
        factsOf(f.v).forEach((v, i) => shown.push(i ? { v } : { ...f, v }));
      else shown.push(f);
    } else if (typeof f === "string") for (const v of factsOf(f)) shown.push({ v });
    else shown.push({ v: f });
  }
  if (!shown.length) return null;
  return (
    <span
      className={className ? `bx-meta ${className}` : "bx-meta"}
      data-wrap={wrap ? "" : undefined}
    >
      {shown.map((f, i) => (
        <span
          key={i}
          data-k={f.k}
          // A few words ("Tue 24 Nov", "Stage 2") stay whole; a long name beside them gives way.
          data-short={typeof f.v === "string" && f.v.length <= 18 ? "" : undefined}
          title={f.title}
        >
          {f.v}
        </span>
      ))}
    </span>
  );
}
