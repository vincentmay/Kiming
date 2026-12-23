// What the picture and the preview of a shared page say: a match, a team, a player, an event, a
// club, two sides compared, a ranking or a season, read from the store into a few lines. Drawn
// by lib/share/draw.ts.
//
// Every fact here is one the store holds, read the way the app reads it; a fact the store does
// not have is left out, never guessed. The reads go by index and are bounded, and one `Reader`
// keeps what it has read, so that the cards drawn ahead together (`share.stale`) share them.
import { pictureUrl, type ShareKind, standingUrl } from "@bearing/domain/share";
import { compareCard } from "./duelCard";
import { tournamentCard } from "./eventCard";
import { matchCard } from "./matchCard";
import { orgCard } from "./orgCard";
import { rankingCard } from "./rankingCard";
import { Reader } from "./reader";
import { seasonCard } from "./seasonCard";
import { competitorCard } from "./sideCard";
import { LOOK, type ShareCard } from "./types";

export async function cardOf(r: Reader, kind: ShareKind, id: string): Promise<ShareCard | null> {
  switch (kind) {
    case "match":
      return matchCard(r, id);
    case "tournament":
      return tournamentCard(r, id);
    case "org":
      return orgCard(r, id);
    case "compare":
      return compareCard(r, id);
    case "ranking":
      return rankingCard(r, id);
    case "season":
      return seasonCard(r, id);
    default:
      return competitorCard(r, id);
  }
}

/** Every picture a card shows, by address: the faces, the marks beside facts, the podium. */
export function picturesOf(card: ShareCard): string[] {
  const all = [
    card.hero?.image,
    ...(card.sides ?? []).map((s) => s.image),
    ...(card.facts ?? []).map((f) => f.image),
    ...(card.podium ?? []).map((p) => p.face.image),
  ];
  return [...new Set(all.filter((x): x is string => !!x))];
}

/** A match as it is drawn before it begins: who plays and when, and nothing of how it went. */
export function waiting(card: ShareCard): ShareCard {
  return drawn({
    ...card,
    state: "upcoming",
    score: undefined,
    scoreLine: (card.bestOf ?? 1) > 1 ? `Best of ${card.bestOf}` : undefined,
    sides: card.sides?.map((s) => ({ ...s, lost: undefined, glow: [0.8, 0.5] })),
  });
}

/**
 * What a picture of a card shows. It is seen for days after it was drawn, so what holds for the
 * day only is left to the preview's words, which are read beside it: the score of what is being
 * played, a team's next match and its year so far.
 */
export function drawn(card: ShareCard): ShareCard {
  if (card.state === "live" && card.kind === "match") return waiting(card);
  const still = card.state === "live" ? { ...card, score: undefined, scoreLine: undefined } : card;
  return {
    ...still,
    facts: card.facts?.filter((f) => !f.today),
    title: "",
    description: "",
    alt: "",
  };
}

/** A short fingerprint of what a picture shows, so that it is drawn again only when that changes. */
export function fingerprint(picture: ShareCard): string {
  const text = LOOK + JSON.stringify(picture);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

/**
 * How long a preview may be kept, in seconds: briefly while something is on, a day once it is
 * over, and some hours for a page that is about nobody's match in particular.
 */
export function previewAge(card: ShareCard): number {
  if (card.state === "live") return card.kind === "match" ? 120 : 900;
  return card.state === "final" ? 86_400 : card.state === "upcoming" ? 1800 : 6 * 3600;
}

/**
 * What a preview of a page says, and its picture: the page's own (by the fingerprint it was
 * drawn under) where one has been drawn, else the standing one of its kind at `origin`.
 */
export function previewOf(card: ShareCard, origin: string, id: string, picture?: string) {
  // Typographic apostrophes in what previews read: some readers of these tags take a plain
  // one for the end of the attribute and cut "Kiming's rating" short.
  const curly = (text: string | undefined) => text?.replaceAll("'", "’");
  return {
    title: curly(card.title),
    description: curly(card.description),
    alt: curly(card.alt),
    type: card.type ?? "website",
    image: picture ? pictureUrl(card.kind, id, picture) : standingUrl(origin, card.kind),
    keep: previewAge(card),
  };
}
