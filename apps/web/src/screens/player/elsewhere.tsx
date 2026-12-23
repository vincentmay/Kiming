import { ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";
import { inkFor, signatureOf } from "@bearing/domain";
import { countryOfFederation } from "@bearing/domain/lichess";
import { useFidePlayer, useFideTop } from "~/data/fide";
import { shownName, usePerson, usePlayerHistory } from "~/data/history";
import { Back } from "~/parts/back";
import { CompareLink } from "~/parts/compare-link";
import { FollowButton } from "~/parts/follow/button";
import { Go } from "~/parts/go";
import { countryFact, Facts } from "~/parts/people/facts";
import { Figures } from "~/parts/people/figures";
import { ChessIdle } from "~/parts/ratings/marks";
import { Problem } from "~/ui/problem";
import { CardSky } from "~/ui/sky/sky";
import { TopCard } from "~/ui/sky/top-card";
import { Waiting } from "~/ui/waiting";
import { standIn } from "~/view/side";
import { useVisit } from "~/viewer/visit";
import { ChessHistory } from "./chess-history";
import { ChessRatings } from "./chess-ratings";
import { Face, lifeFacts, PersonLinks } from "./facts";

/**
 * A chess player who is in no event Bearing has: who they are, from FIDE's list of rated
 * players, with their picture from Wikidata where FIDE's list has none. Their games appear here
 * once they sit down at an event Bearing follows.
 */
/** Whether a picture came: one that did not is not credited to anybody. */
export function useShown(url: string | undefined): boolean {
  const [shown, setShown] = useState<string>();
  useEffect(() => {
    if (!url) return;
    const image = new Image();
    image.onload = () => setShown(url);
    image.src = url;
    return () => {
      image.onload = null;
    };
  }, [url]);
  return !!url && shown === url;
}

export function Listed({ id }: { id: string }) {
  const { player, waiting } = useFidePlayer(id);
  const place = useFideTop(true)?.standard.find((p) => p.id === id)?.rank;
  const shown = useShown(player?.imageLarge ?? player?.image);
  const history = usePlayerHistory(id);
  const person = usePerson(id);
  if (!player) {
    // FIDE's list does not have them (or could not be asked); the archive or Wikidata may.
    if (!waiting && (history.state !== "none" || person.state !== "none"))
      return <ArchiveOnly id={id} />;
    return (
      <>
        <Back />
        {waiting ? null : (
          <Problem title="This player could not be found.">
            It may have been removed, or the link is wrong.
          </Problem>
        )}
      </>
    );
  }
  const card = person.card;
  // The same id, and so the same colour, as once they play at an event Kiming follows.
  const pair = signatureOf({ id, country: player.country });
  const lichess = player.imageLarge ?? player.image;
  const credit = lichess ? player.credit : card?.credit;
  return (
    <>
      <Back />
      <TopCard className="bx-stage">
        <CardSky />
        <div className="bx-ent-in">
          <div className="bx-eh">
            <Face
              side={{
                ...standIn({
                  name: player.name,
                  image: lichess ?? person.picture,
                  person: true,
                }),
                color: pair.primary,
                ink: inkFor(pair.primary),
                own: pair.primary,
                mono: pair.primary,
              }}
              second={pair.secondary}
            />
            <div>
              <h1>{player.family}</h1>
              <p className="bx-pp-real">
                {player.title ? <span className="bx-pp-badge">{player.title}</span> : null}
                {player.name}
              </p>
              <Facts
                facts={[
                  { label: "Game", value: "Chess" },
                  countryFact(player.country),
                  ...lifeFacts(card, player.born),
                ]}
              />
              <ChessIdle pid={id} />
            </div>
            <Figures
              figs={[
                // The three lists side by side are the card below.
                ...player.ratings
                  .slice(0, 1)
                  .map((r) => ({ value: r.value, label: `FIDE ${r.label.toLowerCase()} rating` })),
                ...(place
                  ? [
                      {
                        value: `#${place}`,
                        label: "FIDE classical ranking",
                        to: { discipline: "chess", at: id },
                      },
                    ]
                  : []),
              ]}
            />
            <div className="bx-eh-acts">
              <FollowButton follow={{ kind: "player", id }} name={player.name} />
              <CompareLink a={id} />
            </div>
          </div>
        </div>
      </TopCard>
      <ChessRatings id={id} now={Date.now()} />
      {history.state === "none" ? (
        <p className="bx-quiet">
          {card?.died
            ? `No games of ${player.family} are on record, in Lumbra's Gigabase of over-the-board games or in the Lichess broadcasts.`
            : `${player.family} is not playing in an event Kiming has at the moment. Their games appear here as soon as they are.`}
        </p>
      ) : (
        <ChessHistory pid={id} name={player.name} />
      )}
      {card ? <PersonLinks card={card} credit={lichess ? undefined : credit} /> : null}
      <p className="bx-pp-src">
        <a href={`https://lichess.org/fide/${id.slice(5)}`} target="_blank" rel="noreferrer">
          FIDE, by way of Lichess
        </a>
        {lichess && shown && player.credit ? <span>Picture: {player.credit}</span> : null}
      </p>
    </>
  );
}

/**
 * A chess player Kiming knows only from the archive of games (Lumbra's Gigabase and the
 * broadcasts), or from Wikidata: who
 * they are, their picture and years where Wikidata has them, their numbers, and the games. A
 * player without a FIDE id is known by name alone, and says so. A great player of the past whose
 * games are not in the archive yet has a page of their own all the same, and it says that.
 */
export function ArchiveOnly({ id }: { id: string }) {
  const history = usePlayerHistory(id);
  const person = usePerson(id);
  const card = person.card;
  const games = history.state !== "none" && history.state !== "failed";
  useVisit("player", id, history.state === "ready" || !!card);
  if (!games && person.state === "waiting") return <Waiting inner at="player" />;
  if (!games && !card)
    return (
      <>
        <Back />
        <Problem
          title={
            history.state === "none"
              ? "This player could not be found."
              : "This could not be loaded."
          }
        >
          {history.state === "none"
            ? "They may have been removed, or the link is wrong."
            : "The archive did not answer. It may be a moment away."}
        </Problem>
      </>
    );
  const who = history.player;
  if (games && !who) return <Waiting inner at="player" />;
  const shown = who ? shownName(who.name) : undefined;
  const name = card?.name ?? shown!.name;
  const family = card?.family ?? shown?.family ?? name.split(" ").at(-1)!;
  const country = who?.fed ? countryOfFederation(who.fed) : (card?.country ?? "");
  const title = who?.title ?? card?.title;
  const pair = signatureOf({ id, country });
  const stats = history.stats;
  return (
    <>
      <Back />
      <TopCard className="bx-stage">
        <CardSky />
        <div className="bx-ent-in">
          <div className="bx-eh">
            <Face
              side={{
                ...standIn({ name, image: person.picture, person: true }),
                color: pair.primary,
                ink: inkFor(pair.primary),
                own: pair.primary,
                mono: pair.primary,
              }}
              second={pair.secondary}
            />
            <div>
              <h1>{family}</h1>
              <p className="bx-pp-real">
                {title ? <span className="bx-pp-badge">{title}</span> : null}
                {name}
              </p>
              <Facts
                facts={[
                  { label: "Game", value: "Chess" },
                  countryFact(country),
                  ...lifeFacts(card),
                  // No FIDE id in any game: games under this name are put together only where
                  // the name is rare enough to be one person.
                  !!who?.unresolved && { label: "Known by", value: "Name only" },
                ]}
              />
              {who?.maybe ? (
                // A FIDE player carries exactly this name: likely the same person, never merged.
                <Go to={{ kind: "player", id: who.maybe }} className="bx-pp-team">
                  <b>{family}</b>
                  <span>with a FIDE id</span>
                  <ChevronRight size={15} aria-hidden />
                </Go>
              ) : null}
            </div>
            <Figures
              figs={[
                ...(history.count ? [{ value: history.count, label: "Games on record" }] : []),
                ...(stats?.peak ? [{ value: stats.peak[0], label: "Peak classical Elo" }] : []),
              ]}
            />
            {who?.fide ? (
              <div className="bx-eh-acts">
                <FollowButton follow={{ kind: "player", id }} name={name} />
              </div>
            ) : null}
          </div>
        </div>
      </TopCard>
      {games && who ? (
        <ChessHistory pid={id} name={who.name} />
      ) : (
        <section className="bx-hx" aria-label="Games on record">
          <h2 className="bx-h2">Games on record</h2>
          <div className="bx-panel bx-hx-none">
            <b>No games on record</b>
            <span>
              Kiming's archive holds the over-the-board games of Lumbra's Gigabase, from the
              nineteenth century on, and the Lichess broadcasts since 2020. Neither has a game that
              is surely {family}'s.
            </span>
          </div>
        </section>
      )}
      {card ? <PersonLinks card={card} credit={person.picture ? card.credit : undefined} /> : null}
    </>
  );
}
