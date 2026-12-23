import { ArrowRight, Check, X } from "lucide-react";
import type { Atlas } from "@bearing/domain";
import { bandOf, type StepRead } from "@bearing/domain/seasons";
import { Go } from "~/parts/go";
import { Disc } from "~/parts/marks/disc";
import { plainName, sideOf, standIn } from "~/view/side";
import { leadWords } from "./words";

/** A team's name, whether Kiming has the team or only its name from a source. */
export function Who({
  atlas,
  id,
  size = 22,
  tight = false,
}: {
  atlas: Atlas;
  id: string;
  size?: number;
  /** Little room: a long name by its short tag. */
  tight?: boolean;
}) {
  const c = atlas.competitor(id);
  if (!c)
    return (
      <span className="bx-se-who">
        <Disc side={standIn({ name: id, image: undefined, person: false })} size={size} />
        <b>{id}</b>
      </span>
    );
  const side = sideOf(atlas, id);
  return (
    <Go to={{ kind: c.kind, id }} className="bx-se-who">
      <Disc side={side} size={size} />
      <b>{tight ? side.label : plainName(atlas, id)}</b>
    </Go>
  );
}

export function StatusMark({ k }: { k: string }) {
  if (k === "go")
    return (
      <i className="bx-fate" data-k="go" aria-hidden>
        <Check size={12} strokeWidth={3} />
      </i>
    );
  if (k === "stop")
    return (
      <i className="bx-fate" data-k="out" aria-hidden>
        <X size={12} strokeWidth={3} />
      </i>
    );
  return <i className="bx-se-dot" data-k={k} aria-hidden />;
}

/** The bands of a step and what each leads to, as a row of chips. */
export function LeadChips({ step }: { step: Pick<StepRead, "rule"> }) {
  const leads = step.rule.leads;
  if (!leads.length) return null;
  return (
    <div className="bx-se-leads">
      {leads.map((lead, i) => (
        <span
          key={i}
          className="bx-se-chip"
          data-k="go"
          data-long={lead.uncertain ? "" : undefined}
        >
          <b>{bandOf(lead)}</b>
          <ArrowRight size={12} aria-hidden />
          {leadWords(lead)}
          {/* What is not settled about a place is said, not kept behind a sign. */}
          {lead.uncertain ? <i className="bx-hush">{lead.uncertain}</i> : null}
        </span>
      ))}
    </div>
  );
}
