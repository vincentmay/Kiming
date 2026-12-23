import { type Competitor, signatureOf } from "@bearing/domain";
import type { ShareFace } from "./types";
import { hex, initials, plain } from "./words";

export function faceOf(c: Competitor): ShareFace {
  return {
    name: plain(c),
    short: c.kind === "team" ? c.short : initials(c),
    // A player's colour is their own, as the app draws them: the one a source gives, else their
    // signature (`signature.ts` in the domain).
    color: hex(c.kind === "player" ? (c.colors ?? signatureOf(c)).primary : c.colors?.primary),
    person: c.kind === "player",
    image: c.kind === "team" ? (c.imageDark ?? c.image) : c.image,
    line:
      c.kind === "player" && (c.title || c.rating)
        ? [c.title, c.rating?.value].filter(Boolean).join(" · ")
        : undefined,
  };
}

/** A team's mark, for a small one beside a fact. */
export function markOf(c: Competitor | undefined): string | undefined {
  return c?.kind === "team" ? (c.imageDark ?? c.image) : undefined;
}
