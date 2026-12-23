import { Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";

export interface Figure {
  value: ReactNode;
  label: string;
  /** The ranking the place is in, opened at the row of `at`. */
  to?: { discipline: string; kiming?: boolean; at?: string };
  /** A state under the label, as a chip (`TableMark`); `dim` greys the figure with it. */
  mark?: ReactNode;
  dim?: boolean;
}

/**
 * The large figures on a top card. A place in a ranking leads to the ranking: Kiming's rating
 * opens on Kiming's table where the game has another.
 */
export function Figures({ figs }: { figs: Figure[] }) {
  if (!figs.length) return null;
  return (
    <div className="bx-figs">
      {figs.map((f) =>
        f.to ? (
          <Link
            key={f.label}
            to="/ranking/$discipline"
            params={{ discipline: f.to.discipline }}
            search={{ by: f.to.kiming ? "kiming" : "official", ...(f.to.at && { at: f.to.at }) }}
            className="bx-fig-go"
            data-dim={f.dim ? "" : undefined}
          >
            <b>{f.value}</b>
            <span>
              {/* The chevron keeps to the label's last word, however the label wraps. */}
              {f.label.slice(0, f.label.lastIndexOf(" ") + 1)}
              <em className="bx-fig-end">
                {f.label.slice(f.label.lastIndexOf(" ") + 1)}
                <ChevronRight size={13} aria-hidden />
              </em>
            </span>
            {f.mark ? <i className="bx-fig-mark">{f.mark}</i> : null}
          </Link>
        ) : (
          <div key={f.label} data-dim={f.dim ? "" : undefined}>
            <b>{f.value}</b>
            <span>{f.label}</span>
            {f.mark ? <i className="bx-fig-mark">{f.mark}</i> : null}
          </div>
        ),
      )}
    </div>
  );
}
