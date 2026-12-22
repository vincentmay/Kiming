"use node";

// The pictures of shared pages, drawn ahead and put into the bucket they are read from. Which
// pages have one, and when one is out of date, is `share.ts`; what it shows, `shareCard.ts`.
import { SITE } from "@bearing/domain/seo";
import { pictureKey } from "@bearing/domain/share";
import type { FunctionReturnType } from "convex/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { TOGETHER } from "./share";
import { type ShareCard, TICK, picturesOf } from "./shareCard";
import { draw, picture } from "./shareDraw";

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

/** Pictures drawn by one run at most, unless a run by hand asks for more, and how long a run may
 * take: well under an action's limit. Each drawing costs the backend about a second's work and
 * a hundred kilobytes sent out, and these two bound what a month of them can come to. */
const AT_MOST = 8;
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
 * missing or out of date (`share.stale`): `most` of them, one after another. What is left is
 * drawn by a later run. Nothing without the key: a developer's deployment draws none. A run ends
 * at the first picture the site does not take, since it would take none of the others.
 */
export const ahead = internalAction({
  args: {
    what: v.union(v.literal("matches"), v.literal("pages")),
    most: v.optional(v.number()),
  },
  returns: v.null(),
  handler: async (ctx, { what, most = AT_MOST }) => {
    const secret = process.env.KIMING_SHARE_KEY;
    if (!secret) return null;
    const started = Date.now();
    const now = Math.floor(started / TICK) * TICK;
    const wanted = await ctx.runQuery(internal.share.wanted, { what, now });
    const due: FunctionReturnType<typeof internal.share.stale> = [];
    for (let i = 0; i < wanted.length && due.length < most; i += TOGETHER) {
      const items = wanted.slice(i, i + TOGETHER);
      due.push(...(await ctx.runQuery(internal.share.stale, { items, now })));
    }
    const fetched: Fetched = new Map();
    let kept = 0;
    let bytes = 0;
    for (const { kind, id, hash, card } of due.slice(0, most)) {
      if (Date.now() - started > BUDGET) break;
      let jpeg: Uint8Array;
      try {
        jpeg = await draw(card as ShareCard, await fetchAll(card as ShareCard, fetched));
      } catch (error) {
        console.warn(`share ${kind}:${id}: not drawn`, error);
        continue;
      }
      try {
        await put(pictureKey(kind, id, hash), secret, jpeg);
      } catch (error) {
        console.error(`share ${kind}:${id}: not kept, the run ends`, error);
        break;
      }
      // Noted only once it lies there: no page names a picture that is not to be had.
      await ctx.runMutation(internal.share.keep, { kind, id, hash });
      kept++;
      bytes += jpeg.length;
    }
    console.log(
      `share ${what}: ${wanted.length} pages, ${due.length} out of date, ${kept} drawn, ${Math.round(bytes / 1024)} KB, in ${Date.now() - started} ms`,
    );
    return null;
  },
});
