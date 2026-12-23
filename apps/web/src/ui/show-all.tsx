import { ChevronDown } from "lucide-react";
import { useRef } from "react";

/**
 * The end of a list that shows its first few: a press opens the rest in place, and another
 * closes it again. Closing a long list would leave the viewer far below it, so the button is
 * brought back to where the eye is.
 */
export function ShowAll({
  open,
  onChange,
  count,
  what,
}: {
  open: boolean;
  onChange: (open: boolean) => void;
  /** How many there are in all. */
  count: number;
  /** What they are, for the words on the button: "players", "games". */
  what?: string;
}) {
  const button = useRef<HTMLButtonElement>(null);
  return (
    <button
      ref={button}
      type="button"
      className="bx-e-all"
      aria-expanded={open}
      onClick={() => {
        onChange(!open);
        if (open)
          requestAnimationFrame(() => {
            const box = button.current?.getBoundingClientRect();
            if (box && (box.top < 0 || box.bottom > innerHeight))
              button.current?.scrollIntoView({ block: "center" });
          });
      }}
    >
      {open ? "Show fewer" : `Show all ${count}${what ? ` ${what}` : ""}`}
      <ChevronDown size={16} aria-hidden />
    </button>
  );
}
