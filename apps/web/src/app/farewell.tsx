import { Check } from "lucide-react";
import { useEffect, useState } from "react";
import { useFarewell } from "~/viewer/account/delete";

/** How long the frame says the account is gone. */
const SHOWN = 6000;

/**
 * Once an account is deleted: a word at the top of Live that it is gone, which leaves by itself
 * or at a tap. Mounted once, in the frame.
 */
export function Farewell() {
  const [shown, done] = useFarewell();
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    if (!shown) return;
    setLeaving(false);
    const leave = setTimeout(() => setLeaving(true), SHOWN);
    return () => clearTimeout(leave);
  }, [shown]);
  if (!shown) return null;
  return (
    <div className="bx-bye" role="status" data-leaving={leaving || undefined}>
      <button
        type="button"
        className="bx-bye-in"
        aria-label="Your account is deleted. Close"
        onClick={() => setLeaving(true)}
        onAnimationEnd={(event) => {
          if (event.animationName === "bx-bye-out") done();
        }}
      >
        <span className="bx-bye-mark" aria-hidden>
          <Check size={17} strokeWidth={2.6} />
        </span>
        <span>
          <b>Your account is deleted</b>
          <small>Everything it held is gone.</small>
        </span>
      </button>
    </div>
  );
}
