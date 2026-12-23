import { DAY } from "@bearing/domain/days";

/**
 * A player Lichess had no picture of is asked again after this long: Lichess adds pictures of
 * FIDE players all the time (a picture of Brandon Jacobson came after he was first asked).
 */
const FACES_AGAIN = 60 * DAY;

/** Whether a player asked about before is due to be asked again (`face:<key>` notes). */
export function faceDue(
  note: { hash: string; _creationTime: number } | null,
  now: number,
): boolean {
  if (!note) return true;
  if (!note.hash.startsWith("none")) return false;
  // "none:<when>"; the first notes said only "none", and were written when they were asked.
  const at = Number(note.hash.split(":")[1]) || note._creationTime;
  return now - at > FACES_AGAIN;
}
