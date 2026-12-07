/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vite-plus/test";
import { internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");

test("an event of many games keeps its fingerprints readable", async () => {
  const t = convexTest(schema, modules);
  // A broadcast of 600 games holds more than 1024 notes: two for each game, and a few more.
  // Handed back as one object they could not be read, and the event stopped updating.
  await t.run(async (ctx) => {
    for (let i = 0; i < 1200; i++)
      await ctx.db.insert("digests", { key: `lichess-big:m:${i}`, hash: String(i) });
    await ctx.db.insert("digests", { key: "lichess-bigger:m:0", hash: "other" });
  });
  const notes = await t.query(internal.ingest.digestList, { scope: "lichess-big" });
  expect(notes).toHaveLength(1200);
  expect(notes.find((n) => n.key === "lichess-big:m:7")?.hash).toBe("7");
});
