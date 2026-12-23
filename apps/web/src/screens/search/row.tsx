import { Check, Plus, Star } from "lucide-react";
import type { Follow } from "@bearing/domain";
import { useFollow } from "~/data/world/atlas";
import { Meta } from "~/ui/facts";
import type { Entry } from "./entries";

/** The name with what was typed picked out in it. */
function Marked({ text, query }: { text: string; query: string }) {
  const at = query ? text.toLowerCase().indexOf(query) : -1;
  if (at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <mark>{text.slice(at, at + query.length)}</mark>
      {text.slice(at + query.length)}
    </>
  );
}

/**
 * Follow or stop, beside a result: a star for a team, a player or an event; for a game, in My
 * games or not, which is interest and not news, so a check and no star.
 */
function FollowChip({
  follow,
  name,
  onDone,
}: {
  follow: Follow;
  name: string;
  onDone: () => void;
}) {
  const [on, toggle] = useFollow(follow);
  const game = follow.kind === "discipline";
  const Icon = !game ? Star : on ? Check : Plus;
  return (
    <button
      type="button"
      className="bx-fol"
      aria-pressed={on}
      aria-label={
        game
          ? on
            ? `Remove ${name} from My games`
            : `Add ${name} to My games`
          : on
            ? `Stop following ${name}`
            : `Follow ${name}`
      }
      onClick={() => {
        toggle();
        onDone();
      }}
    >
      <Icon size={15} aria-hidden />
      <span>{game ? "My games" : on ? "Following" : "Follow"}</span>
    </button>
  );
}

/** One result. */
export function ResultRow({
  entry,
  query,
  chosen,
  onPoint,
  onOpen,
  onFollowed,
}: {
  entry: Entry;
  /** What was typed, in small letters. */
  query: string;
  /** The one Enter opens. */
  chosen: boolean;
  onPoint: () => void;
  onOpen: () => void;
  onFollowed: () => void;
}) {
  return (
    <div className="bx-res" aria-selected={chosen} onPointerMove={onPoint}>
      {entry.href ? (
        <a
          href={entry.href}
          aria-label={entry.name}
          tabIndex={-1}
          onClick={(e) => {
            e.preventDefault();
            onOpen();
          }}
        />
      ) : null}
      {entry.disc}
      <span>
        <b>
          <Marked text={entry.name} query={query} />
        </b>
        <small>
          <Meta facts={entry.line} />
        </small>
      </span>
      {entry.follow ? (
        <FollowChip follow={entry.follow} name={entry.name} onDone={onFollowed} />
      ) : (
        <span />
      )}
    </div>
  );
}
