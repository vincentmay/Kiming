import { ArrowLeftRight, Bell, Clock3, Radio, Trophy } from "lucide-react";
import type { Follow } from "@bearing/domain";
import type { Switches } from "~/viewer/alerts";

/**
 * The alerts a follow can send, in the order they come. Roster moves are for teams, players and
 * organisations only (`teams`), and come once a day.
 */
export const KINDS = [
  { key: "soon", label: "Starts soon", line: "15 minutes before, a second alert", Icon: Clock3 },
  { key: "live", label: "Live now", line: "As it begins", Icon: Radio },
  { key: "result", label: "Result", line: "Not while you hide scores", Icon: Trophy },
  {
    key: "moves",
    label: "Roster moves",
    line: "Who joins and who leaves",
    Icon: ArrowLeftRight,
    teams: true,
  },
] as const satisfies readonly {
  key: keyof Switches;
  label: string;
  line: string;
  Icon: typeof Bell;
  teams?: boolean;
}[];

/** The switches a follow of this kind has: roster moves only where there is a roster. */
export function kindsFor(kind: Follow["kind"]) {
  return KINDS.filter(
    (k) => !("teams" in k) || kind === "team" || kind === "player" || kind === "organization",
  );
}
