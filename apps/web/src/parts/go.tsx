import { Link } from "@tanstack/react-router";
import type { HTMLAttributes, ReactNode } from "react";
import type { Follow } from "@bearing/domain";

/**
 * A link to the page of a team, a player, an event or an organisation. Whole games have no
 * page of their own, so for those it is plain text.
 */
export function Go({
  to,
  children,
  ...rest
}: {
  to: Pick<Follow, "kind" | "id">;
  children?: ReactNode;
  // Whatever else is said of it (a class, a label, a state the styles answer to) goes on the link.
} & Pick<HTMLAttributes<HTMLElement>, "className" | "style" | "aria-label" | "aria-live">) {
  if (to.kind === "team")
    return (
      <Link to="/team/$teamId" params={{ teamId: to.id }} {...rest}>
        {children}
      </Link>
    );
  if (to.kind === "player")
    return (
      <Link to="/player/$playerId" params={{ playerId: to.id }} {...rest}>
        {children}
      </Link>
    );
  if (to.kind === "tournament")
    return (
      <Link to="/tournament/$tournamentId" params={{ tournamentId: to.id }} {...rest}>
        {children}
      </Link>
    );
  if (to.kind === "organization")
    return (
      <Link to="/org/$orgId" params={{ orgId: to.id }} {...rest}>
        {children}
      </Link>
    );
  return <span {...rest}>{children}</span>;
}
