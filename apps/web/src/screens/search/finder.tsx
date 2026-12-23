import { type DisciplineId, type Follow, type Tournament, tournamentStatus } from "@bearing/domain";
import { useIsFetching } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { Check, Plus, Search as SearchIcon, Star, Trophy } from "lucide-react";
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ORGANIZERS, lettersOf } from "@bearing/domain/organizers";
import { SEASONS } from "@bearing/domain/seasons";
import { useFideSearch } from "~/data/fide";
import { useRecents } from "~/viewer/recents";
import { notableOf, useFound } from "~/data/world/archive";
import { useFollow } from "~/data/world/atlas";
import { type Board, useBoard } from "~/view/board";
import { standIn } from "~/view/side";
import {
  GROUPS,
  type Target,
  defined,
  everything,
  fideSide,
  standing,
  target,
} from "~/screens/schedule/schedule";
import { Disc } from "~/parts/marks/disc";
import { fact, type FactIn, Meta } from "~/ui/facts";
import { GameIcon } from "~/parts/marks/game";

/** Where a followable thing's page is; a game's is its rankings. */
function hrefOf(follow: Pick<Follow, "kind" | "id">): string | undefined {
  const id = encodeURIComponent(follow.id);
  if (follow.kind === "team") return `/team/${id}`;
  if (follow.kind === "player") return `/player/${id}`;
  if (follow.kind === "tournament") return `/tournament/${id}`;
  if (follow.kind === "organization") return `/org/${id}`;
  return `/ranking/${id}`;
}

/** Words that name events and not who plays in them: with one typed, events come first. */
const EVENT_WORDS =
  /\b(majors?|masters|cups?|worlds?|leagues?|championships?|opens?|finals?|invitational|series|season|challengers?|classic|festival|memorial|qualifiers?|tournament)\b/;

/** Names of a club's other teams. */
const SECOND =
  /\b(academy|youth|junior|juniors|javelins|challengers?|rising|prodigy|nxt|gc|fe|female|women)\b/i;

/** How far off an event is, in days: one under way is at hand. */
function awayOf(t: Tournament, now: number): number {
  const day = 24 * 60 * 60 * 1000;
  const from = (Date.parse(t.start) - now) / day;
  const to = (now - Date.parse(t.end) - day) / day;
  // One long over is further than one as long ahead: what is coming is looked for more.
  return Math.max(from, to * 2, 0);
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

/**
 * Two names typed together ("carlsen nakamura", "vitality vs aurora"): each on its own, or none
 * where what was typed is one name or a sentence.
 */
function namesIn(typed: string): string[] {
  const sides = typed.split(/ (?:vs|v|versus|against|gegen) /);
  const names = sides.length === 2 ? sides : typed.split(" ");
  return names.length === 2 && names.every((n) => n.trim().length > 1) ? names : [];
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

/**
 * How well a name answers what was typed, both folded: 0 best, 4 not at all. Several words may
 * stand anywhere in the name and in any order ("singapore pgl"), and one of them may be the game
 * ("cs2 vitality").
 */
function rankOf(words: string, typed: string, game = ""): number {
  if (!typed) return 4;
  if (words.startsWith(typed)) return 0;
  if (words.includes(` ${typed}`)) return 1;
  if (typed.includes(" ")) {
    const own = `${words} ${game}`.split(" ");
    if (typed.split(" ").every((t) => own.some((w) => w.startsWith(t)))) return 1;
  }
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
function FollowChip({
  follow,
  name,
  onDone,
}: {
  follow: Follow;
  name: string;
  onDone?: () => void;
}) {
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
      onClick={() => {
        toggle();
        onDone?.();
      }}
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

/** Results of a kind shown before all of them are asked for. */
const SHOWN = 5;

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
  const { kind, id } = item.follow;
  // A game says how much of it is on now; it has no "next match" of its own.
  if (kind === "discipline") {
    const live = board.atlas.world.matches.filter(
      (m) => m.status === "live" && board.atlas.tournament(m.tournamentId)?.discipline === id,
    ).length;
    return {
      key: `${kind}:${id}`,
      href: hrefOf(item.follow),
      disc: item.disc,
      name: item.name,
      line: [fact.tag("Game"), live ? `${live} live now` : undefined],
      follow: item.follow,
    };
  }
  // Each row says what kind of thing it is: "CS2 team", "Chess player", "Organisation".
  const word = { team: "team", player: "player", tournament: "event", organization: "" }[kind];
  const what = kind === "organization" ? "Organisation" : item.game ? `${item.game} ${word}` : word;
  return {
    key: `${kind}:${id}`,
    href: hrefOf(item.follow),
    disc: item.disc,
    name: chess && player?.name ? player.name : item.name,
    line: [
      fact.tag(what),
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
const NO_NAMES: string[] = [];
/** The queries search waits for: the store's own and FIDE's list. */
const SEARCHES = /fide-search|world:search/;

export function Finder({
  onClose,
  onOpen,
  page = false,
}: {
  onClose?: () => void;
  /** Told before a result opens: it takes search's own place in the browser's history. */
  onOpen?: () => void;
  page?: boolean;
}) {
  const board = useBoard();
  const { atlas } = board;
  const router = useRouter();
  // On its own page what was typed is kept in the address, so that Back returns to it.
  const [query, setQueryState] = useState(() =>
    page ? (new URLSearchParams(window.location.search).get("q") ?? "") : "",
  );
  const field = useRef<HTMLInputElement>(null);
  // Over the page it waits for typing; so does its own page, except on a phone, whose keyboard
  // would cover what it offers.
  useEffect(() => {
    if (!page || window.matchMedia("(hover: hover)").matches)
      field.current?.focus({ preventScroll: true });
  }, [page]);
  const setQuery = (text: string) => {
    setQueryState(text);
    if (page)
      void router.navigate({
        to: "/search",
        search: (text.trim() ? { q: text } : {}) as never,
        replace: true,
        resetScroll: false,
      });
  };
  const q = query.trim().toLowerCase();
  const recents = useRecents();
  const fide = useFideSearch(query);
  // Teams, players and events of every year, found in the store by name: the screens have
  // only the last few weeks at hand.
  const once = useFound(atlas, query);
  // Nothing is said to be missing before everyone asked has answered: a moment passes between
  // the typing and the asking.
  const asked = useIsFetching({ predicate: (x) => SEARCHES.test(JSON.stringify(x.queryKey)) }) > 0;
  const [rested, setRested] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setRested(query), 400);
    return () => clearTimeout(timer);
  }, [query]);
  // Two names at once are nobody's name: where nothing answers to both, each is looked up.
  const pair = useMemo(() => {
    const typed = fold(q);
    const names = namesIn(typed);
    const hit = (x: { words: string; game?: string }) =>
      rankOf(fold(x.words), typed, fold(x.game ?? "")) <= 1;
    return names.length && !everything(once).some(hit) ? names : NO_NAMES;
  }, [once, q]);
  const found = useFound(useFound(once, pair[0] ?? ""), pair[1] ?? "");

  /** The groups asked for whole, each for what was typed then. */
  const [wider, setWider] = useState<ReadonlySet<string>>(() => new Set());
  const groups = useMemo(() => {
    const out: { label: string; entries: Entry[]; all?: number }[] = [];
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
          const team = x.follow.kind === "team" ? found.team(x.follow.id) : undefined;
          const game =
            x.follow.kind === "discipline"
              ? found.discipline(x.follow.id as DisciplineId)
              : undefined;
          const rank = Math.min(
            // A team's short name in full ("navi", "hle") is that team, before any name that
            // merely begins so.
            team && fold(team.short) === typed ? -1 : 4,
            // A game's own name is that game, before any name that begins with it ("lol").
            game && [game.id, game.short, game.name].some((n) => fold(n) === typed) ? -1 : 4,
            rankOf(fold(x.words), typed, fold(x.game ?? "")),
            ...(known?.aka ?? []).map((name) => rankOf(fold(name), typed)),
          );
          const t = x.follow.kind === "tournament" ? found.tournament(x.follow.id) : undefined;
          // Among equals a club's first team comes before its youth and its academy.
          const second = team && SECOND.test(team.name) ? 1 : 0;
          return { ...x, rank, second, fame: known?.fame ?? 0, away: t ? awayOf(t, board.now) : 0 };
        })
        .filter((x) => x.rank < 4)
        .sort(
          (a, b) => a.rank - b.rank || a.second - b.second || b.fame - a.fame || a.away - b.away,
        );
      // Where a word of a name starts with what was typed, the letters somewhere inside another
      // ("iem" in Yemelin) and a slip of a finger are noise beside it.
      const best = hits[0]?.rank ?? 4;
      const kept = best <= 1 ? hits.filter((x) => x.rank <= 1) : hits;
      // Of two names each has a group of its own, before whatever else answers.
      for (const name of pair) {
        const entries = everything(found)
          .filter((x) => x.follow.kind !== "tournament")
          .map((x) => {
            const known = x.follow.kind === "player" ? notableOf(x.follow.id) : undefined;
            const team = x.follow.kind === "team" ? found.team(x.follow.id) : undefined;
            const second = team && SECOND.test(team.name) ? 1 : 0;
            const near = found.matchesFor(x.follow.id).length ? 0 : 1;
            return {
              ...x,
              second,
              near,
              fame: known?.fame ?? 0,
              // Two letters are a name only where they are all of it ("t1").
              rank:
                name.length > 2 || [team?.name, team?.short].some((n) => n && fold(n) === name)
                  ? rankOf(fold(x.words), name)
                  : 4,
            };
          })
          .filter((x) => x.rank < 2)
          .sort(
            (a, b) => a.second - b.second || b.fame - a.fame || a.near - b.near || a.rank - b.rank,
          )
          .slice(0, 4)
          .map((h) => target(found, h.follow))
          .filter(defined)
          .map((t) => entryOf(wide, t));
        if (entries.length) out.push({ label: `Named “${name}”`, entries });
      }
      const events = EVENT_WORDS.test(typed);
      // The kind of what fits best comes first ("vit": the organisation Team Vitality before
      // players whose name merely starts so); among equals, the usual order of kinds.
      const order = [...GROUPS].sort((x, y) => {
        const top = (label: string) =>
          events && label === "Events" ? -1 : (kept.find((h) => h.group === label)?.rank ?? 9);
        return top(x) - top(y) || GROUPS.indexOf(x) - GROUPS.indexOf(y);
      });
      for (const label of order) {
        const all = kept.filter((h) => h.group === label);
        const entries = all
          .slice(0, wider.has(`${label} ${q}`) ? 40 : SHOWN)
          .map((h) => target(found, h.follow))
          .filter(defined)
          .map((t) => entryOf(wide, t));
        if (entries.length) out.push({ label, entries, all: Math.min(all.length, 40) });
      }
      // A season is a page of its own, which only its events lead to otherwise.
      const seasons = SEASONS.filter((s) => rankOf(fold(s.name), typed) <= 1)
        .slice(0, SHOWN)
        .map((s): Entry => ({
          key: `season:${s.id}`,
          href: `/season/${encodeURIComponent(s.id)}`,
          disc: (
            <span className="bx-disc bx-disc-plain" style={{ "--s": "32px" } as never} aria-hidden>
              {s.game !== "multi" ? <GameIcon game={s.game} size={16} /> : <Trophy size={16} />}
            </span>
          ),
          name: s.name,
          line: [fact.tag("Season"), `${s.steps.filter((x) => !x.hidden).length} steps`],
        }));
      if (seasons.length) out[events ? "unshift" : "push"]({ label: "Seasons", entries: seasons });
      // Chess players who are in no event Kiming has, from FIDE's own list.
      const others = (pair.length ? [] : fide)
        .filter((p) => !found.player(p.id) && (best > 1 || rankOf(fold(p.name), typed) <= 1))
        .slice(0, 5)
        .map((p): Entry => ({
          key: `fide:${p.id}`,
          href: `/player/${encodeURIComponent(p.id)}`,
          disc: <Disc size={32} side={fideSide(p.id, p.name, p)} />,
          name: p.name,
          line: [
            fact.tag("Chess player"),
            p.title,
            p.ratings[0] ? `FIDE ${p.ratings[0].value}` : undefined,
          ],
          follow: { kind: "player", id: p.id },
        }));
      // A group of their own, under what Kiming follows: names off FIDE's list are many, and
      // a stranger's namesake should not stand before the team that was meant.
      if (others.length)
        out.push({ label: "Other chess players, from FIDE's list", entries: others });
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
    // Each thing once: what is followed stands under that, and not among the latest too.
    const own = (f: Pick<Follow, "kind" | "id">) =>
      atlas.world.follows.some((x) => x.kind === f.kind && x.id === f.id);
    const recent = of(recents.filter((f) => !own(f))).slice(0, 4);
    if (recent.length) out.push({ label: "Recently looked at", entries: recent });
    const followed = of(atlas.world.follows.filter((f) => f.kind !== "discipline")).slice(0, 6);
    if (followed.length) out.push({ label: "Following", entries: followed });
    const seen = new Set([...recent, ...followed].map((e) => e.key));
    // What is being played first, then what is within a day and a half, the larger events before the smaller. The parts of
    // one championship (its open, its women's, its blitz) are one row.
    const tier = { S: 0, A: 1, B: 2, C: 3, D: 4 } as const;
    const whole = new Set<string>();
    const soon = new Map<string, number>();
    for (const m of atlas.world.matches) {
      const off = Date.parse(m.scheduledAt) - board.now;
      if (m.status !== "live" && (m.status !== "scheduled" || off < 0 || off > 36 * 3_600_000))
        continue;
      if (soon.get(m.tournamentId) !== 0) soon.set(m.tournamentId, m.status === "live" ? 0 : 1);
    }
    const events = of(
      atlas.world.tournaments
        .map((t) => ({ t, state: tournamentStatus(atlas, t, board.now) }))
        .filter(({ t, state }) => state !== "completed" && !seen.has(`tournament:${t.id}`))
        .sort(
          (x, y) =>
            (soon.get(x.t.id) ?? 2) - (soon.get(y.t.id) ?? 2) ||
            tier[x.t.tier] - tier[y.t.tier] ||
            x.t.start.localeCompare(y.t.start),
        )
        .filter(({ t }) => {
          const key = t.series ?? fold(t.name).split(" ").slice(0, 4).join(" ");
          return whole.has(key) ? false : !!whole.add(key);
        })
        .slice(0, 8)
        .map(({ t }) => ({ kind: "tournament", id: t.id }) satisfies Follow),
    );
    if (events.length) out.push({ label: "Events on now and coming", entries: events });
    // Every game: its rankings at a press, and in My games or not beside it.
    out.push({
      label: "Games",
      entries: of(atlas.world.disciplines.map((d) => ({ kind: "discipline", id: d.id }))),
    });
    return out;
  }, [atlas, board, found, pair, q, recents, fide, wider]);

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
    onOpen?.();
    onClose?.();
    void router.navigate({ href: entry.href, replace: !page });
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
        else if (
          e.key === "Tab" &&
          !e.shiftKey &&
          (e.target as HTMLElement).tagName === "INPUT" &&
          list.current?.querySelector(".bx-res[aria-selected='true'] button")
        ) {
          // From the field to what the marked row offers, not to the first row's.
          e.preventDefault();
          list.current.querySelector<HTMLElement>(".bx-res[aria-selected='true'] button")?.focus();
        } else if (e.key === "Tab" && !page) {
          // Over the page, the focus stays in the panel: past its last control comes its first.
          const all = [
            ...e.currentTarget.querySelectorAll<HTMLElement>("input, button:not([disabled])"),
          ].filter((x) => x.offsetParent);
          const end = e.shiftKey ? all[0] : all.at(-1);
          if (document.activeElement === end) {
            e.preventDefault();
            (e.shiftKey ? all.at(-1) : all[0])?.focus();
          }
        }
      }}
    >
      <div className="bx-pal-top">
        <label className="bx-pal-inp">
          <SearchIcon size={20} aria-hidden />
          <span className="bx-only">Search for a team, player or event</span>
          <input
            type="search"
            placeholder="Team, player or event"
            ref={field}
            value={query}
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
          onClick={() =>
            onClose
              ? onClose()
              : router.history.canGoBack()
                ? router.history.back()
                : void router.navigate({ to: "/" })
          }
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
                {entry.follow ? (
                  <FollowChip
                    follow={entry.follow}
                    name={entry.name}
                    // Back to typing, so that Enter opens a result rather than following again.
                    onDone={() => field.current?.focus()}
                  />
                ) : (
                  <span />
                )}
              </div>
            ))}
            {g.all && g.all > g.entries.length ? (
              <button
                type="button"
                className="bx-pal-more"
                onClick={() => {
                  setWider(new Set([...wider, `${g.label} ${q}`]));
                  field.current?.focus();
                }}
              >
                Show all {g.all}
              </button>
            ) : null}
          </div>
        ))}
        {q && !flat.length && (asked || rested !== query) ? (
          <p className="bx-pal-none">Searching…</p>
        ) : q && !flat.length ? (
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
export function FinderOver({ onClose, onOpen }: { onClose: () => void; onOpen: () => void }) {
  // Where the viewer was: noted before the field takes the focus.
  const [from] = useState(() => document.activeElement);
  // The page behind does not scroll while it is open.
  useEffect(() => {
    const was = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    return () => {
      document.documentElement.style.overflow = was;
      // Back to where the viewer was, so that a keyboard does not start over at the top.
      if (from instanceof HTMLElement && from !== document.body && from.isConnected)
        from.focus({ preventScroll: true });
    };
  }, [from]);
  return (
    <div
      className="bx-veil"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <Finder onClose={onClose} onOpen={onOpen} />
    </div>
  );
}
