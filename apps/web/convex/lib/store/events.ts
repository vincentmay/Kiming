import type { Infer } from "convex/values";
import { isMinor } from "@bearing/domain";
import { HOUR } from "@bearing/domain/days";
import type { Doc } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import { same } from "../compare";
import type { tournament } from "../validators";
import { insertShown, patchShown } from "./changes";
import { putHosted } from "./hosted";

/** How often an event that has not changed has the time it was last checked written. */
export const CHECKED_EVERY = 6 * HOUR;

/**
 * An event written over its row, where something about it changed. The time of checking differs
 * on every run; alone it is written at most every six hours, so that the page can say when its
 * facts were last confirmed. Every write of an event re-sends what the screens read at once to
 * all of them; on the free plan's allowance for reading, that was the largest cost left.
 */
export async function writeEvent(
  ctx: MutationCtx,
  row: Doc<"tournaments"> | null,
  doc: Infer<typeof tournament>,
): Promise<void> {
  const unchanged = row && same({ ...row.doc, provenance: null }, { ...doc, provenance: null });
  const stale =
    row &&
    Date.parse(doc.provenance.checkedAt) - Date.parse(row.doc.provenance.checkedAt) >=
      CHECKED_EVERY;
  // An event of the lower tiers is kept, but left out of what the screens read at once.
  const minor = isMinor(doc.tier) || undefined;
  if (!row) await insertShown(ctx, "tournaments", { key: doc.id, end: doc.end, minor, doc });
  else if (!unchanged || stale || row.end !== doc.end || row.minor !== minor)
    await patchShown(ctx, "tournaments", row, { end: doc.end, minor, doc });
  if (!unchanged) await putHosted(ctx, doc);
}
