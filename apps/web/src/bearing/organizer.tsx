import "./pages-event.css";
import "./pages-people.css";
import "./pages-org.css";
import "./pages-organizer.css";
import { type Atlas, countryName, dateRange, money } from "@bearing/domain";
import { type HostedEvent, type Organizer, organizerById } from "@bearing/domain/organizers";
import { Building2, CalendarDays, ExternalLink, Globe, Trophy } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { useOrganizerEvents } from "../lib/organizers";
import { type Board, useBoard } from "./board";
import { Back, Go } from "./links";
import { sideOf, standIn } from "./model";
import { More } from "./roster";
import { CardSky } from "./sky";
import { Figures } from "./team";
import { Disc, EventFace, Flag, Ping, Problem, Segmented, TopCard, Waiting } from "./ui";

/** Years open at first; the rest behind "All". */
const YEARS = 3;

/** Today, as the events write their days. */
function today(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

/** The organiser's own mark: the one its namesake series carries, else its letters. */
function markOf(org: Organizer, events: HostedEvent[]) {
  const image = org.markSeries
    ? events.find((e) => e.image && e.series?.toLowerCase() === org.markSeries!.toLowerCase())
        ?.image
    : undefined;
  const short = org.name
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 3)
    .toUpperCase();
  return standIn({
    name: org.name,
    short: org.name.length <= 4 ? org.name.toUpperCase() : short,
    image,
    person: false,
  });
}

/** Who won an event, as the row shows it: the mark and name of the first winner. */
function Winner({ atlas, ids }: { atlas: Atlas; ids: string[] }) {
  const id = ids[0]!;
  const known = atlas.competitor(id);
  if (!known) return null;
  const side = sideOf(atlas, id);
  return (
    <span className="bx-hz-win">
      <Trophy size={14} aria-hidden />
      <Disc side={side} size={22} />
      <b>{side.name}</b>
    </span>
  );
}

/** One event in the organiser's list: its mark, name, days, tier, and who won it or its state. */
function EventRow({ e, board }: { e: HostedEvent; board: Board }) {
  const { atlas, now } = board;
  const day = today(now);
  const live = e.start <= day && day <= e.end;
  const soon = e.start > day;
  const place = [e.city, e.country && countryName(e.country)].filter(Boolean).join(", ");
  return (
    <Go to={{ kind: "tournament", id: e.id }} className="bx-pp-li bx-hz-ev">
      <EventFace image={e.image} game={e.discipline} size={34} />
      <span className="bx-hz-evt">
        <b>{e.name}</b>
        <span className="bx-pp-evd">
          <span>{dateRange(e.start, e.end)}</span>
          {place ? (
            <span className="bx-hz-where">
              <Flag country={e.country} />
              {place}
            </span>
          ) : null}
          <em data-t={e.tier}>{e.tier}-tier</em>
        </span>
      </span>
      <span className="bx-hz-out">
        {live ? (
          <span className="bx-hz-live">
            <Ping />
            Live
          </span>
        ) : soon ? (
          <small>Upcoming</small>
        ) : e.winners?.length ? (
          <Winner atlas={atlas} ids={e.winners} />
        ) : null}
        {e.prize ? <small>{money(e.prize.amount, e.prize.currency)}</small> : null}
      </span>
    </Go>
  );
}

/** The teams and players who won the most of the organiser's events. */
function MostWins({ events, atlas }: { events: HostedEvent[]; atlas: Atlas }) {
  const top = useMemo(() => {
    const wins = new Map<string, number>();
    for (const e of events)
      for (const w of e.winners ?? []) if (atlas.competitor(w)) wins.set(w, (wins.get(w) ?? 0) + 1);
    return [...wins.entries()]
      .filter(([, n]) => n > 1)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8);
  }, [events, atlas]);
  if (!top.length) return null;
  return (
    <>
      <h2 className="bx-h2">
        Most titles
        <small>{events.filter((e) => e.winners?.length).length} events decided</small>
      </h2>
      <div className="bx-hz-champs">
        {top.map(([id, n]) => {
          const side = sideOf(atlas, id);
          const c = atlas.competitor(id)!;
          return (
            <Go
              key={id}
              to={{ kind: c.kind === "team" ? "team" : "player", id }}
              className="bx-hz-champ"
            >
              <Disc side={side} size={40} />
              <span>
                <b>{side.name}</b>
                <small>{atlas.discipline(c.discipline).short}</small>
              </span>
              <span className="bx-hz-n">
                <b>{n}</b>
                <small>titles</small>
              </span>
            </Go>
          );
        })}
      </div>
    </>
  );
}

/** The organiser's facts, each on a line: where it is, since when, who owns it, its site. */
function Facts({ org }: { org: Organizer }) {
  const lines: { key: string; icon: ReactNode; title: ReactNode; sub: string; href?: string }[] =
    [];
  const place = [org.city, org.country].filter(Boolean).join(", ");
  if (place)
    lines.push({
      key: "where",
      icon: <Flag country={org.country} keep />,
      title: place,
      sub: "Based in",
    });
  if (org.founded)
    lines.push({
      key: "since",
      icon: <CalendarDays size={15} aria-hidden />,
      title: String(org.founded),
      sub: "Founded",
    });
  if (org.parent)
    lines.push({
      key: "parent",
      icon: <Building2 size={15} aria-hidden />,
      title: org.parent,
      sub: "Part of",
    });
  if (org.site)
    lines.push({
      key: "site",
      icon: <Globe size={15} aria-hidden />,
      title: new URL(org.site).hostname.replace(/^www\./, ""),
      sub: "Website",
      href: org.site,
    });
  if (!lines.length) return null;
  return (
    <div className="bx-panel bx-hz-facts">
      {lines.map((l) => {
        const body = (
          <>
            <span className="bx-e-ico">{l.icon}</span>
            <div>
              <b>{l.title}</b>
              <span>{l.sub}</span>
            </div>
            {l.href ? <ExternalLink size={14} aria-hidden className="bx-hz-out-i" /> : <span />}
          </>
        );
        return l.href ? (
          <a key={l.key} href={l.href} target="_blank" rel="noreferrer" className="bx-e-li">
            {body}
          </a>
        ) : (
          <div key={l.key} className="bx-e-li">
            {body}
          </div>
        );
      })}
    </div>
  );
}

/** The events year by year, the latest first; the first few years open. */
function ByYear({ events, board }: { events: HostedEvent[]; board: Board }) {
  const [all, setAll] = useState(false);
  const years = useMemo(() => {
    const by = new Map<string, HostedEvent[]>();
    for (const e of events) {
      const y = e.start.slice(0, 4);
      by.set(y, [...(by.get(y) ?? []), e]);
    }
    return [...by.entries()];
  }, [events]);
  const shown = all ? years : years.slice(0, YEARS);
  return (
    <>
      {shown.map(([year, list], i) => (
        <section key={year}>
          <h2 className="bx-h2">
            {year}
            <small>
              {list.length} {list.length === 1 ? "event" : "events"}
            </small>
            {i === 0 && years.length > YEARS ? (
              <More open={all} count={years.length} onClick={() => setAll(!all)} />
            ) : null}
          </h2>
          <div className="bx-panel bx-hz-evs">
            {list.map((e) => (
              <EventRow key={e.id} e={e} board={board} />
            ))}
          </div>
        </section>
      ))}
    </>
  );
}

export function OrganizerPage({ organizerId }: { organizerId: string }) {
  const own = useBoard();
  const org = organizerById(organizerId);
  const { events, atlas, loading } = useOrganizerEvents(own.atlas, organizerId);
  const board: Board = { ...own, atlas };
  const [game, setGame] = useState("all");
  if (!org)
    return (
      <>
        <Back />
        <Problem title="This organiser could not be found.">
          It may have been removed, or the link is wrong.
        </Problem>
      </>
    );
  const games = [...new Set(events.map((e) => e.discipline))];
  const listed = game === "all" ? events : events.filter((e) => e.discipline === game);
  const day = today(own.now);
  const now = listed.filter((e) => e.end >= day).reverse();
  const past = listed.filter((e) => e.end < day);
  const usd = events.filter((e) => e.prize?.currency === "USD");
  const prize = usd.reduce((n, e) => n + e.prize!.amount, 0);
  const first = events.at(-1)?.start.slice(0, 4);
  const figs = [
    ...(events.length ? [{ value: events.length.toLocaleString("en"), label: "Events" }] : []),
    ...(prize ? [{ value: money(prize, "USD"), label: "Prize money" }] : []),
    ...(first ? [{ value: first, label: "First event" }] : []),
  ];
  return (
    <>
      <Back />
      <TopCard className="bx-stage" data-live={now.some((e) => e.start <= day) ? "" : undefined}>
        <CardSky />
        <div className="bx-ent-in">
          <div className="bx-eh">
            <span className="bx-pp-mark">
              <Disc side={markOf(org, events)} size={84} />
            </span>
            <div>
              <h1>{org.name}</h1>
              <p>
                {games.length
                  ? games.map((g) => atlas.discipline(g).name).join(", ")
                  : (org.full ?? "Organiser")}
              </p>
            </div>
            <Figures figs={figs} />
          </div>
        </div>
      </TopCard>

      <div className="bx-cols2 bx-hz-cols">
        <div>
          {games.length > 1 ? (
            <div className="bx-hz-games">
              <Segmented
                label="Game"
                value={game}
                onChange={setGame}
                options={[
                  { value: "all", label: "All" },
                  ...games.map((g) => ({ value: g, label: atlas.discipline(g).short })),
                ]}
              />
            </div>
          ) : null}
          {now.length ? (
            <>
              <h2 className="bx-h2">{now.some((e) => e.start <= day) ? "Now and next" : "Next"}</h2>
              <div className="bx-panel bx-hz-evs">
                {now.map((e) => (
                  <EventRow key={e.id} e={e} board={board} />
                ))}
              </div>
            </>
          ) : null}
          {past.length ? (
            <ByYear events={past} board={board} />
          ) : loading ? (
            <Waiting inner at="events" />
          ) : !now.length ? (
            <p className="bx-hz-none">No events of {org.name} yet.</p>
          ) : null}
        </div>
        <div>
          <Facts org={org} />
          <MostWins events={listed} atlas={atlas} />
        </div>
      </div>
    </>
  );
}
