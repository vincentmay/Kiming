import { useEffect } from "react";
import type { Follow } from "@bearing/domain";
import { visit } from "./recents";

/** Remember that this page was opened, for "recently looked at" in search. */
export function useVisit(kind: Follow["kind"], id: string, found: boolean) {
  useEffect(() => {
    if (found) visit({ kind, id });
  }, [kind, id, found]);
}
