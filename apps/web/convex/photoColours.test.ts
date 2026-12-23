/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vite-plus/test";
import { internal } from "./_generated/api";
import { keepPicture, unread, withPicture } from "./lib/store/players";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");

const player = (id: string, extra: object = {}) => ({
  kind: "player" as const,
  id,
  discipline: "chess" as const,
  handle: id,
  country: "NO",
  ...extra,
});

const LICHESS =
  "https://image.lichess.org/display?fmt=webp&h=100&op=thumbnail&path=abc.webp&w=100&sig=";

describe("the colour of players' pictures", () => {
  test("the sweep asks only for players with a picture and no colour read from it", async () => {
    const t = convexTest(schema, modules);
    await t.run(async (ctx) => {
      for (const doc of [
        player("none"),
        player("new", { image: "https://x/new.jpg" }),
        player("read", { image: "https://x/r.jpg", photoColour: { from: "https://x/r.jpg" } }),
      ])
        await ctx.db.insert("competitors", { key: doc.id, doc });
      await ctx.db.insert("competitors", {
        key: "team",
        doc: {
          kind: "team",
          id: "team",
          discipline: "cs2",
          name: "Team",
          short: "T",
          region: "",
          image: "https://x/team.png",
        },
      });
    });
    expect(await t.query(internal.photoColours.wanting, {})).toEqual([
      { key: "new", image: "https://x/new.jpg" },
    ]);
    // Named players are asked for only while their picture still waits.
    expect(await t.query(internal.photoColours.wanting, { keys: ["read", "new", "none"] })).toEqual(
      [{ key: "new", image: "https://x/new.jpg" }],
    );
  });

  test("a colour is kept with its picture, and a picture changed meanwhile is left alone", async () => {
    const t = convexTest(schema, modules);
    await t.run(async (ctx) => {
      for (const doc of [
        player("a", { image: "https://x/a.jpg" }),
        player("b", { image: "https://x/b2.jpg" }),
      ])
        await ctx.db.insert("competitors", { key: doc.id, doc });
    });
    await t.mutation(internal.photoColours.set, {
      read: [
        { key: "a", image: "https://x/a.jpg", colour: "#3366cc" },
        { key: "b", image: "https://x/b1.jpg", colour: "#cc3366" },
      ],
    });
    const docs = await t.run((ctx) => ctx.db.query("competitors").take(10));
    const byKey = Object.fromEntries(docs.map((d) => [d.key, d.doc]));
    expect(byKey.a).toMatchObject({ photoColour: { from: "https://x/a.jpg", colour: "#3366cc" } });
    expect(byKey.b).not.toHaveProperty("photoColour");
  });

  test("writers keep the colour while the picture stays, and drop it when it changes or goes", () => {
    const before = player("p", {
      image: "https://x/1.jpg",
      imageCredit: "someone",
      photoColour: { from: "https://x/1.jpg", colour: "#123456" },
    });
    // A source without a picture: picture and colour are kept.
    expect(keepPicture(player("p"), before)).toMatchObject({
      image: "https://x/1.jpg",
      photoColour: { colour: "#123456" },
    });
    // A source with another picture: the colour of the old one goes, and the new one waits.
    const changed = keepPicture(player("p", { image: "https://x/2.jpg" }), before);
    expect(changed).not.toHaveProperty("photoColour");
    expect(unread(changed)).toBe(true);
    expect(withPicture(before, "https://x/3.jpg")).not.toHaveProperty("photoColour");
    // No picture at all: no colour either.
    expect(keepPicture(player("p"), { ...before, image: undefined })).not.toHaveProperty(
      "photoColour",
    );
  });

  test("a Lichess picture is marked as read at once, and keeps its mark when its signature changes", () => {
    const first = withPicture(player("p"), `${LICHESS}1`);
    expect(first.photoColour).toEqual({ from: "lichess:abc.webp" });
    expect(unread(first)).toBe(false);
    const again = keepPicture(player("p", { image: `${LICHESS}2` }), first);
    expect(again.photoColour).toEqual({ from: "lichess:abc.webp" });
  });

  test("a new picture from a source has its colour asked for straight away", async () => {
    const t = convexTest(schema, modules);
    await t.mutation(internal.wikidata.setPictures, {
      found: [{ key: "p", image: "https://x/p.jpg", credit: "c" }],
      asked: ["p"],
    });
    // Nobody to give it to: nothing is written, nothing is asked for.
    expect(await t.run((ctx) => ctx.db.system.query("_scheduled_functions").take(5))).toEqual([]);
    await t.run((ctx) => ctx.db.insert("competitors", { key: "q", doc: player("q") }));
    await t.mutation(internal.wikidata.setPictures, {
      found: [{ key: "q", image: "https://x/q.jpg", credit: "c" }],
      asked: ["q"],
    });
    const asked = await t.run((ctx) => ctx.db.system.query("_scheduled_functions").take(5));
    expect(asked).toHaveLength(1);
    expect(asked[0]?.args).toEqual([{ keys: ["q"] }]);
  });
});
