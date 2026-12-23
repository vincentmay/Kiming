import { NAME, pictureOf } from "./piece";

const PIECES = ["q", "n", "r", "b"] as const;
export type Promoted = (typeof PIECES)[number];

/** What a pawn becomes, chosen beside the square it arrives on. */
export function Promotion({
  white,
  place: { col, row },
  set,
  onChoose,
}: {
  white: boolean;
  /** Where it arrives on the board as it is turned. */
  place: { col: number; row: number };
  set: string;
  onChoose: (piece: Promoted) => void;
}) {
  return (
    <div
      className="bx-promote"
      data-low={row === 7 ? "" : undefined}
      style={{ left: `${col * 12.5}%` }}
      onPointerDown={(event) => event.stopPropagation()}
    >
      {PIECES.map((kind) => (
        <button
          key={kind}
          type="button"
          aria-label={`Promote to a ${NAME[kind]}`}
          onClick={() => onChoose(kind)}
        >
          <img src={pictureOf(set, kind, white)} alt="" draggable={false} />
        </button>
      ))}
    </div>
  );
}
