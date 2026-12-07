import { type Follow, tournamentStatus } from "@bearing/domain";
import { useRouter } from "@tanstack/react-router";
import { Check, ListOrdered, Plus, Search as SearchIcon, Star } from "lucide-react";
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ORGANIZERS, lettersOf } from "@bearing/domain/organizers";
import { useFideSearch } from "../lib/fide";
import { useRecents } from "../lib/recents";
import { notableOf, useFollow, useFound } from "../lib/world";
import { type Board, useBoard } from "./board";
import { standIn } from "./model";
import { GROUPS, type Target, defined, everything, fideSide, standing, target } from "./lists";
import { isRated } from "../lib/ratings";
import { KIMING_RATING, rankingTitle } from "./ranking";
import { Disc, type FactIn, GameIcon, Meta, fact, factsOf } from "./ui";

/** Where a followable thing's page is; whole games have none. */
function hrefOf(follow: Pick<Follow, "kind" | "id">): string | undefined {
  const id = encodeURIComponent(follow.id);
  if (follow.kind === "team") return `/team/${id}`;
  if (follow.kind === "player") return `/player/${id}`;
  if (follow.kind === "tournament") return `/tournament/${id}`;
  if (follow.kind === "organization") return `/org/${id}`;
  return undefined;
}

/**
 * A name as search compares it: small letters without accents, and the marks between the
 * parts of a handle ("G2.huNter-", "Marius89..") as spaces.
 */
export function fold(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** Whether two words are at most one edit apart: a letter more, less, other or swapped. */
function near(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (i === a.length || i === b.length) return Math.abs(a.length - b.length) <= 1;
  const swapped = a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
  return (
    swapped ||
    a.slice(i + 1) === b.slice(i + 1) ||
    a.slice(i + 1) === b.slice(i) ||
    a.slice(i) === b.slice(i + 1)
  );
}

/** How well a name answers what was typed, both folded: 0 best, 4 not at all. */
function rankOf(words: string, typed: string): number {
  if (!typed) return 4;
  if (words.startsWith(typed)) return 0;
  if (words.includes(` ${typed}`)) return 1;
  if (words.includes(typed) || words.replace(/ /g, "").includes(typed.replace(/ /g, ""))) return 2;
  // One slip of the finger, in a word long enough for that to be likely.
  if (typed.length >= 4 && !typed.includes(" "))
    for (const word of words.split(" ")) {
      if (near(word, typed) || near(word.slice(0, typed.length), typed)) return 3;
    }
  return 4;
}

/** The name with what was typed picked out in it. */
function Marked({ text, query }: { text: string; query: string }) {
  const at = query ? text.toLowerCase().indexOf(query) : -1;
  if (at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <mark>{text.slice(at, at + query.length)}</mark>
      {text.slice(at + query.length)}
    </>
  );
}

/**
 * Follow or stop, beside a result: a star for a team, a player or an event; for a game, in My
 * games or not, which is interest and not news, so a check and no star.
 */
function FollowChip({ follow, name }: { follow: Follow; name: string }) {
  const [on, toggle] = useFollow(follow);
  const game = follow.kind === "discipline";
  return (
    <button
      type="button"
      className="bx-fol"
      aria-pressed={on}
      aria-label={
        game
          ? on
            ? `Remove ${name} from My games`
            : `Add ${name} to My games`
          : on
            ? `Stop following ${name}`
            : `Follow ${name}`
      }
      onClick={toggle}
    >
      {game ? (
        on ? (
          <Check size={15} aria-hidden />
        ) : (
          <Plus size={15} aria-hidden />
        )
      ) : (
        <Star size={15} aria-hidden />
      )}
      <span>{game ? "My games" : on ? "Following" : "Follow"}</span>
    </button>
  );
}

interface Entry {
  key: string;
  href?: string;
  disc: ReactNode;
  name: string;
  line: FactIn[];
  follow?: Follow;
}

function entryOf(board: Board, item: Target): Entry {
  // A chess player is known by their whole name, and one of note by their years beside it.
  const player = item.follow.kind === "player" ? board.atlas.player(item.follow.id) : undefined;
  const chess = player?.discipline === "chess";
  const known = chess ? notableOf(item.follow.id) : undefined;
  const years = known?.died
    ? `${known.born ?? ""}–${known.died}`
    : known?.born
      ? `Born ${known.born}`
      : undefined;
  return {
    key: `${item.follow.kind}:${item.follow.id}`,
    href: hrefOf(item.follow),
    disc: item.disc,
    name: chess && player?.name ? player.name : item.name,
    line: [
      fact.tag(item.game),
      chess ? player?.title : undefined,
      // One with nothing on says when they lived rather than "Nothing is scheduled".
      years && !board.atlas.matchesFor(item.follow.id).length
        ? years
        : standing(board, item.follow),
    ],
    follow: item.follow,
  };
}

/**
 * Search, from anywhere: a team, a player or an event by name, with the star right there. With
 * nothing typed it offers what the viewer looked at last, what they follow, and what is on.
 * Arrow keys move, Enter opens, Escape closes. `page` sets it into the page instead of over it.
 */
export function Finder({ onClose, page = false }: { onClose?: () => void; page?: boolean }) {
  const board = useBoard();
  const { atlas } = board;
  const router = useRouter();
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const recents = useRecents();
  const fide = useFideSearch(query);
  // Teams, players and events of every year, found in the store by name: the screens have
  // only the last few weeks at hand.
  const found = useFound(atlas, query);

  const groups = useMemo(() => {
    const out: { label: string; entries: Entry[] }[] = [];
    if (q) {
      const wide = { ...board, atlas: found };
      // A name that starts with what was typed comes before one with a word that does, then
      // one that only contains it, then one a letter away from it (a typo, a missing accent).
      // A chess player of note is matched by every name they go by ("bobby fischer",
      // "michail tal"), and among equals the better known comes first.
      const typed = fold(q);
      const hits = everything(found)
        .map((x) => {
          const known = x.follow.kind === "player" ? notableOf(x.follow.id) : undefined;
          const rank = Math.min(
            rankOf(fold(x.words), typed),
            ...(known?.aka ?? []).map((name) => rankOf(fold(name), typed)),
          );
          return { ...x, rank, fame: known?.fame ?? 0 };
        })
        .filter((x) => x.rank < 4)
        .sort((a, b) => a.rank - b.rank || b.fame - a.fame);
      for (const label of GROUPS) {
        const entries = hits
          .filter((h) => h.group === label)
          .slice(0, 5)
          .map((h) => target(found, h.follow))
          .filter(defined)
          .map((t) => entryOf(wide, t));
        if (entries.length) out.push({ label, entries });
      }
      // Chess players who are in no event Kiming has, from FIDE's own list.
      const others = fide
        .filter((p) => !found.player(p.id))
        .slice(0, 5)
        .map((p): Entry => ({
          key: `fide:${p.id}`,
          href: `/player/${encodeURIComponent(p.id)}`,
          disc: <Disc size={32} side={fideSide(p.id, p.name, p)} />,
          name: p.name,
          line: [fact.tag("Chess"), p.title, fact.num(p.ratings[0]?.value)],
          follow: { kind: "player", id: p.id },
        }));
      if (others.length) out.push({ label: "Chess players", entries: others });
      // Who runs events: Kiming's own list (`organizers.ts`), by brand and company name.
      const ranked = ORGANIZERS.map((o) => ({
        o,
        rank: Math.min(rankOf(fold(o.name), typed), rankOf(fold(o.full ?? ""), typed)),
      }))
        .filter((x) => x.rank < 4)
        .sort((a, b) => a.rank - b.rank);
      const hosts = ranked.slice(0, 5).map(({ o }): Entry => ({
        key: `organizer:${o.id}`,
        href: `/organizer/${o.id}`,
        disc: (
          <Disc
            size={32}
            side={standIn({
              name: o.name,
              short: lettersOf(o),
              image: undefined,
              person: false,
            })}
          />
        ),
        name: o.name,
        line: [fact.tag("Organiser"), o.country],
      }));
      // An organiser whose name is what was typed ("pgl") comes first, before its events.
      if (hosts.length)
        out[ranked[0]!.rank === 0 && fold(ranked[0]!.o.name) === typed ? "unshift" : "push"]({
          label: "Organisers",
          entries: hosts,
        });
      return out;
    }
    const of = (list: Follow[]) =>
      list
        .map((f) => target(atlas, f))
        .filter(defined)
        .map((t) => entryOf(board, t));
    const recent = of(recents).slice(0, 4);
    if (recent.length) out.push({ label: "Recently looked at", entries: recent });
    const followed = of(atlas.world.follows).slice(0, 6);
    if (followed.length) out.push({ label: "Following", entries: followed });
    // Every game not in My games yet, its chip right there: adding it is one tap.
    const games = of(
      atlas.world.disciplines
        .map((d) => ({ kind: "discipline", id: d.id }) satisfies Follow)
        .filter((f) => !atlas.world.follows.some((x) => x.kind === f.kind && x.id === f.id)),
    );
    if (games.length) out.push({ label: "Add to My games", entries: games });
    const tier = { S: 0, A: 1, B: 2, C: 3, D: 4 } as const;
    const events = of(
      atlas.world.tournaments
        .filter((t) => tournamentStatus(atlas, t, board.now) !== "completed")
        .sort((x, y) => tier[x.tier] - tier[y.tier] || x.start.localeCompare(y.start))
        .slice(0, 5)
        .map((t) => ({ kind: "tournament", id: t.id }) satisfies Follow),
    );
    if (events.length) out.push({ label: "Events on now and coming", entries: events });
    const disc = (
      <span
        className="bx-disc bx-disc-plain"
        style={{ "--s": "32px" } as CSSProperties}
        aria-hidden
      >
        <ListOrdered size={15} />
      </span>
    );
    /** A game's own ranking stands under the game's mark. */
    const discOf = (game: string) => (
      <span
        className="bx-disc bx-disc-plain"
        style={{ "--s": "32px" } as CSSProperties}
        aria-hidden
      >
        <GameIcon game={game} size={16} />
      </span>
    );
    const listed = atlas.world.rankings.filter((r) => r.entries.length);
    const rankings = [
      // Every game's at a glance, and the clubs across games.
      {
        key: "rankings",
        href: "/rankings",
        disc,
        name: "All rankings",
        line: ["Every game, and the Club Championship"],
      } satisfies Entry,
      ...listed.map((r): Entry => ({
        key: `ranking:${r.discipline}`,
        href: `/ranking/${encodeURIComponent(r.discipline)}`,
        disc: discOf(r.discipline),
        // "Valve world ranking · Mon 2 Nov 2026": the name, and its day as a fact under it.
        name: factsOf(rankingTitle(r, board))[0] ?? rankingTitle(r, board),
        line: [...factsOf(rankingTitle(r, board)).slice(1), `${r.entries.length} places`],
      })),
      // A game without a ranking of its own has Kiming's.
      ...atlas.world.disciplines
        .filter((d) => isRated(d.id) && !listed.some((r) => r.discipline === d.id))
        .map((d): Entry => ({
          key: `ranking:${d.id}`,
          href: `/ranking/${encodeURIComponent(d.id)}`,
          disc: discOf(d.id),
          name: KIMING_RATING,
          line: [d.name],
        })),
    ];
    if (rankings.length) out.push({ label: "Rankings", entries: rankings });
    return out;
  }, [atlas, board, found, q, recents, fide]);

  const flat = groups.flatMap((g) => g.entries);
  const [at, setAt] = useState(0);
  useEffect(() => setAt(0), [q]);
  const chosen = flat[Math.min(at, flat.length - 1)];
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [at]);
  const open = (entry: Entry | undefined) => {
    if (!entry?.href) return;
    onClose?.();
    void router.navigate({ href: entry.href });
  };

  return (
    <div
      className="bx-pal"
      data-page={page ? "" : undefined}
      role={page ? undefined : "dialog"}
      aria-modal={page ? undefined : true}
      aria-label="Search"
      onKeyDown={(e) => {
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          const n = flat.length || 1;
          setAt((i) => (i + (e.key === "ArrowDown" ? 1 : n - 1)) % n);
        } else if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") {
          e.preventDefault();
          open(chosen);
        } else if (e.key === "Escape") onClose?.();
      }}
    >
      <div className="bx-pal-top">
        <label className="bx-pal-inp">
          <SearchIcon size={20} aria-hidden />
          <span className="bx-only">Search for a team, player or event</span>
          <input
            type="search"
            placeholder="Game, team, player or event"
            value={query}
            autoFocus={!page}
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => setQuery(e.target.value)}
          />
          {page ? null : <kbd className="bx-kbd">Esc</kbd>}
        </label>
        {/* On a phone search fills the screen, and leaves by a word, as it does in any app. */}
        <button
          type="button"
          className="bx-pal-x"
          onClick={() => (onClose ? onClose() : router.history.back())}
        >
          Cancel
        </button>
      </div>
      <div className="bx-pal-list" ref={list} aria-live="polite">
        {groups.map((g) => (
          <div key={g.label} role="group" aria-label={g.label}>
            <h4>{g.label}</h4>
            {g.entries.map((entry) => (
              <div
                key={entry.key}
                className="bx-res"
                aria-selected={entry === chosen}
                onPointerMove={() => setAt(flat.indexOf(entry))}
              >
                {entry.href ? (
                  <a
                    href={entry.href}
                    aria-label={entry.name}
                    tabIndex={-1}
                    onClick={(e) => {
                      e.preventDefault();
                      open(entry);
                    }}
                  />
                ) : null}
                {entry.disc}
                <span>
                  <b>
                    <Marked text={entry.name} query={q} />
                  </b>
                  <small>
                    <Meta facts={entry.line} />
                  </small>
                </span>
                {entry.follow ? <FollowChip follow={entry.follow} name={entry.name} /> : <span />}
              </div>
            ))}
          </div>
        ))}
        {q && !flat.length ? (
          <p className="bx-pal-none">
            Nothing found for "{query.trim()}". Try a team's short name, such as "VIT", or a
            player's handle.
          </p>
        ) : null}
      </div>
      {page ? null : (
        <footer>
          <span>
            <kbd className="bx-kbd">↑</kbd>
            <kbd className="bx-kbd">↓</kbd>to move
          </span>
          <span>
            <kbd className="bx-kbd">Enter</kbd>to open
          </span>
        </footer>
      )}
    </div>
  );
}

/** The finder over the page, behind a veil; a click beside it closes it. */
export function FinderOver({ onClose }: { onClose: () => void }) {
  // The page behind does not scroll while it is open.
  useEffect(() => {
    const was = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    return () => {
      document.documentElement.style.overflow = was;
    };
  }, []);
  return (
    <div
      className="bx-veil"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <Finder onClose={onClose} />
    </div>
  );
}
