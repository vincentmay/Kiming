import { ChevronRight, Search as SearchIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { dayPrecision, type PlayerStats, type Tally } from "@bearing/domain/chess-history";
import { Sheet } from "~/ui/sheet";
import { at } from "~/view/history-days";
import { count } from "~/view/words";

const MONTH = new Intl.DateTimeFormat("en-GB", {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

/** A month and year, or the year alone where the record has no month. */
const monthOf = (day: string) =>
  dayPrecision(day) === "year" ? day.slice(0, 4) : MONTH.format(at(day));

/** The share of points: wins and half the draws, of the games with a result. */
function percent(t: Tally): string {
  const decided = t[1] + t[2] + t[3];
  return decided ? `${Math.round(((t[1] + t[2] / 2) / decided) * 100)}%` : "–";
}

/** Wins, draws and losses as one bar, each part as wide as its share. */
function Bar({ t }: { t: Tally }) {
  const all = Math.max(1, t[1] + t[2] + t[3]);
  return (
    <span className="bx-hx-bar" aria-hidden>
      <i data-k="w" style={{ width: `${(t[1] / all) * 100}%` }} />
      <i data-k="d" style={{ width: `${(t[2] / all) * 100}%` }} />
      <i data-k="l" style={{ width: `${(t[3] / all) * 100}%` }} />
    </span>
  );
}

/** The four numbers of a tally, as a line: "312 won · 400 drawn · 111 lost". */
function Wdl({ t }: { t: Tally }) {
  return (
    <span className="bx-hx-wdl">
      <span>
        <b>{count(t[1])}</b> won
      </span>
      <span>
        <b>{count(t[2])}</b> drawn
      </span>
      <span>
        <b>{count(t[3])}</b> lost
      </span>
    </span>
  );
}

/** One line of a breakdown: what it is, and how the games of it went. */
export interface Line<K> {
  k: K;
  label: string;
  title?: string;
  t: Tally;
}

/** Lines a breakdown shows on the page; the rest are in its sheet. */
const SHORT = 6;

/** From this many lines on, the sheet has a search over them. */
const SEARCHED = 15;

/** Lines a sheet draws before a search: a long career has met thousands. */
const LISTED = 200;

/**
 * The games split one way (by opening, opponent or year): each line with its score and how
 * many games, in the order `order` names. Pressing a line narrows everything else to it; pressing it
 * again lets go. The page shows the first few, so that the three stand level whatever their
 * length; the whole list, with a search where it is long, opens in a sheet.
 */
export function Breakdown<K>({
  title,
  many,
  order,
  lines,
  on,
  onPick,
  bare,
}: {
  title: string;
  /** What the lines are, for the sheet: "openings". */
  many: string;
  /** How the lines come: "most played first". */
  order: string;
  lines: Line<K>[];
  on: K | undefined;
  onPick: (k: K) => void;
  /** Of games picked by how they ended there is no score to tell: only how many. */
  bare?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const field = useRef<HTMLInputElement>(null);
  // The sheet opens to search: the field takes the keys once the sheet has taken the focus.
  useEffect(() => {
    if (!open) return;
    const t = requestAnimationFrame(() => field.current?.focus());
    return () => cancelAnimationFrame(t);
  }, [open]);
  const picked = on === undefined ? undefined : lines.find((l) => l.k === on);
  const short = lines.slice(0, SHORT);
  // The line picked stays in sight, at the top, when it is not among the first.
  const shown = picked && !short.includes(picked) ? [picked, ...short.slice(0, SHORT - 1)] : short;
  const q = typed.trim().toLowerCase();
  const found = q ? lines.filter((l) => l.label.toLowerCase().includes(q)) : lines;
  const listed = q ? found : found.slice(0, LISTED);
  const searched = lines.length >= SEARCHED;
  const close = () => {
    setOpen(false);
    setTyped("");
  };
  const rows = (of: Line<K>[]) =>
    of.map((l) => (
      <button
        key={String(l.k)}
        type="button"
        aria-pressed={l.k === on}
        title={l.title}
        onClick={() => {
          onPick(l.k);
          close();
        }}
      >
        <span>{l.label}</span>
        {bare ? null : (
          <>
            <Bar t={l.t} />
            <b>{percent(l.t)}</b>
          </>
        )}
        <small>{count(l.t[0])}</small>
      </button>
    ));
  const head = (
    <div className="bx-hx-bd-head" data-bare={bare ? "" : undefined}>
      <h3>{title}</h3>
      {bare ? null : <span aria-hidden>Score</span>}
      <span aria-hidden>Games</span>
    </div>
  );
  return (
    <section className="bx-panel bx-hx-bd" aria-label={title}>
      {head}
      <div className="bx-hx-bd-rows" data-bare={bare ? "" : undefined}>
        {rows(shown)}
        {!shown.length ? <p className="bx-hx-bd-none">None</p> : null}
      </div>
      {lines.length > SHORT ? (
        <button
          type="button"
          className="bx-hx-more"
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => setOpen(true)}
        >
          {searched ? <SearchIcon size={14} aria-hidden /> : null}
          <span>{searched ? `Search all ${lines.length}` : `All ${lines.length}`}</span>
          {searched ? null : <ChevronRight size={15} aria-hidden />}
        </button>
      ) : null}
      <Sheet
        open={open}
        onClose={close}
        title={title}
        line={`${lines.length} ${many}, ${order}`}
        className={searched ? "bx-hx-sheet bx-hx-long" : "bx-hx-sheet"}
      >
        {searched ? (
          <label className="bx-hx-find">
            <SearchIcon size={15} aria-hidden />
            <span className="bx-only">Find</span>
            <input
              type="search"
              placeholder={`Find ${many.replace(/s$/, "")}`}
              value={typed}
              autoComplete="off"
              spellCheck={false}
              ref={field}
              onChange={(e) => setTyped(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter" || !q || !found[0]) return;
                e.preventDefault();
                onPick(found[0].k);
                close();
              }}
            />
          </label>
        ) : null}
        {head}
        <div className="bx-hx-bd-rows" data-bare={bare ? "" : undefined}>
          {open ? rows(listed) : null}
          {!found.length ? <p className="bx-hx-bd-none">No {many} by that name</p> : null}
          {listed.length < found.length ? (
            <p className="bx-hx-bd-none">
              The {LISTED} {order.replace(/ first$/, "")}: search for the other{" "}
              {found.length - LISTED}
            </p>
          ) : null}
        </div>
      </Sheet>
    </section>
  );
}

/** What the page shows of a player's numbers: the stats file first, then the games' own. */
export function Summary({ stats, games }: { stats: PlayerStats; games: number }) {
  const t = stats.all;
  const marked = stats.marked ?? 0;
  if (!games && marked)
    return (
      <div className="bx-panel bx-hx-none">
        <b>Only exhibitions on record</b>
        <span>
          {marked === 1 ? "One game" : `${marked} games`} played for show or from a set position:
          listed below, and left out of the score.
        </span>
      </div>
    );
  const span =
    stats.first.slice(0, 4) === stats.last.slice(0, 4)
      ? stats.first.slice(0, 4)
      : `${stats.first.slice(0, 4)}–${stats.last.slice(0, 4)}`;
  return (
    <div className="bx-panel bx-hx-sum">
      <div className="bx-hx-big">
        <b>{percent(t)}</b>
        <span>
          Score over {count(games)} {games === 1 ? "game" : "games"}
        </span>
      </div>
      <div className="bx-hx-split">
        <Bar t={t} />
        <Wdl t={t} />
      </div>
      <div className="bx-hx-figs">
        {stats.peak ? (
          <span>
            <b>{stats.peak[0]}</b>
            <small>Peak classical, {monthOf(stats.peak[1])}</small>
          </span>
        ) : null}
        {/* A colour with no games (the list narrowed to the other) says nothing. */}
        {(["White", "Black"] as const).map((c, i) =>
          stats.colours[i]![0] ? (
            <span key={c}>
              <b>{percent(stats.colours[i]!)}</b>
              <small>With {c}</small>
            </span>
          ) : null,
        )}
        <span>
          <b>{span}</b>
          <small>On record</small>
        </span>
      </div>
      {marked ? (
        <p className="bx-hx-marked">
          {marked} {marked === 1 ? "exhibition game" : "exhibition games"} not counted
        </p>
      ) : null}
    </div>
  );
}
