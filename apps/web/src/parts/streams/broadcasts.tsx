import { ArrowUpRight, Play } from "lucide-react";
import { type ReactNode, useState } from "react";
import {
  type Broadcast,
  languageName,
  languageOf,
  type Match,
  PLATFORM_NAME,
  type Recording,
  streamsOf,
  vodsOf,
} from "@bearing/domain";
import { Meta } from "~/ui/facts";
import { ShowAll } from "~/ui/show-all";
import { setPrefs, usePrefs } from "~/viewer/prefs";
import { PlatformMark } from "./platform-mark";
import { intoVideo, usePlaying, watch, type Watching } from "./playing";
import { languagesIn, mainOf, pageWidth, playable, viewerLanguage } from "./stream";

// ---- Every broadcast, every recording ----

/** A row: the platform's mark, two lines, and what tapping does on the right. */
function Row({
  item,
  name,
  line,
  width,
  onWatch,
  current,
}: {
  item: Broadcast | Recording;
  name: ReactNode;
  line?: string;
  width: number;
  onWatch: () => void;
  current: boolean;
}) {
  // No width: nothing is on yet, and the channel's own page is where it will be.
  const inPage = !!width && !!playable(item, width);
  const inside = (
    <>
      <span className="bx-w-mark">
        <PlatformMark platform={item.platform} size={17} />
      </span>
      <span className="bx-w-t">
        <b>{name}</b>
        {line ? (
          <small>
            <Meta facts={[line]} />
          </small>
        ) : null}
      </span>
      {/* What a tap does, in a word: play it here, or open the platform's own site. */}
      <span className="bx-w-go" data-on={current ? "" : undefined}>
        {inPage ? (
          <>
            <Play size={12} data-fill="" aria-hidden />
            {current ? "Playing" : "Play"}
          </>
        ) : (
          <>
            Open
            <ArrowUpRight size={15} aria-hidden />
          </>
        )}
      </span>
    </>
  );
  return inPage ? (
    <button type="button" className="bx-w-row" aria-pressed={current} onClick={onWatch}>
      {inside}
    </button>
  ) : (
    <a className="bx-w-row" href={item.url} target="_blank" rel="noreferrer">
      {inside}
    </a>
  );
}

const nameOf = (lang: string | undefined) => (lang ? (languageName(lang) ?? lang) : "Other");

const joined = (...parts: (string | undefined | false)[]) => parts.filter(Boolean).join(" · ");

/** Rows shown before "Show all": the list leads with what matters and does not become a wall. */
const FIRST = 4;

/**
 * Every broadcast of a match while it is to come or under way, grouped by language, the
 * organiser's own first; once it is over, the recordings of its games, in the language the
 * viewer picks, each from where its game begins. A broadcast whose address still shows the
 * match (one YouTube video, a chess game's page) is offered as well. Nothing for a match with
 * none of these.
 *
 * A match kept back from the viewer (`veiled`) shows only its first game's recordings, so that
 * how many games it went to stays unsaid. Recordings are never named by their titles or shown
 * by their pictures, which may give the result away; none are fetched.
 *
 * `wrap` puts it in the page's own block (its small line, its panel), only where there is
 * something to show. What is played appears under the top of the page (`MatchPlayer`).
 */
export function Broadcasts({
  match,
  led = false,
  early = false,
  wrap = (children) => children,
}: {
  match: Match;
  /** The page offers the main one already (`MainWatch`): only the others are listed. */
  led?: boolean;
  /** Nothing is on yet: the channels are where it will be, not something to play. */
  early?: boolean;
  /** `others`: the main broadcast is not among them. */
  wrap?: (children: ReactNode, others: boolean) => ReactNode;
}) {
  const prefer = viewerLanguage();
  const width = early ? 0 : pageWidth();
  const [open, setOpen] = useState(false);
  // Chosen once, the language holds for the recordings of every match.
  const { spoken: picked } = usePrefs();
  const now = usePlaying();
  const watching = now?.matchId === match.id ? now : null;
  const over = match.status === "finished";
  const main = led ? mainOf(match, prefer) : undefined;
  const streams = streamsOf(match).filter((b) => b.url !== main);
  // Over: the recordings of each game, or of the first only where the match is kept back.
  const games: { label: string; vods: Recording[] }[] = match.veiled
    ? match.replay?.length
      ? [{ label: "From the start", vods: match.replay }]
      : []
    : match.games.map((g, i) => ({ label: g.label || `Game ${i + 1}`, vods: g.vods ?? [] }));
  const kept = games.filter((g) => g.vods.length);
  // One recording, the one the page plays already, is not a list.
  const recorded = led && kept.length === 1 ? [] : kept;
  const whole = over
    ? streams.filter((b) => b.replay && !recorded.some((g) => g.vods.some((v) => v.url === b.url)))
    : [];
  const live = over ? [] : streams;
  if (!recorded.length && !whole.length && !live.length) return null;

  // The one playing, tapped again, stops.
  const play = (next: Watching) => watch(watching?.item.url === next.item.url ? null : next);
  let body: ReactNode;
  if (over) {
    const langs = languagesIn(
      recorded.flatMap((g) => g.vods.map((v) => v.language)),
      prefer,
    );
    const lang = picked && langs.includes(picked) ? picked : langs[0];
    body = (
      <>
        {langs.length > 1 ? (
          <div className="bx-w-langs" role="radiogroup" aria-label="Language">
            {langs.map((l) => (
              <button
                key={l}
                type="button"
                role="radio"
                aria-checked={l === lang}
                className="bx-w-lang"
                onClick={() => setPrefs({ spoken: l })}
              >
                {nameOf(l)}
              </button>
            ))}
          </div>
        ) : null}
        {recorded.map((g) => {
          const ordered = vodsOf(g, prefer);
          const vod = ordered.find((v) => (languageOf(v.language) ?? "") === lang) ?? ordered[0]!;
          return (
            <Row
              key={g.label}
              item={vod}
              name={g.label}
              line={joined(
                PLATFORM_NAME[vod.platform],
                vod.startSeconds !== undefined && `starts ${intoVideo(vod.startSeconds)} in`,
              )}
              width={width}
              current={watching?.item.url === vod.url}
              onWatch={() =>
                play({
                  item: vod,
                  title: joined(g.label, vod.language && nameOf(languageOf(vod.language))),
                  matchId: match.id,
                })
              }
            />
          );
        })}
        {whole.map((b) => (
          <Row
            key={b.url}
            item={b}
            name={b.platform === "lichess" ? "The game on Lichess" : "Full broadcast"}
            line={
              b.platform === "lichess"
                ? "Every move, replayed"
                : joined(PLATFORM_NAME[b.platform], b.language && nameOf(languageOf(b.language)))
            }
            width={width}
            current={watching?.item.url === b.url}
            onWatch={() => play({ item: b, title: b.label, matchId: match.id })}
          />
        ))}
      </>
    );
  } else {
    const langs = languagesIn(
      live.map((b) => b.language),
      prefer,
    );
    const rows = langs.flatMap((l) =>
      live
        .filter((b) => (languageOf(b.language) ?? "") === l)
        .map((b, i) => ({ b, l, head: i === 0 && langs.length > 1 })),
    );
    const list = open ? rows : rows.slice(0, FIRST);
    body = (
      <>
        {list.map(({ b, l, head }) => (
          <div key={b.url} className="bx-w-item">
            {head ? <div className="bx-w-group">{nameOf(l || undefined)}</div> : null}
            <Row
              item={b}
              name={b.label}
              line={joined(
                PLATFORM_NAME[b.platform] !== b.label && PLATFORM_NAME[b.platform],
                // One language needs no heading over it: it is said with the channel.
                langs.length === 1 && l && nameOf(l),
                b.main ? "Main broadcast" : b.official && "Official",
              )}
              width={width}
              current={watching?.item.url === b.url}
              onWatch={() => play({ item: b, title: b.label, matchId: match.id })}
            />
          </div>
        ))}
        {rows.length > FIRST ? (
          <ShowAll open={open} onChange={setOpen} count={rows.length} what="broadcasts" />
        ) : null}
      </>
    );
  }

  return wrap(<div className="bx-w">{body}</div>, !over && !!main);
}
