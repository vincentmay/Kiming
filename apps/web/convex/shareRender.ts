"use node";

import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalAction } from "./_generated/server";
import type { ShareCard } from "./shareCard";
import { draw, picture } from "./shareDraw";

/** Draw the picture for a card, keep it, and say where it is. */
export const render = internalAction({
  args: { key: v.string(), hash: v.string(), card: v.any() },
  returns: v.id("_storage"),
  handler: async (ctx, { key, hash, card }): Promise<Id<"_storage">> => {
    const shown = card as ShareCard;
    const faces = shown.sides ?? (shown.hero ? [shown.hero] : []);
    const t0 = Date.now();
    const pictures = await Promise.all(faces.map((f) => picture(f.image)));
    const t1 = Date.now();
    const png = await draw(shown, pictures);
    console.log(`share ${key}: pictures ${t1 - t0} ms, drawing ${Date.now() - t1} ms`);
    const file = await ctx.storage.store(new Blob([new Uint8Array(png)], { type: "image/png" }));
    await ctx.runMutation(internal.share.keep, { key, hash, file });
    return file;
  },
});
