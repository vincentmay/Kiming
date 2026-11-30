// Once a day the search engines that listen for it (Bing, and those that take its word:
// IndexNow, https://www.indexnow.org) are told which pages have changed: the matches being
// played, those of the last day and of the next two, their events, and the first pages. One
// request, and only pages that have changed or are about to.
// Google does not listen here; it reads the sitemaps (`seo.ts`).
//
// The key is not a secret: it is published at /<key>.txt (`public/`), which is how the search
// engine knows that whoever names the site's pages may speak for it.
import { DAY } from "@bearing/domain/freshness";
import { SITE } from "@bearing/domain/seo";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { pagesOfNow } from "./seoHttp";

const KEY = "b6242d448c7b88e3077632c5aff0aa25";

export const run = internalAction({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const base = await ctx.runQuery(internal.seo.base, {});
    // The sample's pages are nobody's news.
    if (!base || base.sample !== null) return null;
    const near = await pagesOfNow(ctx, DAY, 2 * DAY);
    if (!near) return null;
    const paths = ["/", "/schedule", "/rankings", ...near].slice(0, 5000);
    const answer = await fetch("https://api.indexnow.org/indexnow", {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({
        host: new URL(SITE).host,
        key: KEY,
        keyLocation: `${SITE}/${KEY}.txt`,
        urlList: paths.map((p) => `${SITE}${p}`),
      }),
    });
    console.log(`IndexNow: ${paths.length} pages, answered ${answer.status}`);
    return null;
  },
});
