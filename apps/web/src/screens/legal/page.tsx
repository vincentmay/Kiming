import "./legal.css";

import type { ReactNode } from "react";
import { Back } from "~/parts/back";
import { CardSky } from "~/ui/sky/sky";
import { TopCard } from "~/ui/sky/top-card";
import { isPlaceholder, OPERATOR } from "./operator";

/** One value of the operator's, marked plainly while it is still a placeholder. */
function Fill({ value }: { value: string }) {
  return isPlaceholder(value) ? <mark className="bx-legal-fill">{value}</mark> : <>{value}</>;
}

/** The operator's email, as a link once it is known. */
export function Mail() {
  const email = OPERATOR.EMAIL;
  return isPlaceholder(email) ? <Fill value={email} /> : <a href={`mailto:${email}`}>{email}</a>;
}

/** The operator's name and postal address, as a letter has it. */
export function Address() {
  return (
    <address className="bx-legal-address">
      <Fill value={OPERATOR.NAME} />
      <br />
      <Fill value={OPERATOR.STREET} />
      <br />
      <Fill value={OPERATOR.POSTCODE_CITY} />
      <br />
      <Fill value={OPERATOR.COUNTRY} />
    </address>
  );
}

/** A legal page: the way back, the sky card with its title, then its sections. */
export function LegalPage({
  icon,
  title,
  line,
  children,
}: {
  icon: ReactNode;
  title: string;
  line: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="bx-page-set bx-set bx-legal">
      <Back />
      <TopCard className="bx-stage">
        <CardSky />
        <div className="bx-ent-in">
          <div className="bx-eh">
            <span className="bx-set-av" aria-hidden>
              {icon}
            </span>
            <div>
              <h1>{title}</h1>
              <p>{line}</p>
            </div>
          </div>
        </div>
      </TopCard>
      {children}
    </div>
  );
}

export function Section({
  title,
  id,
  children,
}: {
  title: string;
  id?: string;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id ? `${id}-h` : undefined}>
      <h2 className="bx-h2" id={id ? `${id}-h` : undefined}>
        {title}
      </h2>
      <div className="bx-panel bx-legal-text">{children}</div>
    </section>
  );
}

/** What is kept: its name, what it is and why, and for how long. */
export function Item({
  name,
  keep,
  children,
}: {
  name: string;
  keep: string;
  children: ReactNode;
}) {
  return (
    <div className="bx-legal-item">
      <dt>{name}</dt>
      <dd>
        {children}
        <span className="bx-legal-keep">{keep}</span>
      </dd>
    </div>
  );
}
