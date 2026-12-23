import { Scale, Search as SearchIcon } from "lucide-react";
import { Fragment, useMemo, useState } from "react";
import type { Atlas } from "@bearing/domain";
import { CLUB_ORGS } from "@bearing/domain/seasons";
import { useFideSearch } from "~/data/fide";
import { useFound } from "~/data/world/archive";
import { Disc } from "~/parts/marks/disc";
import { fideSide } from "~/view/fide-side";
import { fold } from "~/view/find";
import { type Org, orgById, orgIdOfTeam, teamsOf } from "~/view/orgs";
import type { Mode } from "./subject";
import { type Option, optionOf, orgOption, score } from "./options";

/**
 * Two of a kind beside each other: two teams or two players of one game, or two organisations
 * across games. What they did against each other first, as far back as Kiming has it, then
 * what each of them is on its own, side by side. Every figure is counted from what Kiming has;
 * where it has nothing, nothing is drawn. A result the viewer hides is not told here either.
 */

const STAFF = /coach|manager|analyst/i;

/**
 * The search for the other side, in the page: only what can be compared with the first (a
 * team of the same game, a player of the same game, an organisation).
 */
export function Picker({
  atlas,
  mode,
  exclude,
  suggest,
  onPick,
  onCancel,
  title,
  places,
}: {
  atlas: Atlas;
  mode: Mode;
  exclude: string[];
  suggest: Option[];
  onPick: (o: Option) => void;
  /** Leave the pair as it was (Escape too), where one was there already. */
  onCancel?: () => void;
  title: string;
  /** Teams' places by Kiming's rating, said on a team's row where all rows are one game's. */
  places?: Map<string, number | undefined>;
}) {
  const [query, setQuery] = useState("");
  // The one the arrow keys stand on, which Enter takes.
  const [at, setAt] = useState(0);
  const typed = fold(query);
  const found = useFound(atlas, query);
  const chessPlayers = mode.kind === "player" && mode.game === "chess";
  const fide = useFideSearch(chessPlayers ? query : "");
  const options = useMemo(() => {
    if (!typed) return suggest;
    // How much there is of each, for names that answer equally well: the higher placed team,
    // the organisation in more games.
    const hits: (Option & { rank: number; weight?: number })[] = [];
    if (mode.kind !== "organization")
      for (const c of found.world.competitors) {
        if (exclude.includes(c.id)) continue;
        if (mode.kind !== "any" && (c.kind !== mode.kind || c.discipline !== mode.game)) continue;
        // Staff play no games: there is nothing of theirs to set beside a player's.
        if (mode.kind === "player" && c.kind === "player" && STAFF.test(c.role ?? "")) continue;
        const words = fold(
          c.kind === "team" ? `${c.name} ${c.short}` : `${c.handle} ${c.name ?? ""}`,
        );
        const rank = score(words, typed);
        if (rank < 3)
          hits.push({
            ...optionOf(found, c, mode.kind !== "any", places?.get(c.id)),
            rank,
            weight: 1 / (places?.get(c.id) ?? Infinity),
          });
      }
    if (mode.kind === "organization" || mode.kind === "any") {
      const seen = new Set<string>();
      const orgs: Org[] = [...found.world.organizations, ...CLUB_ORGS];
      for (const c of found.world.competitors)
        if (c.kind === "team") {
          const id = orgIdOfTeam(found, c);
          const org = id ? orgById(found, id) : undefined;
          if (org) orgs.push(org);
        }
      for (const o of orgs) {
        if (seen.has(o.id) || exclude.includes(o.id)) continue;
        seen.add(o.id);
        const rank = score(fold(o.name), typed);
        if (rank < 3) hits.push({ ...orgOption(found, o), rank, weight: teamsOf(found, o).length });
      }
    }
    if (chessPlayers)
      for (const p of fide)
        if (!hits.some((h) => h.id === p.id) && !exclude.includes(p.id))
          hits.push({
            id: p.id,
            kind: "player",
            name: p.name,
            line: [p.title, p.ratings[0] && String(p.ratings[0].value)].filter(Boolean).join(" "),
            side: fideSide(p.id, p.name, p),
            rank: 2,
          });
    return hits
      .sort(
        (x, y) =>
          x.rank - y.rank || (y.weight ?? 0) - (x.weight ?? 0) || x.name.length - y.name.length,
      )
      .slice(0, 10);
  }, [typed, suggest, found, mode, exclude, fide, chessPlayers, places]);
  const placeholder =
    mode.kind === "organization"
      ? "Organisation"
      : mode.kind === "team"
        ? `${atlas.discipline(mode.game).name} team`
        : mode.kind === "player"
          ? `${atlas.discipline(mode.game).name} player`
          : "Search for a team, a player or an organisation";
  return (
    <section className="bx-cmp-pick">
      <h2 className="bx-h2">{title}</h2>
      <label className="bx-cmp-inp">
        <SearchIcon size={19} aria-hidden />
        <span className="bx-only">{placeholder}</span>
        <input
          id="bx-cmp-q"
          type="search"
          placeholder={placeholder}
          value={query}
          autoComplete="off"
          spellCheck={false}
          autoFocus={!!onCancel}
          onChange={(e) => {
            setQuery(e.target.value);
            setAt(0);
          }}
          aria-activedescendant={typed && options.length ? `bx-cmp-o${at}` : undefined}
          onKeyDown={(e) => {
            const n = options.length;
            if ((e.key === "ArrowDown" || e.key === "ArrowUp") && n && typed) {
              e.preventDefault();
              const to = (at + (e.key === "ArrowDown" ? 1 : n - 1)) % n;
              setAt(to);
              document.getElementById(`bx-cmp-o${to}`)?.scrollIntoView({ block: "nearest" });
            }
            if (e.key === "Escape" && onCancel && !query) {
              e.preventDefault();
              onCancel();
            }
            const chosen = options[at] ?? options[0];
            if (e.key === "Enter" && chosen) {
              e.preventDefault();
              onPick(chosen);
            }
          }}
        />
      </label>
      {options.length ? (
        <div className="bx-panel bx-cmp-opts">
          {options.map((o, i) => (
            <Fragment key={`${o.kind}:${o.id}`}>
              {o.group && o.group !== options[i - 1]?.group ? (
                <h3 className="bx-cmp-grp">{o.group}</h3>
              ) : null}
              <button
                type="button"
                className="bx-cmp-opt"
                id={`bx-cmp-o${i}`}
                data-at={typed && i === at ? "" : undefined}
                onClick={() => onPick(o)}
              >
                <Disc side={o.side} size={36} />
                <span>
                  <b>{o.name}</b>
                  {o.line ? <small>{o.line}</small> : null}
                </span>
                <Scale size={17} aria-hidden />
              </button>
            </Fragment>
          ))}
        </div>
      ) : typed ? (
        <p className="bx-quiet">
          {mode.kind === "any" || mode.kind === "organization"
            ? `Nothing found for "${query.trim()}"`
            : `No ${placeholder} found for "${query.trim()}"`}
        </p>
      ) : null}
    </section>
  );
}
