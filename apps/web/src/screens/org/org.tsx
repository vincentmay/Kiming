import "./org.css";

import { Star } from "lucide-react";
import { useMemo } from "react";
import type { Follow, Match, Team } from "@bearing/domain";
import { useRatingsOf } from "~/data/ratings";
import { useAtlas } from "~/data/world/atlas";
import { Back } from "~/parts/back";
import { CompareLink } from "~/parts/compare-link";
import { Disc } from "~/parts/marks/disc";
import { NowStrip } from "~/parts/people/now-strip";
import { MatchRow } from "~/parts/rows/match-row";
import { useFold } from "~/ui/kept";
import { More } from "~/ui/more";
import { Problem } from "~/ui/problem";
import { CardSky, light } from "~/ui/sky/sky";
import { TopCard } from "~/ui/sky/top-card";
import { Waiting, WaitingList } from "~/ui/waiting";
import { type Board, useBoard } from "~/view/board";
import { mayPlay } from "~/view/live";
import { type Org, orgSide, signedTo, useOrgWorld } from "~/view/orgs";
import { useToggleFollow } from "~/viewer/account/follows";
import { useVisit } from "~/viewer/visit";
import { CupCard, useCups } from "./cup-card";
import { LineUps } from "./players";
import { TeamCard } from "./team-card";

/**
 * Follow the organisation: every one of its teams, in every game. A follow of the organisation
 * itself reaches only teams that point to it, and most do not, so the teams are followed one by
 * one; an earlier follow of the organisation counts and is let go with them.
 */
function OrgFollow({ org, teams }: { org: Org; teams: Team[] }) {
  const atlas = useAtlas();
  const toggle = useToggleFollow();
  const follows = atlas.world.follows;
  const has = (f: Follow) => follows.some((x) => x.kind === f.kind && x.id === f.id);
  const whole: Follow = { kind: "organization", id: org.id };
  const each: Follow[] = teams.map((t) => ({ kind: "team", id: t.id }));
  const on = has(whole) || (each.length > 0 && each.every(has));
  if (!each.length && !has(whole)) return null;
  return (
    <button
      type="button"
      className="bx-btn bx-pp-follow"
      data-k="quiet"
      aria-pressed={on}
      aria-label={on ? `Stop following ${org.name}` : `Follow ${org.name} in every game`}
      onClick={() => {
        if (on) for (const f of [whole, ...each].filter(has)) toggle(f);
        else for (const f of each.filter((f) => !has(f))) toggle(f);
      }}
    >
      <Star size={17} aria-hidden />
      <span className="bx-pp-fl">{on ? "Following" : "Follow"}</span>
    </button>
  );
}

export function OrgPage({ orgId }: { orgId: string }) {
  const own = useBoard();
  const { atlas, org, teams, loading } = useOrgWorld(own.atlas, orgId);
  const board: Board = { ...own, atlas };
  const { ratings, places } = useRatingsOf(useMemo(() => teams.map((t) => t.id), [teams]));
  const cups = useCups(board, org);
  const [all, setAll] = useFold("results");
  useVisit("organization", orgId, !!org);
  if (!org) {
    if (loading || own.loading) return <Waiting inner at="org" />;
    return (
      <>
        <Back />
        <Problem title="This organisation could not be found.">
          It may have been removed, or the link is wrong.
        </Problem>
      </>
    );
  }
  const side = orgSide(atlas, org, teams);
  const matches = teams.flatMap((t) => atlas.matchesFor(t.id));
  const byTime = (x: Match, y: Match) => x.scheduledAt.localeCompare(y.scheduledAt);
  const live = matches.filter((m) => m.status === "live").sort(byTime);
  // Two of each team, so that one league's fixtures do not fill the list.
  const count = new Map<string, number>();
  const coming = matches.filter((m) => m.status === "scheduled").sort(byTime);
  // Where the viewer hides who came through, a match one of the teams may be in now.
  const open = teams
    .map((t) => ({ team: t.id, match: mayPlay(atlas, t.id) }))
    .find((x) => x.match?.status === "live");
  const front = live[0] ?? open?.match ?? coming[0];
  const next = coming
    .filter((m) => m.id !== front?.id)
    .filter((m) => {
      const team = m.sides.find((s) => teams.some((t) => t.id === s.competitorId))?.competitorId;
      const n = (count.get(team ?? "") ?? 0) + 1;
      count.set(team ?? "", n);
      return n <= 2;
    });
  const done = matches
    .filter((m) => m.status === "finished")
    .sort(byTime)
    .reverse();
  const subject =
    front?.sides.find((s) => teams.some((t) => t.id === s.competitorId))?.competitorId ??
    (front === open?.match ? open?.team : undefined);
  const shownOnTop = subject ? front?.id : undefined;
  const games = [...new Set(teams.map((t) => atlas.discipline(t.discipline).name))];
  if (signedTo(atlas, org).length && !games.includes(atlas.discipline("chess").name))
    games.push(atlas.discipline("chess").name);
  return (
    <>
      <Back />
      <TopCard className="bx-stage" data-live={live.length ? "" : undefined}>
        <CardSky />
        <div className="bx-ent-in">
          <div className="bx-eh">
            <span className="bx-pp-mark" {...light(side.color, 620, 1)}>
              <Disc side={side} size={84} />
            </span>
            <div>
              <h1>{org.name}</h1>
              <p>{games.length ? games.join(", ") : "Organisation"}</p>
            </div>
            <div className="bx-eh-acts">
              <OrgFollow org={org} teams={teams} />
              <CompareLink a={org.id} org />
            </div>
          </div>
          {front && subject ? (
            <NowStrip match={front} board={board} subject={subject} game />
          ) : null}
        </div>
      </TopCard>

      {teams.length ? (
        <>
          <h2 className="bx-h2">{teams.length === 1 ? "Team" : "Teams"}</h2>
          <div className="bx-og-teams">
            {teams.map((t) => (
              <TeamCard
                key={t.id}
                team={t}
                board={board}
                // A result kept back hides the rating, not the place, as on the team's page.
                at={ratings.get(t.id)?.rank ?? places.get(t.id)}
              />
            ))}
          </div>
        </>
      ) : loading ? (
        <WaitingList count={2} />
      ) : null}

      <div className="bx-cols2">
        <div>
          {/* The match on the top card is not listed again under it. */}
          {[...live, ...next].some((m) => m.id !== shownOnTop) ? (
            <>
              <h2 className="bx-h2">
                {live.some((m) => m.id !== shownOnTop) ? "On now and next" : "Next"}
              </h2>
              <div className="bx-rows">
                {[...live, ...next]
                  .filter((m) => m.id !== shownOnTop)
                  .slice(0, 6)
                  .map((m) => (
                    <MatchRow
                      key={m.id}
                      match={m}
                      board={board}
                      day
                      mark={false}
                      subject={
                        m.sides.find((x) => teams.some((t) => t.id === x.competitorId))
                          ?.competitorId ?? undefined
                      }
                    />
                  ))}
              </div>
            </>
          ) : null}
          {done.length ? (
            <>
              <h2 className="bx-h2">
                Results
                {done.length > 6 ? (
                  <More open={all} count={done.length} onClick={() => setAll(!all)} />
                ) : null}
              </h2>
              <div className="bx-rows">
                {(all ? done : done.slice(0, 6)).map((m) => (
                  <MatchRow
                    key={m.id}
                    match={m}
                    board={board}
                    day
                    mark={false}
                    subject={
                      m.sides.find((x) => teams.some((t) => t.id === x.competitorId))
                        ?.competitorId ?? undefined
                    }
                  />
                ))}
              </div>
            </>
          ) : null}
        </div>
        <div>
          <LineUps board={board} teams={teams} org={org} />
          {cups.map((c) => (
            <CupCard key={c.season} cup={c} board={board} />
          ))}
        </div>
      </div>
    </>
  );
}
