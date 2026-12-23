const ENDING = ["th", "st", "nd", "rd"];

/** "1st", "22nd"; nothing for 0, which is no place. */
export const ordinal = (n: number) =>
  n ? `${n}${ENDING[n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? "th"}` : "";
