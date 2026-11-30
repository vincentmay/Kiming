/**
 * A team's roster as it stands now, as a source that follows the announcements has it: who is
 * in it and in what role, how long their contract runs, and what has been announced lately
 * (who joined, who left, whose contract was extended). League of Legends only, from Leaguepedia
 * (`sources/leaguepedia-roster.ts`); no free source says this for any other game. Nothing here
 * fetches or stores anything.
 *
 * Only what the source says is kept. A contract's end is the day the source gives; where it
 * gives none, nothing is said. A move's day is the day the source dates the announcement; it
 * gives no separate day for when a move takes effect, so none is made up.
 */

/** Someone in the team now. */
export interface SquadMember {
  /** The name they go by, as the source writes it: "Tom". */
  name: string;
  /** The source's page for them: "Tom (Im Jae-hyeon)". */
  page: string;
  /** Kiming's id for them, where Kiming has them. */
  player?: string;
  /** "Top", "Head Coach". */
  role?: string;
  /** Off the stage: a coach, an analyst, a manager. */
  staff?: boolean;
  /** Their standing where it is not a plain place in the team: "sub", "inactive", "loaned_out"… */
  standing?: string;
  /** The day they joined, as the source dates it (unbroken: a new contract does not restart it). */
  since?: string;
  /** The day their contract ends, as the source has it. */
  contract?: string;
  /** The end of the contract in words, where the source gives no day. */
  contractText?: string;
  /** The day an extension was announced that came with no new end. */
  extended?: string;
  /** They had been in the team before this stretch. */
  returning?: boolean;
}

/** What an announced change does. */
export type SquadMoveKind =
  | "join"
  | "leave"
  | "retire"
  | "extend"
  | "role"
  | "to_sub"
  | "to_starting"
  | "inactive"
  | "active"
  | "loan_out"
  | "loan_in"
  | "loan_end"
  | "set_to_leave"
  | "opportunities";

/** One announced change to the team. */
export interface SquadMove {
  /** The source's id of the change. */
  id: string;
  /** The day the source dates it: the day it was announced or became known. */
  date: string;
  kind: SquadMoveKind;
  name: string;
  page: string;
  player?: string;
  role?: string;
  /** On a change of role, the role before. */
  was?: string;
  staff?: boolean;
  /** The standing it began, where not a plain place: "temp_sub" for a stand-in, "trial"… */
  standing?: string;
  /** Known only from Riot's contract database, not announced by the team. */
  registered?: boolean;
  /** A leave because the contract ran out. */
  expired?: boolean;
  /** On a leave, where they went, by the source's name for the team. */
  next?: string;
  /** On a leave, the source has them retired since. */
  retired?: boolean;
  /** On a leave, the source has them in no team since, and not retired. */
  free?: boolean;
  /** On a join, they had been in the team before. */
  returning?: boolean;
  /** Where the announcement was made, as the source cites it. */
  source?: { url: string; title?: string };
}

/** A team's roster now and its latest announced changes, from one source. */
export interface Squad {
  /** Kiming's id of the team. */
  team: string;
  /** The source's name for the team: its page. */
  page: string;
  members: SquadMember[];
  /** The latest first. */
  moves: SquadMove[];
}

/** How a contract stands on a day. */
export type ContractState =
  | { kind: "until"; day: string }
  | { kind: "expired"; day: string }
  | { kind: "extended"; day: string }
  | { kind: "text"; text: string };

/**
 * How someone's contract stands today, as far as the source says: running until a day, ended on
 * a day with nothing heard of since, extended on a day with no new end given, or as the source
 * words it. Nothing where the source says nothing.
 */
export function contractOf(
  m: Pick<SquadMember, "contract" | "contractText" | "extended">,
  today: string,
): ContractState | undefined {
  if (m.extended && (!m.contract || m.contract < m.extended))
    return { kind: "extended", day: m.extended };
  if (m.contract)
    return m.contract >= today
      ? { kind: "until", day: m.contract }
      : { kind: "expired", day: m.contract };
  if (m.contractText) return { kind: "text", text: m.contractText };
  return undefined;
}

const POSITIONS = ["top", "jungle", "mid", "bot", "support"];

/** Where a League role stands in the order of a line-up: top first, support last. */
export function positionIndex(role: string | undefined): number {
  const key = (role ?? "").toLowerCase();
  const position = key.startsWith("jun")
    ? "jungle"
    : key === "middle"
      ? "mid"
      : key === "adc" || key === "ad carry" || key === "bottom"
        ? "bot"
        : key.startsWith("sup")
          ? "support"
          : key;
  return POSITIONS.indexOf(position);
}

const DAY = 86_400_000;
const before = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) - days * DAY).toISOString().slice(0, 10);

/** A change this recent is news: announced, or just left. */
export const ANNOUNCED_DAYS = 60;
export const LEFT_DAYS = 120;

const LEAVING: ReadonlySet<SquadMoveKind> = new Set(["leave", "retire"]);

/**
 * A squad as a page shows it: those who play, in the order of their positions; those who are in
 * the team but not playing (substitutes, stand-ins, the inactive, those loaned out); the staff;
 * what has been announced lately; and who has left lately. Each person's latest change alone
 * counts: one who joined and left again within the weeks is among those who left.
 */
export function squadView(
  squad: Squad,
  today: string,
): {
  lineup: SquadMember[];
  bench: SquadMember[];
  staff: SquadMember[];
  announced: SquadMove[];
  left: SquadMove[];
} {
  const players = squad.members.filter((m) => !m.staff);
  const plays = (m: SquadMember) => !m.standing;
  const order = (m: SquadMember) => {
    const at = positionIndex(m.role);
    return at < 0 ? 9 : at;
  };
  const lineup = players
    .filter(plays)
    .sort((a, b) => order(a) - order(b) || a.name.localeCompare(b.name));
  const bench = players
    .filter((m) => !plays(m))
    .sort((a, b) => order(a) - order(b) || a.name.localeCompare(b.name));
  const staff = squad.members
    .filter((m) => m.staff)
    .sort(
      (a, b) =>
        Number(!/head/i.test(a.role ?? "")) - Number(!/head/i.test(b.role ?? "")) ||
        (a.since ?? "").localeCompare(b.since ?? ""),
    );
  const latest = new Map<string, SquadMove>();
  for (const m of [...squad.moves].sort((a, b) => b.date.localeCompare(a.date)))
    if (!latest.has(m.page)) latest.set(m.page, m);
  const recent = [...latest.values()].sort(
    (a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name),
  );
  const announcedFrom = before(today, ANNOUNCED_DAYS);
  const leftFrom = before(today, LEFT_DAYS);
  return {
    lineup,
    bench,
    staff,
    announced: recent.filter(
      (m) => !LEAVING.has(m.kind) && m.date >= announcedFrom && m.date <= today,
    ),
    left: recent.filter((m) => LEAVING.has(m.kind) && m.date >= leftFrom && m.date <= today),
  };
}
