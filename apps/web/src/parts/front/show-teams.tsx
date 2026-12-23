import { Eye } from "lucide-react";
import { nameSides } from "~/viewer/prefs";

/** Where the viewer hides who came through: says who plays, and leaves the score hidden. */
export function ShowTeams({ id }: { id: string }) {
  return (
    <button type="button" className="bx-btn" data-k="quiet" onClick={() => nameSides(id)}>
      <Eye size={15} aria-hidden />
      Show who plays
    </button>
  );
}
