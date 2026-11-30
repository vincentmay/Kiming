"use node";

// Reads the colour of players' pictures (see photoColours.ts): each picture is drawn by resvg,
// the same that draws the shared pictures, into 32 by 32 pixels, and the most vivid colour in
// them is kept. resvg decodes JPEG, PNG and GIF; not WebP.
import { readablePicture, vividIn } from "@bearing/domain";
import { commonsThumb } from "@bearing/domain/wikidata";
import { Resvg } from "@resvg/resvg-wasm";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { start } from "./shareDraw";

const AGENT = { "User-Agent": "Kiming/1.0 (https://kiming.vincentmay.com; non-commercial)" };
/** A picture larger than this is not a thumbnail, and is not read. */
const LARGEST = 3_000_000;
/** Answers written at once, so that the screens are not woken for every player. */
const GROUP = 25;

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** The kind of picture, by its first bytes; undefined for one resvg cannot read. */
function kindOf(bytes: Buffer): string | undefined {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.subarray(0, 4).toString("hex") === "89504e47") return "image/png";
  if (bytes.subarray(0, 3).toString("latin1") === "GIF") return "image/gif";
  return undefined;
}

/** The most vivid colour in a picture, or undefined where it has none or cannot be read. */
export function colourOf(bytes: Buffer): string | undefined {
  const kind = kindOf(bytes);
  if (!kind || bytes.length > LARGEST) return undefined;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="32" height="32">` +
    `<image width="32" height="32" preserveAspectRatio="xMidYMid slice" xlink:href="data:${kind};base64,${bytes.toString("base64")}"/></svg>`;
  try {
    return vividIn(new Resvg(svg).render().pixels);
  } catch {
    return undefined;
  }
}

/**
 * The colour of new pictures: those of the players named, as soon as a source has found them,
 * or once a day those of anyone still waiting; up to `PER_RUN`, one picture a second.
 */
export const read = internalAction({
  args: { keys: v.optional(v.array(v.string())) },
  returns: v.null(),
  handler: async (ctx, { keys }) => {
    if (!(await ctx.runQuery(internal.ingest.enabled, {}))) return null;
    const wanted = await ctx.runQuery(internal.photoColours.wanting, { keys });
    if (!wanted.length) return null;
    await start();
    let done: { key: string; image: string; colour?: string }[] = [];
    const flush = async () => {
      if (done.length) await ctx.runMutation(internal.photoColours.set, { read: done });
      done = [];
    };
    for (const { key, image } of wanted) {
      // Known not to be readable: noted as read without asking the host.
      if (!readablePicture(image)) {
        done.push({ key, image });
        continue;
      }
      await pause(1000);
      // A Commons thumbnail of a width Wikimedia no longer serves is asked for at the next one.
      const response = await fetch(commonsThumb(image), { headers: AGENT }).catch(() => null);
      // Told to slow down, or not answered: stop, and carry on tomorrow.
      if (!response || response.status === 429 || response.status >= 500) break;
      const bytes = response.ok ? Buffer.from(await response.arrayBuffer()) : undefined;
      done.push({ key, image, colour: bytes ? colourOf(bytes) : undefined });
      if (done.length >= GROUP) await flush();
    }
    await flush();
    return null;
  },
});
