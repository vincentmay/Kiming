import "./organizer.css";

import { useLocation, useNavigate } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";
import { useMemo } from "react";
import { type HostedEvent, organizerById } from "@bearing/domain/organizers";
import { useOrganizerEvents } from "~/data/organizers";
import { Back } from "~/parts/back";
import { Disc } from "~/parts/marks/disc";
import { Flag } from "~/parts/marks/flag";
import { Facts } from "~/parts/people/facts";
import { Figures } from "~/parts/people/figures";
import { Problem } from "~/ui/problem";
import { Segmented } from "~/ui/segmented";
import { CardSky } from "~/ui/sky/sky";
import { TopCard } from "~/ui/sky/top-card";
import { WaitingList } from "~/ui/waiting";
import { type Board, useBoard } from "~/view/board";
import { keepsResults } from "~/view/match";
import { usePrefs } from "~/viewer/prefs";
import { ByYear, EventRow, markOf } from "./events";
import { mostWins, MostWins } from "./most-wins";
import { isoDay } from "@bearing/domain/days";

/** A way into an event is no title: whoever comes through a qualifier has won nothing yet. */
const isQualifier = (e: HostedEvent) => /\bqualif|\b(open|closed)\s+q\w*\b/i.test(e.name);

export function OrganizerPage({ organizerId }: { organizerId: string }) {
  const own = useBoard();
  const org = organizerById(organizerId);
  const { events: hosted, atlas, loading } = useOrganizerEvents(own.atlas, organizerId);
  const { scores } = usePrefs();
  // Who won is a result like any other: not said where the viewer has results hidden.
  const events = useMemo(
    () =>
      hosted.map((e) =>
        scores === "all" ||
        (scores === "followed" &&
          (atlas.world.follows.some((f) => f.kind === "tournament" && f.id === e.id) ||
            keepsResults(atlas.matchesOf(e.id))))
          ? { ...e, winners: undefined }
          : e,
      ),
    [hosted, scores, atlas],
  );
  const board: Board = { ...own, atlas };
  // The game picked is kept in the address: back from one of its events, it is still picked.
  const navigate = useNavigate();
  const picked = useLocation({ select: (l) => (l.search as { game?: string }).game });
  const game = picked && events.some((e) => e.discipline === picked) ? picked : "all";
  const setGame = (next: string) =>
    void navigate({
      to: ".",
      search: { game: next === "all" ? undefined : next } as never,
      replace: true,
      resetScroll: false,
    });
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
  const day = isoDay(own.now);
  const now = listed.filter((e) => e.end >= day).reverse();
  const past = listed.filter((e) => e.end < day);
  const mixed = game === "all" && games.length > 1;
  const decided = listed.filter((e) => !isQualifier(e));
  const top = mostWins(decided, atlas);
  const place = [org.city, org.country].filter(Boolean).join(", ");
  // The archive begins somewhere: the figures say from when they count.
  const since = events.map((e) => e.start.slice(0, 4)).sort()[0];
  const figs = events.length
    ? [{ value: events.length.toLocaleString("en"), label: `Events since ${since}` }]
    : [];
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
              <Facts
                facts={[
                  games.length > 0 && {
                    label: games.length > 1 ? "Games" : "Game",
                    value: games.map((x) => atlas.discipline(x).name).join(", "),
                  },
                  !!place && {
                    label: "Based in",
                    value: (
                      <>
                        <Flag country={org.country} />
                        {place}
                      </>
                    ),
                  },
                  !!org.founded && { label: "Founded", value: String(org.founded) },
                  !!org.parent && { label: "Part of", value: org.parent },
                ]}
              />
            </div>
            <Figures figs={figs} />
            {org.site ? (
              <div className="bx-eh-acts">
                <a
                  href={org.site}
                  target="_blank"
                  rel="noreferrer"
                  className="bx-btn"
                  data-k="quiet"
                >
                  {new URL(org.site).hostname.replace(/^www\./, "")}
                  <ArrowUpRight size={16} aria-hidden />
                </a>
              </div>
            ) : null}
          </div>
        </div>
      </TopCard>

      <div className={top.length ? "bx-cols2 bx-hz-cols" : "bx-hz-cols"}>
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
                  <EventRow key={e.id} e={e} board={board} games={mixed} />
                ))}
              </div>
            </>
          ) : null}
          {past.length ? (
            <ByYear events={past} board={board} games={mixed} />
          ) : loading ? (
            <WaitingList />
          ) : !now.length ? (
            <p className="bx-hz-none">No events of {org.name} yet.</p>
          ) : null}
        </div>
        {top.length ? (
          <div>
            <MostWins
              top={top}
              events={decided}
              main={decided.length < listed.length}
              atlas={atlas}
            />
          </div>
        ) : null}
      </div>
    </>
  );
}
