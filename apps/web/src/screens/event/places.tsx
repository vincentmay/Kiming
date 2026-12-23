import { Star } from "lucide-react";
import { type EventRead, money, ordinal, type Tournament } from "@bearing/domain";
import { Go } from "~/parts/go";
import { Disc } from "~/parts/marks/disc";
import { Flag } from "~/parts/marks/flag";
import { Later } from "~/parts/score/score";
import { boardsMissing } from "~/parts/stages/standings/read";
import { type FactIn, Meta } from "~/ui/facts";
import { useFold } from "~/ui/kept";
import { ShowAll } from "~/ui/show-all";
import type { Board } from "~/view/board";
import { keepsResults } from "~/view/match";
import { plainName, sideOf } from "~/view/side";
import { fateOf, wayOf } from "./yours";

/** How many of a large field are shown before the rest is asked for, on a phone and wide. */
const ENTRANTS = 16;

const ENTRANTS_WIDE = 40;

interface Place {
  place: string;
  rank: number;
  ids: string[];
  prize?: number;
  leadsTo?: string;
  /** How many in the place are kept from the viewer, who has a result of theirs to watch. */
  withheld?: number;
}

/**
 * The final places: what the source lists (with the prize money), filled in and carried on by
 * what the last stage's matches say. A source often names only the winner; a bracket knows who
 * lost the final, who lost the semifinals and so on down.
 */
export function placesOf(t: Tournament, event: EventRead | undefined): Place[] {
  const rows = new Map<number, Place>();
  for (const p of t.placements ?? [])
    rows.set(p.rank, {
      place: p.place,
      rank: p.rank,
      ids: [...p.competitorIds],
      prize: p.prize,
      leadsTo: p.leadsTo,
      withheld: p.withheld,
    });
  // An open of which only some boards were broadcast: who finished where cannot be told from them.
  if (event?.steps.some((s) => s.pools.some(boardsMissing)))
    return [...rows.values()].sort((x, y) => x.rank - y.rank);
  const last = event?.steps.at(-1);
  // An open over, whose organiser published its final table: every place is the organiser's.
  const final = last?.pools.length === 1 ? last.pools[0] : undefined;
  if (final?.table?.official && final.state === "done" && !t.placements?.length) {
    for (const row of final.table.rows) {
      const place = rows.get(row.rank) ?? { place: ordinal(row.rank), rank: row.rank, ids: [] };
      place.ids.push(row.competitorId);
      rows.set(row.rank, place);
    }
    return [...rows.values()].sort((x, y) => x.rank - y.rank);
  }
  for (const pool of last?.pools ?? []) {
    for (const [id, fate] of Object.entries(pool.fates)) {
      if (!fate.place) continue;
      const rank = Number.parseInt(fate.place, 10);
      const row = rows.get(rank) ?? { place: fate.place, rank, ids: [] };
      if (!row.ids.includes(id)) row.ids.push(id);
      rows.set(rank, row);
    }
  }
  // Whoever never reached the last stage comes after everyone who did, in the order of the
  // stages: those left behind in one share the places it decides, or have its table's order.
  const had = new Set([...rows.values()].flatMap((r) => r.ids));
  // Not where the source goes further itself, or knows a place that nobody is named for.
  const whole = had.size > 0 && [...rows.keys()].every((rank) => rank <= had.size);
  if (whole && event?.steps.every((s) => s.state === "done")) {
    for (const step of event.steps.slice(0, -1).reverse()) {
      const left = [...new Set(step.pools.flatMap((p) => p.field))].filter((id) => !had.has(id));
      if (!left.length) continue;
      const order = step.pools.length === 1 ? step.pools[0]!.table?.rows : undefined;
      const ranked = order?.filter((r) => left.includes(r.competitorId)) ?? [];
      const from = had.size + 1;
      if (ranked.length === left.length)
        for (const [i, row] of ranked.entries())
          rows.set(from + i, { place: ordinal(from + i), rank: from + i, ids: [row.competitorId] });
      else {
        const to = had.size + left.length;
        const place = to > from ? `${ordinal(from)}–${ordinal(to)}` : ordinal(from);
        rows.set(from, { place, rank: from, ids: left });
      }
      for (const id of left) had.add(id);
    }
  }
  return [...rows.values()].sort((x, y) => x.rank - y.rank);
}

/** A group of the field: a place with its prize, or those still in it, or the rest. */
interface Group {
  key: string;
  label: string;
  ids: string[];
  prize?: string;
  leadsTo?: string;
  withheld?: number;
  first?: boolean;
}

/**
 * Everyone in the event, as one list. While it runs, by who is still in it and who is out; once
 * it is over, by the place they finished in, with its prize money. Each says how far they went.
 * What the viewer follows is marked.
 */
export function Field({
  ids,
  board,
  event,
  places,
  t,
  status,
  wide,
}: {
  ids: string[];
  board: Board;
  event: EventRead | undefined;
  places: Place[];
  t: Tournament;
  status: "upcoming" | "live" | "completed";
  wide: boolean;
}) {
  const { atlas } = board;
  const [all, setAll] = useFold("field");
  // Results kept hidden: who is out, how each did and what place they took would tell them.
  const hiding = keepsResults(atlas.matchesOf(t.id));
  const over = status === "completed" && !hiding;
  const team = atlas.discipline(t.discipline).competitor === "team";
  const fates = new Map(ids.map((id) => [id, fateOf(event, id)]));
  const rating = (id: string) => atlas.player(id)?.rating?.value ?? 0;
  // In a league of teams, which one each player sits for.
  const teamOf = new Map(
    (t.teams ?? []).flatMap((one) => one.playerIds.map((id) => [id, one.name] as const)),
  );
  const rankOf = new Map(places.flatMap((p) => p.ids.map((id) => [id, p.rank] as const)));
  // Whoever the viewer follows first; then by how far they got, players by their rating, as an
  // open lists them.
  const sorted = (list: string[]) =>
    [...list].sort(
      (x, y) =>
        Number(atlas.followsCompetitor(y)) - Number(atlas.followsCompetitor(x)) ||
        (rankOf.get(x) ?? 999) - (rankOf.get(y) ?? 999) ||
        rating(y) - rating(x),
    );
  const placed = new Set(places.flatMap((p) => p.ids));
  // Listed by the source, but in no match once the first step is over: a withdrawal or a team
  // replaced, never still in.
  const drawn = new Set(event?.steps.flatMap((s) => s.pools.flatMap((p) => p.field)));
  const begun = drawn.size > 0 && event?.steps[0]?.state === "done";
  const absent = begun ? ids.filter((id) => !placed.has(id) && !drawn.has(id)) : [];
  const gone = (id: string) => fates.get(id)?.state === "out";
  // An event that puts people out (a bracket, a Swiss by record, heats) has those still in it;
  // a league or an open keeps everyone to the end.
  const sifts =
    ids.some(gone) ||
    !!event?.steps.some((s) => s.pools.some((p) => ["tree", "records", "heats"].includes(p.shape)));
  let groups: Group[];
  if (over) {
    const rest = ids.filter((id) => !placed.has(id) && !absent.includes(id));
    groups = [
      ...places
        .filter((p) => p.ids.length || p.withheld || p.prize)
        .map((p) => ({
          key: p.place,
          label: p.place,
          ids: p.ids,
          prize: p.prize && t.prize ? money(p.prize, t.prize.currency) : undefined,
          leadsTo: p.leadsTo,
          withheld: p.withheld,
          first: p.rank === 1,
        })),
      ...(rest.length
        ? [{ key: "rest", label: places.length ? "Also took part" : "", ids: sorted(rest) }]
        : []),
    ];
  } else {
    // A place already settled (the losers of the semifinals) is one who is out; the prize of
    // each place is in the table of prizes, once, not a heading for every place here.
    const here = ids.filter((id) => !absent.includes(id));
    const out =
      status === "upcoming" || hiding ? [] : here.filter((id) => gone(id) || placed.has(id));
    const still = here.filter((id) => !out.includes(id));
    groups = [
      ...(still.length
        ? [
            {
              key: "in",
              label: sifts && status !== "upcoming" && !hiding ? "Still in" : "Taking part",
              ids: sorted(still),
            },
          ]
        : []),
      ...(out.length ? [{ key: "out", label: "Out", ids: sorted(out) }] : []),
    ];
  }
  if (absent.length) groups.push({ key: "absent", label: "Did not play", ids: sorted(absent) });
  // A field of a hundred is a wall of names: the first few, and the rest at a press.
  const first = wide ? ENTRANTS_WIDE : ENTRANTS;
  const count = groups.reduce((n, g) => n + g.ids.length, 0);
  const long = count > first + 6;
  let left = long && !all ? first : Number.POSITIVE_INFINITY;
  return (
    <div className="bx-panel bx-e-field">
      {groups.map((g) => {
        if (left <= 0) return null;
        const shown = g.ids.slice(0, left);
        left -= shown.length;
        return (
          <section
            key={g.key}
            className="bx-e-fg"
            data-first={g.first ? "" : undefined}
            // A place of one, with nothing more to say of it, is a line: the place beside them.
            data-one={
              g.ids.length === 1 && !g.prize && !g.leadsTo && !g.withheld && placed.has(g.ids[0]!)
                ? ""
                : undefined
            }
          >
            {/* One group of everyone needs no name over it. */}
            {g.label ? (
              <div className="bx-e-fgh">
                <b>{g.label}</b>
                {g.leadsTo ? <small>{g.leadsTo}</small> : null}
                <em>{g.prize ?? ""}</em>
              </div>
            ) : null}
            <div className="bx-e-fgl">
              {Array.from({ length: g.withheld ?? 0 }, (_, i) => (
                <span key={`kept${i}`} className="bx-e-fr">
                  <Later size="s" />
                </span>
              ))}
              {shown.map((id) => {
                const c = atlas.competitor(id);
                if (!c) return null;
                const fate = fates.get(id);
                // Before the first match there is no way to tell of: sixteen times "0–0" says
                // nothing.
                const way = status === "upcoming" || hiding ? [] : wayOf(event, id);
                const said: FactIn[] = way.length
                  ? way
                  : [
                      teamOf.get(id),
                      hiding
                        ? ""
                        : fate?.place && !over
                          ? fate.place
                          : fate?.state === "through"
                            ? `Through${fate.to ? ` to ${fate.to}` : ""}`
                            : "",
                    ];
                const mine = atlas.followsCompetitor(id);
                return (
                  <Go
                    key={id}
                    to={{ kind: c.kind, id }}
                    className="bx-e-fr"
                    data-k={g.key === "out" ? "out" : g.first ? "won" : undefined}
                  >
                    <Disc side={sideOf(atlas, id)} size={34} />
                    <span className="bx-e-frt">
                      <b>
                        <span>{plainName(atlas, id)}</span>
                        {c.kind === "player" ? <Flag country={c.country} /> : null}
                        {mine ? (
                          <Star size={13} className="bx-e-mine" aria-label="You follow" />
                        ) : null}
                      </b>
                      {said.some(Boolean) ? (
                        <small>
                          <Meta wrap facts={said} />
                        </small>
                      ) : null}
                    </span>
                    {c.kind === "player" && rating(id) ? <em>{rating(id)}</em> : null}
                  </Go>
                );
              })}
            </div>
          </section>
        );
      })}
      {long ? (
        <ShowAll open={all} onChange={setAll} count={count} what={team ? "teams" : "players"} />
      ) : null}
    </div>
  );
}

/** Places listed before the rest is asked for. */
const PLACES = 12;

/**
 * The places of the event, a line each, with who finished there and what it pays: while it
 * runs, the places that are paid, filled in as teams go out; once it is over, all of them.
 */
export function Places({
  places,
  t,
  board,
  over,
  of,
}: {
  /** The event's name, where the page shows a part of it these are not the places of. */
  of?: string;
  places: Place[];
  t: Tournament;
  board: Board;
  over: boolean;
}) {
  const { atlas } = board;
  const [all, setAll] = useFold("places");
  // A place kept back with its result says nothing without a prize or something it leads to.
  const rows = places.filter((p) => p.prize || (over && p.ids.length));
  if (!rows.length) return null;
  return (
    <>
      <h2 className="bx-h2">
        {over ? "Final places" : "Prize money"}
        {/* Beside a stage that is not the last: whose places these are. */}
        {over && of ? <small>{of}</small> : null}
      </h2>
      <div className="bx-panel bx-e-pz">
        {(all || rows.length <= PLACES + 2 ? rows : rows.slice(0, PLACES)).map((p) => (
          <div key={p.place} className="bx-e-pzr" data-first={p.rank === 1 ? "" : undefined}>
            <b>{p.place}</b>
            <span>
              {p.ids.map((id) => (
                <Go key={id} to={{ kind: atlas.competitor(id)?.kind ?? "team", id }}>
                  <Disc side={sideOf(atlas, id)} size={20} />
                  {plainName(atlas, id)}
                </Go>
              ))}
              {p.leadsTo ? <small>{p.leadsTo}</small> : null}
            </span>
            <em className="bx-num">
              {p.prize && t.prize ? money(p.prize, t.prize.currency) : null}
              {p.prize && /[–-]/.test(p.place) ? <small> each</small> : null}
            </em>
          </div>
        ))}
        {rows.length > PLACES + 2 ? (
          <ShowAll open={all} onChange={setAll} count={rows.length} what="places" />
        ) : null}
      </div>
    </>
  );
}
