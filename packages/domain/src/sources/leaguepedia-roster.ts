import { isStaff } from "../career.ts";
import type { Squad, SquadMember, SquadMove, SquadMoveKind } from "../squad.ts";
import { isTeam, plainPlayer, plainTeam } from "./leaguepedia.ts";

/**
 * A League team's roster as it stands now, from Leaguepedia (lol.fandom.com, CC BY-SA 3.0): who
 * is in it with their role and standing, when their contract ends, and the changes announced
 * lately. Three questions answer it for several teams at once:
 *
 * - `nowUrl`: every unbroken stretch in the teams going on now or ended lately
 *   (`TenuresUnbroken`), with the role and standing of the latest change within it (`Tenures`,
 *   which starts a new stretch at every change, joined to `RosterChanges`), where each went
 *   next, and the end of the contract as the wiki has it.
 * - `contractsUrl`: every contract the wiki has of the teams (`Contracts`), with the news it
 *   came from, so that an older contract of an earlier stretch is not taken for the one now.
 * - `changesUrl`: every change of the teams dated since a day (`RosterChanges`), with its kind
 *   (the wiki's `Preload`: a join, an extension, a contract that ran out…) and its source.
 *
 * Nothing here fetches anything.
 */

const API = "https://lol.fandom.com/api.php";

/** Teams asked about in one question: some forty rows each, past players and staff included. */
export const SQUAD_TEAMS = 6;

const quoted = (text: string) => `'${text.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;

function cargo(params: Record<string, string>, fields: Record<string, string>, offset = 0) {
  const query = new URLSearchParams({
    action: "cargoquery",
    format: "json",
    ...params,
    fields: Object.entries(fields)
      .map(([as, field]) => `${field}=${as}`)
      .join(","),
    limit: "500",
  });
  return `${API}?${query.toString()}${offset ? `&offset=${offset}` : ""}`;
}

/** One stretch in a team, now or lately, with the names asked for in `nowUrl`. */
export interface LpNow {
  player: string;
  team: string;
  joined: string;
  left: string;
  contract: string;
  current: string;
  next: string;
  retired: string;
  /** From the latest change within the stretch. */
  role: string;
  modifier: string;
  status: string;
}

const NOW_FIELDS: Record<keyof LpNow, string> = {
  player: "TU.Player",
  team: "TU.Team",
  joined: "TU.DateJoin",
  left: "TU.DateLeave",
  contract: "TU.ContractEnd",
  current: "TU.IsCurrent",
  next: "TU.NextTeam",
  retired: "TU.NextIsRetired",
  role: "RC.Role",
  modifier: "RC.RoleModifier",
  status: "RC.Status",
};

/**
 * Everyone in these teams now, and everyone who left since `since`: one row per unbroken
 * stretch, with the role and standing of its latest change. The latest change is the stretch of
 * `Tenures` within it that is current, or that ended when the unbroken one did.
 */
export function nowUrl(teams: string[], since: string): string {
  return cargo(
    {
      tables: "TenuresUnbroken=TU,Tenures=T,RosterChanges=RC",
      join_on: "TU.Player=T.Player,T.RosterChangeIdJoin=RC.RosterChangeId",
      where: [
        `TU.Team IN (${teams.map(quoted).join(",")})`,
        "T.Team=TU.Team",
        "T.DateJoin>=TU.DateJoin",
        `(TU.IsCurrent='1' OR TU.DateLeave>=${quoted(since)})`,
        "(T.IsCurrent='1' OR T.DateLeave=TU.DateLeave)",
      ].join(" AND "),
      order_by: "TU.Team,TU.Player",
    },
    NOW_FIELDS,
  );
}

/** One contract, with the names asked for in `contractsUrl`. */
export interface LpContract {
  player: string;
  team: string;
  end: string;
  text: string;
  removal: string;
  news: string;
}

/** Every contract the wiki has of these teams; `offset` reads on past 500. */
export function contractsUrl(teams: string[], offset = 0): string {
  return cargo(
    {
      tables: "Contracts",
      where: `Team IN (${teams.map(quoted).join(",")})`,
      order_by: "Team,NewsId",
    },
    {
      player: "Player",
      team: "Team",
      end: "ContractEnd",
      text: "ContractEndText",
      removal: "IsRemoval",
      news: "NewsId",
    },
    offset,
  );
}

/** One change, with the names asked for in `changesUrl`. */
export interface LpNowChange {
  id: string;
  date: string;
  player: string;
  team: string;
  /** "Join" or "Leave". */
  direction: string;
  role: string;
  modifier: string;
  status: string;
  /** The kind of change: "join", "extended", "expire", "role_swap"… */
  preload: string;
  news: string;
  /** The wiki's citations: entries split by `:::`, their parts by `;;;`, the address first. */
  source: string;
}

/** Every change of these teams dated on or after a day, the latest first. */
export function changesUrl(teams: string[], since: string): string {
  return cargo(
    {
      tables: "RosterChanges",
      where: `Team IN (${teams.map(quoted).join(",")}) AND Date_Sort>=${quoted(since)}`,
      order_by: "Date_Sort DESC",
    },
    {
      id: "RosterChangeId",
      date: "Date_Sort",
      player: "Player",
      team: "Team",
      direction: "Direction",
      role: "Role",
      modifier: "RoleModifier",
      status: "Status",
      preload: "Preload",
      news: "NewsId",
      source: "Source",
    },
  );
}

const isDay = (text: string | undefined) => !!text && /^\d{4}-\d{2}-\d{2}$/.test(text);
const dayOf = (text: string | undefined) => (text ?? "").slice(0, 10);
/** The day of a news item by its id: "News/2026-07-07_10" is 2026-07-07. */
const newsDay = (id: string) => /(\d{4}-\d{2}-\d{2})/.exec(id)?.[1];
const key = (page: string) => page.trim().toLowerCase();
const shift = (day: string, days: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** A role as the wiki writes it, without what goes beside it: "Mid/Part-Owner" is "Mid". */
function roleOf(role: string | undefined): string | undefined {
  const plain = (role ?? "").split("/")[0]!.trim();
  return plain || undefined;
}

/** People in a team who are neither on its stage nor behind it: streamers, owners, presenters. */
const ASIDE =
  /stream|creator|content|owner|founder|executive|ceo|coo|cfo|president|ambassador|translator|host|caster/i;
/** Staff that work with the players. */
const WITH_PLAYERS = /coach|analyst|manager|strateg|psycholog|performance|director of esports/i;

/** Whether a role belongs on a page about the team's roster, and as staff. */
function rosterRole(role: string | undefined): { keep: boolean; staff: boolean } {
  if (!role) return { keep: true, staff: false };
  if (!isStaff(role)) return { keep: true, staff: false };
  return { keep: WITH_PLAYERS.test(role) && !ASIDE.test(role), staff: true };
}

/** A standing the wiki gives, as Kiming keeps it: "Sub" by the role's modifier, else the status. */
function standingOf(modifier: string | undefined, status: string | undefined): string | undefined {
  const s = (status ?? "").trim().toLowerCase();
  if (s && s !== "opportunities") return s;
  return /sub/i.test(modifier ?? "") ? "sub" : undefined;
}

/** The first address the wiki cites for a change, with its title. */
export function sourceOf(text: string | undefined): { url: string; title?: string } | undefined {
  for (const entry of (text ?? "").split(":::")) {
    const [url, title] = entry.split(";;;");
    if (url && /^https?:\/\//.test(url.trim()))
      return { url: url.trim(), ...(title?.trim() && { title: title.trim() }) };
  }
  return undefined;
}

/** The kind of change by the wiki's `Preload`, for a change of one row (a join or a leave alone). */
const ALONE: Record<string, SquadMoveKind> = {
  retirement: "retire",
  loan_end: "loan_end",
  gcd_loan_end: "loan_end",
  loaned_from: "loan_in",
  confirm_loaned_from: "loan_in",
  gcd_loaned_from: "loan_in",
};

/** The kind of change by the wiki's `Preload`, for a change of a leave and a join together. */
const PAIRED: Record<string, SquadMoveKind | null> = {
  extended: "extend",
  role_swap: "role",
  gcd_role_swap: "role",
  confirm_role_swap: "role",
  role_swap_to_ingame: "role",
  role_swap_from_ingame: "role",
  gcd_role_swap_to_ingame: "role",
  gcd_role_swap_from_ingame: "role",
  to_sub: "to_sub",
  gcd_to_sub: "to_sub",
  to_official_sub: "to_sub",
  to_starting: "to_starting",
  gcd_to_starting: "to_starting",
  end_official_sub: "to_starting",
  gcd_end_official_sub: "to_starting",
  to_inactive: "inactive",
  to_active: "active",
  loaned_to: "loan_out",
  confirm_loaned_to: "loan_out",
  gcd_loaned_to: "loan_out",
  set_to_leave: "set_to_leave",
  opportunities: "opportunities",
  loan_end_and_join: "join",
  loan_return: "loan_end",
  // A team renamed, or a player who stays as he was: nothing to announce.
  team_rename: null,
  team_rename_same_page: null,
  remain: null,
  to_main_also_stay: null,
  join_after_trial: null,
  unknown: null,
};

/**
 * Whether someone who joined on `since` had been in the team before: a contract of theirs with
 * the team ended more than a month before, and none ran up to the join. One who signed again a
 * few days after their contract ran out (the wiki then starts a new stretch) did not come back.
 */
function cameBack(contracts: { end: string; day: string }[], since: string): boolean {
  const earlier = contracts.filter((c) => c.day && c.day < shift(since, -60));
  if (!earlier.length) return false;
  return !earlier.some((c) => isDay(c.end) && c.end >= shift(since, -30));
}

/**
 * One team's roster now and its changes since `since`, from the answers to `nowUrl`,
 * `contractsUrl` and `changesUrl` (which may hold rows of other teams). Streamers, owners and
 * other people who neither play nor work with the players are left out.
 */
export function readSquad(
  team: { id: string; name: string; short: string; wiki: string },
  rows: { now: LpNow[]; contracts: LpContract[]; changes: LpNowChange[] },
  since: string,
): Squad {
  const mine = <T extends { team: string }>(list: T[]) =>
    list.filter((r) => r.team === team.wiki || isTeam(r.team, team));
  const now = mine(rows.now);
  const contracts = mine(rows.contracts);
  const changes = mine(rows.changes).filter(
    (c) => c.player && isDay(dayOf(c.date)) && dayOf(c.date) >= since,
  );

  // Each person's contracts in the team, the latest news first.
  const contractsOf = (page: string) =>
    contracts
      .filter((c) => key(c.player) === key(page))
      .map((c) => ({ ...c, day: newsDay(c.news) ?? "" }))
      .sort((a, b) => b.day.localeCompare(a.day));

  const members = new Map<string, SquadMember>();
  for (const r of now) {
    if (r.current !== "1" || isDay(r.left) || !r.player) continue;
    const role = roleOf(r.role);
    const { keep, staff } = rosterRole(role);
    if (!keep) continue;
    const since = isDay(r.joined) ? r.joined : undefined;
    // A contract of an earlier stretch in the team is not this one's: the news of a contract
    // comes at the earliest a little before the join it goes with.
    const all = contractsOf(r.player);
    const own = all.filter((c) => !since || !c.day || c.day >= shift(since, -60));
    const latest = own[0];
    const end = latest && latest.removal !== "1" && isDay(latest.end) ? latest.end : undefined;
    const text = latest && latest.removal !== "1" ? latest.text.trim() : "";
    // Without a contract row of its own, the stretch's own end, where the wiki gives one.
    const contract = end ?? (!latest && isDay(r.contract) ? r.contract : undefined);
    // An extension announced after the latest contract, with no new end of its own.
    const extended = changes
      .filter(
        (c) =>
          key(c.player) === key(r.player) &&
          c.preload === "extended" &&
          c.direction === "Join" &&
          (!latest?.day || dayOf(c.date) > latest.day),
      )
      .map((c) => dayOf(c.date))
      .sort()
      .at(-1);
    const standing = standingOf(r.modifier, r.status);
    const member: SquadMember = {
      name: plainPlayer(r.player),
      page: r.player,
      ...(role && { role }),
      ...(staff && { staff: true }),
      ...(standing && { standing }),
      ...(since && { since }),
      ...(contract && { contract }),
      ...(!contract && text && { contractText: text }),
      ...(extended && { extended }),
      ...(since && cameBack(all, since) && { returning: true }),
    };
    members.set(key(r.player), member);
  }

  // Where each who left went, by the stretch that ended.
  const leaves = new Map<string, LpNow>();
  for (const r of now) if (isDay(r.left)) leaves.set(`${key(r.player)}|${r.left}`, r);

  // A change is one news item's rows for one person: a join, a leave, or both together.
  const groups = new Map<string, LpNowChange[]>();
  for (const c of changes) {
    const at = `${c.news || dayOf(c.date)}|${key(c.player)}`;
    groups.set(at, [...(groups.get(at) ?? []), c]);
  }
  const moves: SquadMove[] = [];
  for (const list of groups.values()) {
    const join = list.find((c) => c.direction === "Join");
    const leave = list.find((c) => c.direction === "Leave");
    const first = join ?? leave!;
    const preload = first.preload.trim();
    const gcd = preload.startsWith("gcd_");
    const kind: SquadMoveKind | null =
      preload in ALONE
        ? ALONE[preload]!
        : preload in PAIRED
          ? PAIRED[preload]!
          : join && leave
            ? null
            : join
              ? "join"
              : "leave";
    if (!kind) continue;
    const role = roleOf((join ?? leave)!.role);
    const { keep, staff } = rosterRole(role);
    if (!keep) continue;
    const date = dayOf(first.date);
    const was = kind === "role" ? roleOf(leave?.role) : undefined;
    const standing = join ? standingOf(join.modifier, join.status) : undefined;
    const source = sourceOf(first.source);
    const ended = leave ? leaves.get(`${key(leave.player)}|${date}`) : undefined;
    const gone = kind === "leave" || kind === "retire";
    const next = gone && ended?.next ? plainTeam(ended.next) : undefined;
    // Retired only where a change says so: the wiki's mark on the stretch that ended is set
    // for anyone it has as retired since, which is not always announced.
    const retired = kind === "retire";
    const member = members.get(key(first.player));
    moves.push({
      id: first.id || `${date}|${first.player}`,
      date,
      kind,
      name: plainPlayer(first.player),
      page: first.player,
      ...(role && { role }),
      ...(was && was !== role && { was }),
      ...(staff && { staff: true }),
      ...(standing && kind === "join" && { standing }),
      ...(gcd && { registered: true }),
      ...(preload === "expire" && { expired: true }),
      ...(next && { next }),
      ...(retired && { retired: true }),
      ...(gone && ended && !next && !retired && ended.retired !== "1" && { free: true }),
      ...(kind === "join" && member?.returning && { returning: true }),
      ...(source && { source }),
    });
  }
  moves.sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name));
  return { team: team.id, page: team.wiki, members: [...members.values()], moves };
}

/** The day from which changes and departures are read: some six months back. */
export function squadSince(today: string): string {
  return shift(today, -180);
}
