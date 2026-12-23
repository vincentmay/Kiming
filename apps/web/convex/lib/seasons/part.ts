import type { Infer } from "convex/values";
import { placeEvent, SEASONS } from "@bearing/domain/seasons";
import type { tournament } from "../validators";

type Doc = Infer<typeof tournament>;

/** The mark an event carries: the one its name and days give, or the one it had. */
export function seasonPart(
  doc: Pick<Doc, "id" | "discipline" | "name" | "series" | "start" | "end" | "stages">,
  before?: Pick<Doc, "season">,
): Pick<Doc, "season"> {
  const season = placeEvent(doc, SEASONS) ?? before?.season;
  return season ? { season } : {};
}
