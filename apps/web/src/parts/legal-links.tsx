import { Link } from "@tanstack/react-router";
import { ChevronRight, Landmark, ShieldCheck } from "lucide-react";

/** The two legal pages, as a panel of links: at the foot of Settings. */
export function LegalLinks() {
  return (
    <nav className="bx-panel bx-legal-links" aria-label="Legal">
      <Link to="/privacy">
        <ShieldCheck size={18} aria-hidden />
        <span>Privacy policy</span>
        <ChevronRight size={18} aria-hidden />
      </Link>
      <Link to="/imprint">
        <Landmark size={18} aria-hidden />
        <span>Imprint</span>
        <ChevronRight size={18} aria-hidden />
      </Link>
    </nav>
  );
}
