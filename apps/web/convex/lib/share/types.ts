import type { ShareKind } from "@bearing/domain/share";

/** One side of a match, or the one a page is about. */
export interface ShareFace {
  name: string;
  /** Letters for a disc, where there is no picture. */
  short: string;
  /** #rrggbb: the glow in the sky, and the disc without a picture. */
  color?: string;
  /** The letters' colour on that disc. */
  ink?: string;
  person?: boolean;
  /** Where the picture is; the renderer fetches it. */
  image?: string;
  /** Lost the match: drawn a little faded. */
  lost?: boolean;
  /** A line under the name: a chess player's title and rating. */
  line?: string;
  /** How far their colour reaches into the sky and how strong it is, as on the page's top card. */
  glow?: [number, number];
}

/** One fact in the row under a name: a figure or a word, and what it is. */
export interface ShareFact {
  value: string;
  label: string;
  /** A small mark beside the value: a player's team, a club's team in a game. */
  image?: string;
  /** True for the day only: said in the preview's words, left out of the picture. */
  today?: boolean;
}

/** One place of a ranking's first three. */
export interface SharePlace {
  rank: number;
  face: ShareFace;
  /** The rating or the points. */
  value: string;
}

export interface ShareCard {
  kind: ShareKind;
  /** For the page's title and description in a preview. */
  title: string;
  description: string;
  /** What the picture shows, in words, for whoever cannot see it. */
  alt: string;
  /** A person's page is a profile to the sites that read previews; everything else a website. */
  type?: "profile";
  /** The line over the card: game, event, stage. */
  eyebrow: string;
  state?: "live" | "final" | "upcoming";
  /** Its day and time, in UTC: a match's, or an event's that is still to come. */
  when?: string;
  sides?: ShareFace[];
  score?: [string, string];
  scoreLine?: string;
  /** How many games a match is over at most. */
  bestOf?: number;
  hero?: ShareFace;
  name?: string;
  sub?: string;
  facts?: ShareFact[];
  podium?: SharePlace[];
}

/**
 * How the pictures are drawn and stored. Part of every fingerprint, so that a change to the
 * drawing, or to the file format, has every picture drawn again rather than an old one served.
 */
export const LOOK = "jpeg-3";

/** Ten minutes: the clock a card is read at is rounded to this, so that one asked for twice
 * in a few minutes is the same card. */
export const TICK = 10 * 60_000;
