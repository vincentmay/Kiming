import { Link } from "@tanstack/react-router";
import { RotateCw, Search } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { Moment } from "~/ui/sky/sky";

/** Something could not be loaded: say so plainly, and offer the one thing that might help. */
export function Problem({
  title = "This could not be loaded.",
  children,
  onRetry,
}: {
  title?: string;
  children?: ReactNode;
  onRetry?: () => void;
}) {
  // An answer that fails again at once would look as if the press had done nothing.
  const [trying, setTrying] = useState(false);
  useEffect(() => {
    if (!trying) return;
    const timer = setTimeout(() => setTrying(false), 600);
    return () => clearTimeout(timer);
  }, [trying]);
  return (
    <Moment
      alert
      className="bx-problem"
      title={title}
      action={
        onRetry ? (
          <button
            type="button"
            className="bx-btn"
            data-k="main"
            aria-busy={trying}
            onClick={() => {
              setTrying(true);
              onRetry();
            }}
          >
            <RotateCw size={16} aria-hidden />
            {trying ? "Trying…" : "Try again"}
          </button>
        ) : (
          <Link to="/search" className="bx-btn" data-k="main">
            <Search size={16} aria-hidden />
            Search
          </Link>
        )
      }
    >
      {children ?? "The connection may be down, or the source did not answer."}
    </Moment>
  );
}
