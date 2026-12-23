import { ChevronRight } from "lucide-react";

/** A day with nothing on it says so, and leads to one that has something (`to`). */
export function NoMatches({
  said,
  word,
  to,
  sayDay,
  onGo,
}: {
  said: string;
  word: string;
  to?: string;
  sayDay: (day: string) => string;
  onGo: (day: string) => void;
}) {
  return (
    <div className="bx-none">
      <p>{said}</p>
      {to ? (
        <button type="button" className="bx-btn" data-k="quiet" onClick={() => onGo(to)}>
          {`${word} ${sayDay(to)}`}
          <ChevronRight size={16} strokeWidth={2.4} aria-hidden />
        </button>
      ) : null}
    </div>
  );
}
