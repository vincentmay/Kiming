import { Link } from "@tanstack/react-router";
import { Scale } from "lucide-react";
import type { ReactNode } from "react";

/**
 * The way in from a page: to compare this team, player or organisation with another, or two
 * that are about to meet. A button in the manner of Follow on a top card.
 */
export function CompareLink({
  a,
  b,
  org,
  className = "bx-btn bx-pp-follow",
  children = "Compare",
}: {
  a: string;
  b?: string;
  org?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <Link
      to="/compare"
      search={{ a, ...(b && b !== a && { b }), ...(org && { k: "org" as const }) }}
      className={className}
      data-k="quiet"
    >
      <Scale size={17} aria-hidden />
      <span className="bx-pp-fl">{children}</span>
    </Link>
  );
}
