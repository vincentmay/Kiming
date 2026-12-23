const ENDING = ["th", "st", "nd", "rd"];

/** "1st", "22nd"; nothing for 0, which is no place. */
export const ordinal = (n: number) =>
  n ? `${n}${ENDING[n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? "th"}` : "";

/** A name as it is compared where two sources write it with other marks: "ESL Pro League: S23". */
export const bareName = (name: string): string =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** A name down to its letters and digits, for two sources that write it with other marks. */
export const lettersOf = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]/g, "");

/** A team's name the same way, without its accents and the words any team may carry ("Esports"). */
export const teamLettersOf = (name: string): string =>
  lettersOf(
    name
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/\b(team|esports?|gaming|club)\b/g, ""),
  );

/** The days of the week and the months as they are written here, short; both from the first. */
export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
