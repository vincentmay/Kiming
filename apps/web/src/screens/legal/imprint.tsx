import { Link } from "@tanstack/react-router";
import { ChevronRight, Landmark, ShieldCheck } from "lucide-react";
import { Address, LegalPage, Mail, Section } from "./page";

export function Imprint() {
  return (
    <LegalPage
      icon={<Landmark size={30} />}
      title="Imprint"
      line="Impressum. Who runs Kiming, and how to reach them."
    >
      <Section title="Operator" id="operator">
        <p>Information under § 5 DDG:</p>
        <Address />
        <p>
          Email: <Mail />
        </p>
      </Section>
      <Section title="About Kiming" id="about">
        <p>
          Kiming is a private, non-commercial project. Its match data comes from the sources named
          at the foot of each match and event; it can be late or wrong. Links to other sites lead to
          content their operators are responsible for.
        </p>
      </Section>
      <nav className="bx-panel bx-legal-links" aria-label="Legal">
        <Link to="/privacy">
          <ShieldCheck size={18} aria-hidden />
          <span>Privacy policy</span>
          <ChevronRight size={18} aria-hidden />
        </Link>
      </nav>
    </LegalPage>
  );
}
