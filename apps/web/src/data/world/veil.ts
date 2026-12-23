import { useMemo } from "react";
import { Atlas, type Mark } from "@bearing/domain";
import { useAccountMarks } from "~/viewer/account/marks";
import { useDeviceMarks, veilAtlas } from "~/viewer/hidden-scores";
import { usePrefs } from "~/viewer/prefs";

/**
 * The viewer's marks on matches: those revealed, and any still kept from "Watch later". Their
 * account's when signed in, this device's otherwise.
 */
export function useMarks(): Mark[] {
  const device = useDeviceMarks();
  return useAccountMarks() ?? device;
}

/**
 * The world as the viewer sees it: with the scores they hide taken out (all, or those of what
 * they follow, except the matches they revealed), and everything those results decided.
 * Whatever is read into the world later goes through here again, so that nothing comes back by
 * another way.
 */
export function useVeiled(raw: Atlas): Atlas {
  const marks = useMarks();
  const { scores, teams, named } = usePrefs();
  return useMemo(
    () => veilAtlas(raw, marks, scores, teams, named),
    [raw, marks, scores, teams, named],
  );
}
