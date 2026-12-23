import { v } from "convex/values";
import { NAMED, type ShareKind } from "@bearing/domain/share";
import type { QueryCtx } from "../../_generated/server";
import { rowOf } from "../rows";
import { drawn, fingerprint, waiting } from "./card";
import type { ShareCard } from "./types";

/** The kinds of page a picture is drawn for: a comparison, of any two, always shows the standing one. */
export const drawnKind = v.union(
  v.literal("match"),
  v.literal("team"),
  v.literal("player"),
  v.literal("tournament"),
  v.literal("org"),
  v.literal("ranking"),
  v.literal("season"),
);

export const keyOf = (kind: ShareKind, id: string) => `${kind}:${id}`;

/**
 * The picture a page has at `now`, by its fingerprint; undefined where the standing one is shown.
 * A match's has to say what is true of it now: how it went, or who plays and when. One drawn for
 * a time it was since moved from is not shown.
 */
export async function pictureOf(
  ctx: QueryCtx,
  kind: ShareKind,
  id: string,
  card: ShareCard,
  now: number,
): Promise<string | undefined> {
  const row = await rowOf(ctx, "shareImages", keyOf(kind, id));
  if (!row || row.at <= now - NAMED * 1000) return undefined;
  const holds =
    kind !== "match" || [drawn(card), waiting(card)].some((c) => fingerprint(c) === row.hash);
  return holds ? row.hash : undefined;
}

/**
 * Pages whose cards are read together, in one query. Few: a run looks no further once it has
 * drawn as many pictures as it may.
 */
export const TOGETHER = 20;
