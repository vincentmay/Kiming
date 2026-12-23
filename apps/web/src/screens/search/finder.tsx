import "./search.css";

import { useIsFetching } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { Search as SearchIcon } from "lucide-react";
import { type KeyboardEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useFideSearch } from "~/data/fide";
import { useFound } from "~/data/world/archive";
import { everything } from "~/parts/follow/targets";
import { useBoard } from "~/view/board";
import { fold, namesIn, rankOf } from "~/view/find";
import { useRecents } from "~/viewer/recents";
import type { Entry } from "./entries";
import { foundFor } from "./found";
import { offersFor } from "./offers";
import { ResultRow } from "./row";

const NO_NAMES: string[] = [];

/** The queries search waits for: the store's own and FIDE's list. */
const SEARCHES = /fide-search|world:search/;

/** What was typed; on search's own page it is kept in the address, so that Back returns to it. */
function useQueryText(page: boolean): [string, (text: string) => void] {
  const router = useRouter();
  const [query, setQuery] = useState(() =>
    page ? (new URLSearchParams(window.location.search).get("q") ?? "") : "",
  );
  return [
    query,
    (text) => {
      setQuery(text);
      if (page)
        void router.navigate({
          to: "/search",
          search: (text.trim() ? { q: text } : {}) as never,
          replace: true,
          resetScroll: false,
        });
    },
  ];
}

/** What is listed for what is typed, and whether more may still come. */
function useResults(query: string) {
  const q = query.trim().toLowerCase();
  const board = useBoard();
  const { atlas } = board;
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
  const groups = useMemo(
    () =>
      q
        ? foundFor(fold(q), {
            board,
            found,
            pair,
            fide,
            isWide: (label) => wider.has(`${label} ${q}`),
          })
        : offersFor(board, recents),
    [board, found, pair, q, recents, fide, wider],
  );
  return {
    q,
    groups,
    waiting: asked || rested !== query,
    widen: (label: string) => setWider(new Set([...wider, `${label} ${q}`])),
  };
}

/**
 * Search, from anywhere: a team, a player or an event by name, with the star right there. With
 * nothing typed it offers what the viewer looked at last, what they follow, and what is on.
 * Arrow keys move, Enter opens, Escape closes. `page` sets it into the page instead of over it.
 */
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
  const router = useRouter();
  const [query, setQuery] = useQueryText(page);
  const field = useRef<HTMLInputElement>(null);
  // Over the page it waits for typing; so does its own page, except on a phone, whose keyboard
  // would cover what it offers.
  useEffect(() => {
    if (!page || window.matchMedia("(hover: hover)").matches)
      field.current?.focus({ preventScroll: true });
  }, [page]);
  const { q, groups, waiting, widen } = useResults(query);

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
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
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
  };

  return (
    <div
      className="bx-pal"
      data-page={page ? "" : undefined}
      role={page ? undefined : "dialog"}
      aria-modal={page ? undefined : true}
      aria-label="Search"
      onKeyDown={onKeyDown}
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
              <ResultRow
                key={entry.key}
                entry={entry}
                query={q}
                chosen={entry === chosen}
                onPoint={() => setAt(flat.indexOf(entry))}
                onOpen={() => open(entry)}
                // Back to typing, so that Enter opens a result rather than following again.
                onFollowed={() => field.current?.focus()}
              />
            ))}
            {g.all && g.all > g.entries.length ? (
              <button
                type="button"
                className="bx-pal-more"
                onClick={() => {
                  widen(g.label);
                  field.current?.focus();
                }}
              >
                Show all {g.all}
              </button>
            ) : null}
          </div>
        ))}
        {q && !flat.length && waiting ? (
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
