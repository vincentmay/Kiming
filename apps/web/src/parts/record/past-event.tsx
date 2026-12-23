import { useNavigate } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import { useEventNamed } from "~/data/world/archive";

/**
 * The way to an event known only by its name, from before the weeks at hand: its page is asked
 * for when it is pressed. Where the store does not find it, the latest match played there opens.
 */
export function PastEvent({
  name,
  game,
  match,
  className,
  children,
}: {
  name: string;
  game: string;
  match: string;
  className: string;
  children: ReactNode;
}) {
  const find = useEventNamed();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className={className}
      aria-busy={busy || undefined}
      onClick={() => {
        if (busy) return;
        setBusy(true);
        void find(name, game).then((id) => {
          setBusy(false);
          return id
            ? navigate({ to: "/tournament/$tournamentId", params: { tournamentId: id } })
            : navigate({ to: "/match/$matchId", params: { matchId: match } });
        });
      }}
    >
      {children}
    </button>
  );
}
