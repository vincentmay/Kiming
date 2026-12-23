export const counted = (n: number, one: string) =>
  `${n} ${one}${n === 1 ? "" : one === "match" ? "es" : "s"}`;
