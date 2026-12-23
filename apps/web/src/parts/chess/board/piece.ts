/** A piece by its letter, as it is said. */
export const NAME: Record<string, string> = {
  k: "king",
  q: "queen",
  r: "rook",
  b: "bishop",
  n: "knight",
  p: "pawn",
};

/** A piece as one of the sets draws it: `set` is the name of a folder under /chessmen. */
export const pictureOf = (set: string, piece: string, white: boolean) =>
  `/chessmen/${set}/${white ? "w" : "b"}${piece.toUpperCase()}.svg`;
