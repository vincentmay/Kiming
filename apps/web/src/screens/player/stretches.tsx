import type { Atlas, Tenure } from "@bearing/domain";
import { Go } from "~/parts/go";
import { Role } from "~/parts/marks/champion";
import { Disc } from "~/parts/marks/disc";
import { useFold } from "~/ui/kept";
import { More } from "~/ui/more";
import { sideOf } from "~/view/side";
import { startDay, startUnknown } from "~/view/tenure";
import { DAY } from "@bearing/domain/days";

/**
 * A player's career as its stretches, the latest first: the team, the role there, and the years
 * from the first to the last ("2018–now"). Only the years are said: whether a day is a join or a
 * first match on record is the team page's to tell. A start that is only where Kiming's records
 * begin is left open ("until 2022").
 */
export function Stretches({ atlas, tenures }: { atlas: Atlas; tenures: Tenure[] }) {
  const [all, setAll] = useFold("stretches");
  const year = (day: string) => day.slice(0, 4);
  const came = (t: Tenure) => {
    const start = startDay(t);
    return !!start && tenures.some((o) => o.team !== t.team && !!o.to && o.to <= start);
  };
  // A few days beside the team they play for (an all-star side, a guest at a show match) is no
  // step of a career.
  const guest = (t: Tenure) => {
    const start = startDay(t);
    return (
      !!t.to &&
      (startUnknown(t, came(t)) || !start || Date.parse(t.to) - Date.parse(start) < 60 * DAY) &&
      tenures.some(
        (o) =>
          o.team !== t.team &&
          (startDay(o) ?? "9999") <= (start ?? t.to!) &&
          (o.to ?? "9999") >= t.to!,
      )
    );
  };
  const rows = tenures
    .filter((t) => !guest(t))
    .map((t) => {
      const start = startUnknown(t, came(t)) ? undefined : startDay(t);
      const from = start ? year(start) : undefined;
      const to = t.to ? year(t.to) : "now";
      return {
        t,
        at: t.to ?? "9999",
        years: from ? (from === to ? from : `${from}–${to}`) : t.to ? `until ${to}` : "now",
      };
    })
    .sort(
      (x, y) =>
        y.at.localeCompare(x.at) || (startDay(y.t) ?? "").localeCompare(startDay(x.t) ?? ""),
    );
  // One stretch, still going on, is what the top card says already.
  if (!rows.length || (rows.length === 1 && !rows[0]!.t.to)) return null;
  const shown = all ? rows : rows.slice(0, 5);
  return (
    <>
      <h2 className="bx-h2">
        Career
        {rows.length > 5 ? (
          <More open={all} count={rows.length} onClick={() => setAll(!all)} />
        ) : null}
      </h2>
      <div className="bx-panel bx-pl-car">
        {shown.map(({ t, years }) => {
          const side = sideOf(atlas, t.team);
          return (
            <Go key={t.id} to={{ kind: "team", id: t.team }} className="bx-pl-st">
              <Disc side={side} size={30} />
              <b>{side.name}</b>
              {t.role ? <Role role={t.role} /> : <span />}
              <span className="bx-pl-yrs">{years}</span>
            </Go>
          );
        })}
      </div>
    </>
  );
}
