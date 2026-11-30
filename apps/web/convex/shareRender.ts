"use node";

import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { type ActionCtx, internalAction } from "./_generated/server";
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

/** Draw a card, store the picture and keep it as the page's. */
async function drawAndKeep(
  ctx: ActionCtx,
  { key, hash, card }: { key: string; hash: string; card: ShareCard },
  fetched: Fetched,
): Promise<Id<"_storage">> {
  const t0 = Date.now();
  const pictures = await fetchAll(card, fetched);
  const t1 = Date.now();
  const jpeg = await draw(card, pictures);
  console.log(
    `share ${key}: pictures ${t1 - t0} ms, drawing ${Date.now() - t1} ms, ${Math.round(jpeg.length / 1024)} KB`,
  );
  const file = await ctx.storage.store(new Blob([new Uint8Array(jpeg)], { type: "image/jpeg" }));
  await ctx.runMutation(internal.share.keep, { key, hash, file });
  return file;
}

/** Draw the picture for a card, keep it, and say where it is. */
export const render = internalAction({
  args: { key: v.string(), hash: v.string(), card: v.any() },
  returns: v.id("_storage"),
  handler: async (ctx, { key, hash, card }): Promise<Id<"_storage">> =>
    drawAndKeep(ctx, { key, hash, card: card as ShareCard }, new Map()),
});

/** Cards drawn by one run at most, and how long a run may take: well under an action's limit. */
const AT_MOST = 30;
const BUDGET = 150_000;
/** Pages whose cards are read together, in one query. */
const BATCH = 60;

/**
 * Draw ahead the cards most likely to be shared, whose picture is missing or out of date
 * (`share.wanted`, `share.stale`). A few hundred pages are looked at, a few small queries; at
 * most `AT_MOST` cards are drawn, one after another, and the run stops after `BUDGET` either
 * way. What is left is drawn by the next run.
 */
export const ahead = internalAction({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const started = Date.now();
    const now = Math.floor(started / TICK) * TICK;
    const wanted = await ctx.runQuery(internal.share.wanted, { now });
    const due: { key: string; hash: string; card: ShareCard }[] = [];
    for (let i = 0; i < wanted.length && due.length < AT_MOST; i += BATCH) {
      const items = wanted.slice(i, i + BATCH);
      due.push(...(await ctx.runQuery(internal.share.stale, { items, now })));
    }
    const fetched: Fetched = new Map();
    let drawn = 0;
    for (const one of due.slice(0, AT_MOST)) {
      if (Date.now() - started > BUDGET) break;
      try {
        await drawAndKeep(ctx, one, fetched);
        drawn++;
      } catch (error) {
        console.warn(`share ${one.key}: not drawn`, error);
      }
    }
    console.log(
      `share ahead: ${wanted.length} pages, ${due.length} out of date, ${drawn} drawn in ${Date.now() - started} ms`,
    );
    return null;
  },
});
