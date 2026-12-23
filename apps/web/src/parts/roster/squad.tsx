import { ArrowUpRight } from "lucide-react";
import type { ReactNode } from "react";
import {
  type Atlas,
  contractOf,
  type Squad,
  type SquadMember,
  type SquadMove,
  squadView,
} from "@bearing/domain";
import { Go } from "~/parts/go";
import { Role } from "~/parts/marks/champion";
import { Disc } from "~/parts/marks/disc";
import { useFold } from "~/ui/kept";
import { More } from "~/ui/more";
import { MONTH, noon } from "~/view/dates";
import type { Form } from "~/view/form";
import { memberOf } from "~/view/side";
import { teamSide } from "~/view/team-side";
import { dayOf, orEarlier } from "~/view/tenure";
import { Mark } from "./team-moves";

// ---------------------------------------------------------------------------------------------
// The roster now, as Leaguepedia has it

const LONG = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

const isoDay = (now: number) => new Date(now).toISOString().slice(0, 10);

/** A join, in words: "since 2019", "since Mar 2026". */
function sinceText(day: string, now: number): string {
  return `since ${day.startsWith(String(new Date(now).getUTCFullYear())) ? MONTH.format(noon(day)) : day.slice(0, 4)}${orEarlier(day)}`;
}

/** The address of the wiki's page. */
export const wikiPage = (page: string) =>
  `https://lol.fandom.com/wiki/${encodeURIComponent(page.replace(/ /g, "_"))}`;

/** How someone's contract stands, as a short chip and its longer title. */
export function contractChip(
  m: Pick<SquadMember, "contract" | "contractText" | "extended">,
  now: number,
): { k: string; text: string; title: string } | undefined {
  const c = contractOf(m, isoDay(now));
  if (!c) return undefined;
  if (c.kind === "until")
    return {
      k: c.kind,
      text: `Until ${MONTH.format(noon(c.day))}`,
      title: `Contract until ${LONG.format(noon(c.day))}`,
    };
  if (c.kind === "expired")
    return {
      k: c.kind,
      text: "Contract expired",
      title: `Contract ran until ${LONG.format(noon(c.day))}; no extension announced since`,
    };
  if (c.kind === "extended")
    return {
      k: c.kind,
      text: "Extended",
      title: `Contract extended on ${LONG.format(noon(c.day))}; no new end announced`,
    };
  return { k: c.kind, text: c.text, title: `Contract: ${c.text}` };
}

/** A standing that is not a plain place in the team, in a word or two. */
const STANDING: Record<string, string> = {
  sub: "Substitute",
  official_sub: "Substitute",
  temp_sub: "Stand-in",
  inactive: "Inactive",
  loaned_out: "Loaned out",
  on_loan: "On loan",
  trial: "On trial",
  set_to_leave: "To leave",
};

const initials = (name: string) =>
  name
    .replace(/[^\p{L}\p{N}]/gu, "")
    .slice(0, 2)
    .toUpperCase() || "?";

/** A face: the player's own where Kiming has them, else their initials, quietly. */
function Face({
  atlas,
  id,
  name,
  team,
  size,
}: {
  atlas: Atlas;
  id?: string;
  name: string;
  team: string;
  size: number;
}) {
  if (id && atlas.player(id)) return <Disc side={memberOf(atlas, id, team)} size={size} />;
  return (
    <Disc
      side={{
        id: null,
        name,
        label: name,
        short: initials(name),
        color: "var(--sunk)",
        ink: "var(--ink2)",
        plural: false,
      }}
      size={size}
    />
  );
}

/** A row that leads to the player where Kiming has them, and is plain otherwise. */
function Person({
  atlas,
  id,
  className,
  children,
}: {
  atlas: Atlas;
  id?: string;
  className: string;
  children: ReactNode;
}) {
  return id && atlas.player(id) ? (
    <Go to={{ kind: "player", id }} className={className}>
      {children}
    </Go>
  ) : (
    <div className={className}>{children}</div>
  );
}

/**
 * Someone in the team now: face, name and real name, role and since when, a chip for how their
 * contract stands (and their standing, off the line-up), and their form where Kiming has it.
 */
export function SquadRow({
  atlas,
  team,
  member,
  now,
  form,
}: {
  atlas: Atlas;
  team: string;
  member: SquadMember;
  now: number;
  form?: Form;
}) {
  const p = member.player ? atlas.player(member.player) : undefined;
  const contract = contractChip(member, now);
  const standing = member.standing ? (STANDING[member.standing] ?? undefined) : undefined;
  return (
    <Person atlas={atlas} id={member.player} className="bx-pp-li bx-pp-person bx-sq-p">
      <Face atlas={atlas} id={member.player} name={member.name} team={team} size={40} />
      <span>
        <b>
          {p?.handle ?? member.name}
          {p?.name ? <em>{p.name}</em> : null}
        </b>
        <span className="bx-pp-meta">
          {member.role ? <Role role={member.role} /> : null}
          {member.since ? <small>{sinceText(member.since, now)}</small> : null}
        </span>
        {contract || standing ? (
          <span className="bx-sq-chips">
            {standing ? <i data-k="standing">{standing}</i> : null}
            {contract ? (
              <i data-k={contract.k} title={contract.title}>
                {contract.k === "until"
                  ? contract.text.replace("Until", "Contract until")
                  : contract.text}
              </i>
            ) : null}
          </span>
        ) : null}
      </span>
      {form ? (
        <span
          className="bx-pp-out bx-pp-form"
          title={form.title}
          data-p={form.provisional ? "" : undefined}
        >
          <b>{form.value}</b>
          <small>{form.label}</small>
        </span>
      ) : (
        <span />
      )}
    </Person>
  );
}

/** What an announced change does, in a word or two. */
function moveWords(m: SquadMove): string {
  switch (m.kind) {
    case "join":
      return m.standing === "temp_sub"
        ? "Stand-in"
        : m.standing === "trial"
          ? "On trial"
          : m.returning
            ? "Returning"
            : "Joins";
    case "extend":
      return "Contract extended";
    case "role":
      return m.was ? `Was ${m.was}` : "New role";
    case "to_sub":
      return "To the bench";
    case "to_starting":
      return "Into the line-up";
    case "inactive":
      return "Inactive";
    case "active":
      return "Active again";
    case "loan_out":
      return "Loaned out";
    case "loan_in":
      return "On loan";
    case "loan_end":
      return "Back from loan";
    case "set_to_leave":
      return "To leave";
    case "opportunities":
      return "Open to offers";
    case "retire":
      return "Retired";
    default:
      return "Left";
  }
}

const plainKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * An announced change as a row: the person with an in or out mark, their role and what changed
 * (where a player who left went, or that they are a free agent), and on the right the day, which
 * leads to the announcement where the wiki cites one. On a player's own page (`showTeam`) the
 * row is the team's instead: its mark and name, leading to it.
 */
export function SquadMoveRow({
  move,
  atlas,
  team,
  now,
  showTeam,
}: {
  move: SquadMove;
  atlas: Atlas;
  team: string;
  now: number;
  showTeam?: boolean;
}) {
  const leaving = move.kind === "leave" || move.kind === "retire";
  const next = move.next
    ? atlas.world.competitors.find(
        (c) =>
          c.kind === "team" && c.discipline === "lol" && plainKey(c.name) === plainKey(move.next!),
      )
    : undefined;
  const nextSide = move.next ? teamSide(atlas, next?.id, move.next) : undefined;
  const words = moveWords(move);
  const chips = [
    ...(move.free ? ["Free agent"] : []),
    ...(move.expired ? ["Contract expired"] : []),
  ];
  const day = (
    <>
      <b>{dayOf(move.date, now)}</b>
      <small>{move.registered ? "Registered" : leaving ? "Left" : "Announced"}</small>
    </>
  );
  let host = "";
  try {
    host = move.source ? new URL(move.source.url).hostname.replace(/^www\./, "") : "";
  } catch {
    host = "";
  }
  const mark = move.kind === "join" || leaving ? <Mark kind={leaving ? "leave" : "join"} /> : null;
  const own = showTeam ? teamSide(atlas, team) : undefined;
  const body = (
    <>
      <span className="bx-mv-face">
        {own ? (
          <Disc side={own} size={40} />
        ) : (
          <Face atlas={atlas} id={move.player} name={move.name} team={team} size={40} />
        )}
        {mark}
      </span>
      <span>
        <b>{own ? own.name : (atlas.player(move.player ?? "")?.handle ?? move.name)}</b>
        <span className="bx-pp-meta">
          {move.role ? <Role role={move.role} /> : null}
          {nextSide ? (
            <span className="bx-mv-t">
              <span className="bx-mv-w">to</span>
              <Disc side={nextSide} size={18} />
              <b>{nextSide.name}</b>
            </span>
          ) : leaving && move.kind === "leave" ? null : (
            <small>{words}</small>
          )}
        </span>
        {chips.length ? (
          <span className="bx-sq-chips">
            {chips.map((c) => (
              <i key={c}>{c}</i>
            ))}
          </span>
        ) : null}
      </span>
    </>
  );
  return (
    <div className="bx-sq-mv" data-k={leaving ? "leave" : "join"}>
      {own?.id ? (
        <Go to={{ kind: "team", id: own.id }} className="bx-sq-who">
          {body}
        </Go>
      ) : (
        <Person atlas={atlas} id={showTeam ? undefined : move.player} className="bx-sq-who">
          {body}
        </Person>
      )}
      {move.source ? (
        <a
          className="bx-sq-when"
          href={move.source.url}
          target="_blank"
          rel="noreferrer"
          title={`${move.source.title ?? host}, as Leaguepedia cites it`}
        >
          {day}
        </a>
      ) : (
        <span className="bx-sq-when">{day}</span>
      )}
    </div>
  );
}

/** A group of the roster: a panel with its name on top, a few shown and the rest on asking. */
function Group({
  label,
  count,
  children,
}: {
  label: string;
  count: number;
  children: ReactNode[];
}) {
  const [all, setAll] = useFold(label);
  const cap = 5;
  return (
    <div className="bx-panel">
      <h3 className="bx-mv-h">
        {label}
        {count > cap + 1 ? <More open={all} count={count} onClick={() => setAll(!all)} /> : null}
      </h3>
      {count > cap + 1 && !all ? children.slice(0, cap) : children}
    </div>
  );
}

/**
 * A League team's roster as Leaguepedia has it now: the line-up by position, those waiting
 * behind it, the staff, and who came and left lately. The wiki is
 * named as the source, with a link to its page of the team.
 */
export function SquadSection({
  squad,
  atlas,
  team,
  now,
  form,
}: {
  squad: Squad;
  atlas: Atlas;
  team: string;
  now: number;
  form: (player: string) => Form | undefined;
}) {
  const view = squadView(squad, isoDay(now));
  // Who came, stayed on and left lately, in one list, the latest first.
  const moves = [...view.announced, ...view.left].sort((a, b) => b.date.localeCompare(a.date));
  const person = (m: SquadMember) => (
    <SquadRow
      key={m.page}
      atlas={atlas}
      team={team}
      member={m}
      now={now}
      form={m.player ? form(m.player) : undefined}
    />
  );
  const move = (m: SquadMove) => (
    <SquadMoveRow key={m.id} move={m} atlas={atlas} team={team} now={now} />
  );
  return (
    <>
      <h2 className="bx-h2">
        Roster
        <a href={wikiPage(squad.page)} target="_blank" rel="noreferrer" className="bx-sq-src">
          Leaguepedia
          <ArrowUpRight size={14} aria-hidden />
        </a>
      </h2>
      <div className="bx-sq">
        {view.lineup.length ? (
          <Group label="Line-up" count={view.lineup.length}>
            {view.lineup.map(person)}
          </Group>
        ) : null}
        {view.bench.length ? (
          <Group label="Not in the line-up" count={view.bench.length}>
            {view.bench.map(person)}
          </Group>
        ) : null}
        {view.staff.length ? (
          <Group label="Staff" count={view.staff.length}>
            {view.staff.map(person)}
          </Group>
        ) : null}
        {moves.length ? (
          <Group label="Moves" count={moves.length}>
            {moves.map(move)}
          </Group>
        ) : null}
      </div>
    </>
  );
}
