import { Share } from "lucide-react";
import type { ReactNode } from "react";

/** One step of adding Kiming to the Home Screen: a piece of the screen, and what to tap. */
function Step({ picture, children }: { picture: ReactNode; children: ReactNode }) {
  return (
    <li>
      <span className="bx-hs-pic" aria-hidden>
        {picture}
      </span>
      <b>{children}</b>
    </li>
  );
}

/**
 * Adding Kiming to an iPhone's Home Screen, the step alerts need there: Safari's Share button,
 * the line "Add to Home Screen" in its menu, and Kiming among the apps, each drawn as it looks.
 */
export function HomeScreenSteps() {
  return (
    <ol className="bx-hs">
      <Step
        picture={
          <span className="bx-hs-bar">
            <span>‹</span>
            <span>›</span>
            <span data-on="">
              <Share size={15} />
            </span>
            <span>□</span>
          </span>
        }
      >
        Tap Share in Safari
      </Step>
      <Step
        picture={
          <span className="bx-hs-menu">
            <span>Copy</span>
            <span data-on="">Add to Home Screen</span>
            <span>Add Bookmark</span>
          </span>
        }
      >
        Choose Add to Home Screen
      </Step>
      <Step
        picture={
          <span className="bx-hs-home">
            <span />
            <span />
            <span />
            <span />
            <span />
            <img src="/apple-touch-icon.png" alt="" />
            <span />
            <span />
          </span>
        }
      >
        Open Kiming from there, and turn alerts on
      </Step>
    </ol>
  );
}
