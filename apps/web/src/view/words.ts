export const thousands = (n: number) => `${(n / 1000).toFixed(1)}k`;

/** A count as it is written everywhere on the page: "5,088". */
export const count = (n: number) => n.toLocaleString("en-GB");

/** "1 game", "8 matches", "1,204 games". */
export const counted = (n: number, one: string, many = one === "match" ? "matches" : `${one}s`) =>
  `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/** With a capital first letter. */
export const capital = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);
