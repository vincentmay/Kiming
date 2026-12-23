import { type ReactNode, useState } from "react";
import { countryName } from "@bearing/domain";
import { Flag } from "~/parts/marks/flag";

/** One fact of a top card: a value with its word under it, like the figures beside it. */
export interface Fact {
  label: string;
  value: ReactNode;
  /** A second side the fact turns to when pressed: an age, and the day of birth. */
  alt?: { label: string; value: ReactNode };
}

/** A fact with a second side, turned by a press. */
function TurningFact({ fact }: { fact: Fact & { alt: NonNullable<Fact["alt"]> } }) {
  const [turned, setTurned] = useState(false);
  const shown = turned ? fact.alt : fact;
  return (
    <button
      type="button"
      className="bx-pp-fact"
      aria-pressed={turned}
      title={`${fact.alt.label} ${typeof fact.alt.value === "string" ? fact.alt.value : ""}`}
      onClick={() => setTurned(!turned)}
    >
      <b>{shown.value}</b>
      <span>{shown.label}</span>
    </button>
  );
}

/** The facts of a top card as labelled pieces: two columns on a phone, a row where there is room. */
export function Facts({ facts }: { facts: (Fact | undefined | false)[] }) {
  const shown = facts.filter((f): f is Fact => !!f);
  if (!shown.length) return null;
  return (
    <div className="bx-pp-facts">
      {shown.map((f) =>
        f.alt ? (
          <TurningFact key={f.label} fact={f as Fact & { alt: NonNullable<Fact["alt"]> }} />
        ) : (
          <div key={f.label} className="bx-pp-fact">
            <b>{f.value}</b>
            <span>{f.label}</span>
          </div>
        ),
      )}
    </div>
  );
}

/** Where a team or player is from: the flag and the country's name. */
export function countryFact(country: string | undefined): Fact | undefined {
  const name = countryName(country);
  if (!name) return undefined;
  return {
    label: "Country",
    value: (
      <>
        <Flag country={country} />
        {name}
      </>
    ),
  };
}
