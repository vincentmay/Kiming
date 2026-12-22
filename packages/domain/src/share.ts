import { HISTORY_HOST } from "./chess-history.ts";

/**
 * The pictures link previews show, and how long everything about a shared page is kept.
 *
 * A picture is drawn ahead, for a bounded set of pages worth sharing (`convex/share.ts`), and
 * put into the bucket behind `HISTORY_HOST` under an address that names what it shows: the same
 * address always is the same picture, so every cache on the way may keep it for good, and
 * reading one runs none of Kiming's code. Every other page shows the standing picture of its
 * kind, a file of the site. Nobody can have a picture drawn by asking for one.
 *
 * The times below depend on each other. A picture leaves the bucket `EXPIRES` after it was
 * drawn (the bucket's own rule for `share/`), so by then nothing may name it any more: a page
 * stops naming one after `NAMED`, what was written before that is fresh for a day at most, and
 * at hand for `HELD` more where the backend does not answer. A page kept longer (`PAGE_KEPT`)
 * names none.
 */

const DAY = 24 * 60 * 60;

/** The kinds of page that have a preview of their own. */
export const SHARE_KINDS = [
  "match",
  "team",
  "player",
  "tournament",
  "org",
  "compare",
  "ranking",
  "season",
] as const;
export type ShareKind = (typeof SHARE_KINDS)[number];

/** In seconds: a picture still wanted is drawn again after this, whatever it says. */
export const REDRAWN = 6 * DAY;
/** In seconds: no page names a picture older than this. */
export const NAMED = 8 * DAY;
/** In seconds: how long a page written out may be kept that hardly changes any more. */
export const PAGE_KEPT = 14 * DAY;
/** In seconds: how much longer a page stays at hand for when the backend does not answer. */
export const HELD = 3 * DAY;
/** In days: when the bucket lets a picture go (its rule for `share/`). */
export const EXPIRES = 12;

/** Where a picture is kept, by the page it is of and the fingerprint of what it shows. */
export function pictureKey(kind: ShareKind, id: string, hash: string): string {
  return `share/${kind}/${id}.${hash}.jpg`;
}

/** What `pictureKey` writes, and nothing else: only such a key is ever written to the bucket. */
export const PICTURE_KEY = new RegExp(
  `^share/(?:${SHARE_KINDS.join("|")})/[A-Za-z0-9_-]{1,120}\\.[0-9a-z]{1,8}\\.jpg$`,
);

/** The address a drawn picture is read at. */
export function pictureUrl(kind: ShareKind, id: string, hash: string): string {
  return `${HISTORY_HOST}/${pictureKey(kind, id, hash)}`;
}

/** The picture of a page that has none of its own: one for each kind (`apps/web/share/og.ts`). */
export function standingUrl(origin: string, kind: ShareKind): string {
  return `${origin}/share/${kind}.jpg`;
}
