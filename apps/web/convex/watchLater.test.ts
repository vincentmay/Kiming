/// <reference types="vite/client" />
import type { Mark } from "@bearing/domain";
import { convexTest } from "convex-test";
import { describe, expect, test } from "vite-plus/test";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");

const final = { kind: "match", id: "cs2-final", since: "2026-11-28T18:00:00.000Z" } as const;
const vitality: Mark = {
  kind: "team",
  id: "cs2-vitality",
  since: "2026-11-28T18:00:00.000Z",
  open: ["cs2-semi"],
};
const masters = {
  kind: "tournament",
  id: "cs2-masters",
  since: "2026-11-27T10:00:00.000Z",
} as const;

describe("watch later", () => {
  test("nobody signed in has no marks and cannot set any", async () => {
    const t = convexTest(schema, modules);
    expect(await t.query(api.watchLater.list, {})).toBeNull();
    await expect(t.mutation(api.watchLater.set, { mark: final })).rejects.toThrow();
    await expect(
      t.mutation(api.watchLater.remove, { kind: "match", id: "cs2-final" }),
    ).rejects.toThrow();
    await expect(t.mutation(api.watchLater.merge, { marks: [final] })).rejects.toThrow();
  });

  test("a mark is set, changed in place, and let go", async () => {
    const t = convexTest(schema, modules);
    const ada = t.withIdentity({ subject: "ada", issuer: "https://clerk.test" });
    await ada.mutation(api.watchLater.set, { mark: final });
    await ada.mutation(api.watchLater.set, { mark: vitality });
    expect(await ada.query(api.watchLater.list, {})).toEqual([final, vitality]);
    // Watched, while the team is still kept back: the same match, one row.
    await ada.mutation(api.watchLater.set, { mark: { ...final, watched: true } });
    expect(await ada.query(api.watchLater.list, {})).toEqual([
      { ...final, watched: true },
      vitality,
    ]);
    await ada.mutation(api.watchLater.remove, { kind: "team", id: "cs2-vitality" });
    await ada.mutation(api.watchLater.remove, { kind: "match", id: "cs2-final" });
    expect(await ada.query(api.watchLater.list, {})).toEqual([]);
  });

  test("one account never sees or changes another's marks, and clearing an account takes them", async () => {
    const t = convexTest(schema, modules);
    const ada = t.withIdentity({ subject: "ada", issuer: "https://clerk.test" });
    const ben = t.withIdentity({ subject: "ben", issuer: "https://clerk.test" });
    await ada.mutation(api.watchLater.set, { mark: final });
    await ben.mutation(api.watchLater.set, { mark: masters });
    await ben.mutation(api.watchLater.remove, { kind: "match", id: "cs2-final" });
    expect(await ada.query(api.watchLater.list, {})).toEqual([final]);
    expect(await ben.query(api.watchLater.list, {})).toEqual([masters]);
    await ben.mutation(api.follows.clear, {});
    expect(await ben.query(api.watchLater.list, {})).toEqual([]);
    expect(await ada.query(api.watchLater.list, {})).toEqual([final]);
  });

  test("carrying a device's marks over adds what is missing and changes nothing else", async () => {
    const t = convexTest(schema, modules);
    const ada = t.withIdentity({ subject: "ada", issuer: "https://clerk.test" });
    await ada.mutation(api.watchLater.set, { mark: { ...final, watched: true } });
    await ada.mutation(api.watchLater.merge, { marks: [final, vitality, vitality, masters] });
    const list = await ada.query(api.watchLater.list, {});
    expect(list).toHaveLength(3);
    expect(list).toEqual(expect.arrayContaining([{ ...final, watched: true }, vitality, masters]));
    await ada.mutation(api.watchLater.merge, { marks: [final, vitality, masters] });
    expect(await ada.query(api.watchLater.list, {})).toHaveLength(3);
  });

  test("an account cannot be used as storage", async () => {
    const t = convexTest(schema, modules);
    const ada = t.withIdentity({ subject: "ada", issuer: "https://clerk.test" });
    const many = Array.from({ length: 600 }, (_, i) => ({ ...final, id: `m-${i}` }));
    await ada.mutation(api.watchLater.merge, { marks: many });
    expect(await ada.query(api.watchLater.list, {})).toHaveLength(500);
    await expect(
      ada.mutation(api.watchLater.set, { mark: { ...final, id: "one-more" } }),
    ).rejects.toThrow();
    await expect(
      ada.mutation(api.watchLater.set, { mark: { ...final, id: "x".repeat(300) } }),
    ).rejects.toThrow();
    await expect(
      ada.mutation(api.watchLater.set, {
        mark: { ...vitality, id: "m-0", open: Array.from({ length: 60 }, (_, i) => `o-${i}`) },
      }),
    ).rejects.toThrow();
  });
});
