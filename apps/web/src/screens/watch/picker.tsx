import { Check, Minus, RotateCcw, Search, Star, X } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import type { Match } from "@bearing/domain";
import { Disc } from "~/parts/marks/disc";
import { EventMark } from "~/parts/marks/event";
import { Flag } from "~/parts/marks/flag";
import { GameIcon } from "~/parts/marks/game";
import { Ping } from "~/ui/ping";
import { Sheet } from "~/ui/sheet";
import type { Board } from "~/view/board";
import { boardOf } from "~/view/live";
import type { MatchView } from "~/view/match";
import { capital } from "~/view/words";
import { gameOf, leadOf } from "./games";
import { pointsOf, type Section } from "./sections";

/** What the list of games is narrowed to: everything, what the viewer follows, or one game. */
type Filter = "all" | "following" | `game:${string}`;

/** Text as a search compares it: no case, no accents ("Ding Liren" for "ding", "Gukesh" for "gukesh"). */
const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

interface PickRow {
  match: Match;
  view: MatchView;
  followed: boolean;
  text: string;
}

/** Choosing the games on the screen: found by name, narrowed by kind, by event or one by one. */
export function Picker({
  open,
  onClose,
  sections,
  shown,
  onChoose,
  onAll,
  board,
}: {
  open: boolean;
  onClose: () => void;
  sections: Section[];
  shown: Set<string>;
  onChoose: (ids: string[], on: boolean) => void;
  /** Back to what is shown by itself; undefined while nothing was changed. */
  onAll?: () => void;
  board: Board;
}) {
  const total = sections.reduce((n, s) => n + s.matches.length, 0);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Choose matches"
      line={`${shown.size} of ${total} on screen`}
      className={total > 6 ? "wv-pick wv-pick-tall" : "wv-pick"}
    >
      <PickerBody
        sections={sections}
        shown={shown}
        onChoose={onChoose}
        onAll={onAll}
        onDone={onClose}
        board={board}
      />
    </Sheet>
  );
}

function PickerBody({
  sections,
  shown,
  onChoose,
  onAll,
  onDone,
  board,
}: {
  sections: Section[];
  shown: Set<string>;
  onChoose: (ids: string[], on: boolean) => void;
  onAll?: () => void;
  onDone: () => void;
  board: Board;
}) {
  const { atlas } = board;
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const groups = useMemo(() => {
    // A game in My games is the viewer's too, as on the schedule.
    const own = new Set(
      atlas.world.follows.filter((f) => f.kind === "discipline").map((f) => f.id),
    );
    return sections.map((s) => ({
      s,
      rows: s.matches.map((match): PickRow => {
        const view = board.view(match);
        const names = view.sides.flatMap((x) => [x.name, x.label, x.full ?? ""]);
        return {
          match,
          view,
          followed: atlas.isFollowed(match) || own.has(atlas.tournamentOf(match).discipline),
          text: fold(
            [
              s.t.name,
              s.round,
              view.where,
              view.discipline.name,
              view.discipline.short,
              ...names,
            ].join(" "),
          ),
        };
      }),
    }));
  }, [sections, board, atlas]);
  const every = groups.flatMap((g) => g.rows);
  const games = [...new Map(every.map((r) => [r.view.discipline.id, r.view.discipline])).values()];
  const passes = (r: PickRow, k: Filter) =>
    k === "all" ? true : k === "following" ? r.followed : r.view.discipline.id === k.slice(5);
  const count = (k: Filter) => every.filter((r) => passes(r, k)).length;
  const words = fold(query).split(/\s+/).filter(Boolean);
  const found = groups
    .map((g) => ({
      ...g,
      rows: g.rows.filter((r) => passes(r, filter) && words.every((w) => r.text.includes(w))),
    }))
    .filter((g) => g.rows.length);
  const followed = every.filter((r) => r.followed);
  const filters: { k: Filter; label: ReactNode; title?: string }[] = [
    { k: "all", label: "All" },
    ...(followed.length ? [{ k: "following" as const, label: "Following" }] : []),
    ...(games.length > 1
      ? games.map((d) => ({
          k: `game:${d.id}` as const,
          label: (
            <>
              <GameIcon game={d.id} size={14} />
              {d.short}
            </>
          ),
          title: d.name,
        }))
      : []),
  ];

  return (
    <>
      <div className="wv-pick-bar">
        <label className="wv-pick-find">
          <Search size={16} aria-hidden />
          <span className="bx-only">Find a game</span>
          <input
            type="search"
            placeholder="Player, team or event"
            value={query}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => setQuery(event.target.value)}
          />
          {query ? (
            <button type="button" aria-label="Clear the search" onClick={() => setQuery("")}>
              <X size={14} aria-hidden />
            </button>
          ) : null}
        </label>
        <div className="wv-pick-filters" role="group" aria-label="Show">
          {filters.map(({ k, label, title }) => (
            <button
              key={k}
              type="button"
              aria-pressed={filter === k}
              title={title}
              onClick={() => setFilter(filter === k && k !== "all" ? "all" : k)}
            >
              {label}
              <small>{count(k)}</small>
            </button>
          ))}
        </div>
      </div>

      <div className="wv-pick-list">
        {found.map(({ s, rows }) => {
          const ids = rows.map((r) => r.match.id);
          const on = ids.filter((id) => shown.has(id)).length;
          const all = on === ids.length;
          // Taking every game of the section off the screen is refused if it would leave it empty.
          const stuck = all && shown.size <= on;
          const t = s.t;
          const named = (
            <>
              <span className="wv-pick-mark">
                {t.image ? (
                  <EventMark image={t.image} size={28} game={t.discipline} />
                ) : (
                  <GameIcon game={t.discipline} size={16} />
                )}
              </span>
              <span className="wv-pick-ht">
                <b>{t.name}</b>
                <small>
                  {ids.length > 1
                    ? [s.round, `${on} of ${ids.length} shown`].filter(Boolean).join(" · ")
                    : (rows[0]?.view.discipline.name ?? "")}
                </small>
              </span>
            </>
          );
          return (
            <section key={s.key} className="wv-pick-sec">
              <div className="wv-pick-h" data-one={ids.length === 1 ? "" : undefined}>
                {ids.length > 1 ? (
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={all ? true : on ? "mixed" : false}
                    aria-label={`All matches of ${t.name}${s.round ? `, ${s.round}` : ""}`}
                    className="wv-pick-every"
                    disabled={stuck}
                    onClick={() => onChoose(ids, !all)}
                  >
                    <span className="wv-check">
                      {all ? (
                        <Check size={13} strokeWidth={3} aria-hidden />
                      ) : on ? (
                        <Minus size={13} strokeWidth={3} aria-hidden />
                      ) : null}
                    </span>
                    {named}
                  </button>
                ) : (
                  named
                )}
              </div>
              <ul>
                {rows.map((r) => (
                  <PickLine
                    key={r.match.id}
                    row={r}
                    board={board}
                    on={shown.has(r.match.id)}
                    last={shown.size === 1}
                    onPress={() => onChoose([r.match.id], !shown.has(r.match.id))}
                  />
                ))}
              </ul>
            </section>
          );
        })}
        {found.length ? null : (
          <div className="wv-pick-none">
            <Search size={22} aria-hidden />
            <b>{query ? `Nothing found for “${query.trim()}”` : "No games here"}</b>
            <button
              type="button"
              className="bx-btn"
              data-k="quiet"
              onClick={() => {
                setQuery("");
                setFilter("all");
              }}
            >
              Show every game
            </button>
          </div>
        )}
      </div>

      <div className="wv-pick-foot">
        {onAll ? (
          <button type="button" className="bx-btn" data-k="quiet" onClick={onAll}>
            <RotateCcw size={15} aria-hidden />
            Reset
          </button>
        ) : null}
        <button type="button" className="bx-btn" data-k="main" onClick={onDone}>
          Done
        </button>
      </div>
    </>
  );
}

/** One game in the picker: both sides on their own lines, the score beside each, and how it stands. */
function PickLine({
  row,
  board,
  on,
  last,
  onPress,
}: {
  row: PickRow;
  board: Board;
  on: boolean;
  last: boolean;
  onPress: () => void;
}) {
  const { match, view, followed } = row;
  const chess = view.discipline.id === "chess";
  const hidden = !!(match.veiled || view.veiled);
  const { game, index } = gameOf(match);
  const first = chess ? (game?.firstSide ?? 0) : 0;
  const seats = chess ? [first, 1 - first] : view.sides.map((_, i) => i);
  // The series, as on the tile.
  const lead = leadOf(view);
  const scores = seats.map((i) =>
    hidden
      ? undefined
      : chess
        ? pointsOf(match, i)
        : lead.length === view.sides.length
          ? lead[i]
          : undefined,
  );
  const numbers = scores.map((x) => (x === "½" ? 0.5 : Number(x)));
  const best = Math.max(...numbers.filter((x) => !Number.isNaN(x)));
  const decided = !view.live && scores.every((x) => x !== undefined);
  const unit = view.discipline.unit.one;
  const state = hidden
    ? "Hidden"
    : view.live
      ? chess
        ? `Move ${game?.chess?.move ?? 1}`
        : match.games.length > 1
          ? `${capital(unit)} ${index + 1}`
          : "Live"
      : match.status === "finished"
        ? "Ended"
        : "";
  const at = chess ? boardOf(board.atlas, match) : 999;
  const name = view.solo ? view.where : view.sides.map((x) => x.name).join(" vs ");
  return (
    <li>
      <button
        type="button"
        role="checkbox"
        aria-checked={on}
        aria-label={name}
        className="wv-pl"
        data-done={match.status === "finished" ? "" : undefined}
        disabled={on && last}
        onClick={onPress}
      >
        <span className="wv-check">
          {on ? <Check size={13} strokeWidth={3} aria-hidden /> : null}
        </span>
        {chess && at < 999 ? <span className="wv-pl-no">{at + 1}</span> : null}
        <span className="wv-pl-sides">
          {view.solo || view.sides.length < 2 ? (
            <span className="wv-pl-side">
              <b>{view.where || view.tournament.name}</b>
            </span>
          ) : (
            seats.map((i, n) => {
              const side = view.sides[i];
              if (!side) return null;
              const player = chess && side.id ? board.atlas.player(side.id) : undefined;
              return (
                <span
                  key={i}
                  className="wv-pl-side"
                  data-won={decided && numbers[n] === best ? "" : undefined}
                >
                  {chess ? (
                    <>
                      <span className={n === 0 ? "wv-pl-pawn" : "wv-pl-pawn wv-pl-dark"} />
                      <Flag country={player?.country} keep />
                      {player?.title ? <i>{player.title}</i> : null}
                    </>
                  ) : (
                    <Disc side={side} size={20} />
                  )}
                  <b>{side.name}</b>
                  {player?.rating ? <small>{player.rating.value}</small> : null}
                  {scores[n] !== undefined ? <em>{scores[n]}</em> : null}
                </span>
              );
            })
          )}
        </span>
        <span className="wv-pl-state" data-live={view.live && !hidden ? "" : undefined}>
          {followed ? <Star size={12} className="wv-pl-star" aria-label="Followed" /> : null}
          {view.live && !hidden ? <Ping /> : null}
          {state}
        </span>
      </button>
    </li>
  );
}
