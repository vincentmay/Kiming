"use node";

// The pictures of shared pages, drawn ahead and put into the bucket they are read from. Which
// pages have one, and when one is out of date, is `share.ts`; what it shows, `lib/share/card.ts`.
import { SITE } from "@bearing/domain/seo";
import { pictureKey } from "@bearing/domain/share";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { TOGETHER } from "./lib/share/pictures";
import { type ShareCard, TICK } from "./lib/share/types";
import { picturesOf } from "./lib/share/card";
import { draw, picture } from "./lib/share/draw";

/** The pictures of a card, fetched; a run that draws several cards fetches each address once. */
type Fetched = Map<string, Promise<string | undefined>>;

async function fetchAll(card: ShareCard, fetched: Fetched): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  await Promise.all(
    picturesOf(card).map(async (url) => {
      let found = fetched.get(url);
      if (!found) {
        found = picture(url);
        fetched.set(url, found);
      }
      const data = await found;
      if (data) out.set(url, data);
    }),
  );
  return out;
}

/**
 * Pictures drawn by one run, at most, and how long it may take, well under an action's limit.
 * These are what bounds everything about the pictures: with a run every four hours (`crons.ts`)
 * and the twelve days each is kept, some 620 of them in the bucket at any time, about 0.05 GB; and a month of them
 * is about 1,500 writes there, and 0.12 GB sent out by the backend.
 */
const MOST = { matches: 5, pages: 3 } as const;
const BUDGET = 240_000;

/**
 * Put a picture into the bucket behind `HISTORY_HOST`. The site does it (`functions/data/share/`),
 * which has the bucket at hand, for whoever has the key the two share. Anything but its own
 * "created" is a failure: another server's friendly answer must not pass for a kept picture.
 */
async function put(key: string, secret: string, jpeg: Uint8Array): Promise<void> {
  const answer = await fetch(`${SITE}/data/${key}`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${secret}`, "Content-Type": "image/jpeg" },
    body: new Uint8Array(jpeg),
    signal: AbortSignal.timeout(20_000),
  });
  if (answer.status !== 201) throw new Error(`the site answered ${answer.status}`);
}

/**
 * Draw ahead the pictures of the pages most likely to be shared (`share.wanted`), where one is
 * missing or out of date (`share.stale`), one after another. What is left is drawn by a later
 * run. Nothing without the key: a developer's deployment draws none. A run ends at the first
 * picture the site does not take, since it would take none of the others.
 */
export const ahead = internalAction({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const secret = process.env.KIMING_SHARE_KEY;
    if (!secret) return null;
    const started = Date.now();
    const now = Math.floor(started / TICK) * TICK;
    const fetched: Fetched = new Map();
    for (const what of ["matches", "pages"] as const) {
      const wanted = await ctx.runQuery(internal.share.wanted, { what, now });
      let kept = 0;
      let bytes = 0;
      for (let i = 0; i < wanted.length && kept < MOST[what]; i += TOGETHER) {
        const items = wanted.slice(i, i + TOGETHER);
        for (const due of await ctx.runQuery(internal.share.stale, { items, now })) {
          if (kept === MOST[what] || Date.now() - started > BUDGET) break;
          const { kind, id, hash } = due;
          const card = due.card as ShareCard;
          let jpeg: Uint8Array;
          try {
            jpeg = await draw(card, await fetchAll(card, fetched));
          } catch (error) {
            console.warn(`share ${kind}:${id}: not drawn`, error);
            continue;
          }
          try {
            await put(pictureKey(kind, id, hash), secret, jpeg);
          } catch (error) {
            console.error(`share ${kind}:${id}: not kept, the run ends`, error);
            return null;
          }
          // Noted only once it lies there: no page names a picture that is not to be had.
          await ctx.runMutation(internal.share.keep, { kind, id, hash });
          kept++;
          bytes += jpeg.length;
        }
      }
      console.log(
        `share ${what}: ${wanted.length} wanted, ${kept} drawn, ${Math.round(bytes / 1024)} KB, ${Date.now() - started} ms in`,
      );
    }
    return null;
  },
});
