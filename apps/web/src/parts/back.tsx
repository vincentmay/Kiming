import { Link, useRouter } from "@tanstack/react-router";
import { ChevronLeft } from "lucide-react";
import { createContext, type ReactNode, useContext } from "react";
import { createPortal } from "react-dom";
import type { Follow } from "@bearing/domain";
import { useAtlas } from "~/data/world/atlas";
import { useBarSlot } from "~/ui/bar-slot";
import { nameOf, usePrevious } from "~/view/trail";
import { Go } from "./go";

/**
 * Back to where the viewer came from, named: the event they opened this player from, the match
 * they opened this team from. Opened directly, a page with a `parent` that it does not link to
 * itself leads back to that; any other shows no way back, since the lit tab in the frame is one.
 */
/** What a page belongs to, where the way back leads when the viewer did not come from it. */
type Parent = Pick<Follow, "kind" | "id"> | { kind: "ranking"; id: string };

export function Back({ parent }: { parent?: Parent }) {
  const slot = useBarSlot();
  const way = <Way parent={parent} />;
  // On a phone the copy in the top bar is the one shown (`kiming.css`), so that the way back
  // does not scroll away with the page.
  return (
    <>
      {way}
      {slot ? createPortal(way, slot) : null}
    </>
  );
}

/** True where Kiming's data could not be loaded: a page is then called by no name. */
export const NoData = createContext(false);

function Way({ parent }: { parent?: Parent }) {
  const previous = usePrevious();
  const bare = useContext(NoData);
  if (previous && bare) return <StepBack to={previous}>Back</StepBack>;
  return previous || parent ? <NamedWay previous={previous} parent={parent} /> : null;
}

function StepBack({ to, children }: { to: string; children: ReactNode }) {
  const router = useRouter();
  return (
    <a
      href={to}
      className="bx-back"
      onClick={(event) => {
        // A plain click steps back, so that the page returns as it was left; a click that
        // asks for a new tab is left to the browser.
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
        event.preventDefault();
        router.history.back();
      }}
    >
      <ChevronLeft size={18} />
      <span>{children}</span>
    </a>
  );
}

function NamedWay({ previous, parent }: { previous?: string; parent?: Parent }) {
  const atlas = useAtlas();
  if (previous) return <StepBack to={previous}>{nameOf(atlas, previous)}</StepBack>;
  if (parent?.kind === "ranking") {
    return (
      <Link to="/ranking/$discipline" params={{ discipline: parent.id }} className="bx-back">
        <ChevronLeft size={18} />
        <span>{nameOf(atlas, `/ranking/${parent.id}`)}</span>
      </Link>
    );
  }
  if (parent) {
    return (
      <Go to={parent} className="bx-back">
        <ChevronLeft size={18} />
        <span>{nameOf(atlas, `/${parent.kind}/${parent.id}`)}</span>
      </Go>
    );
  }
  return null;
}
