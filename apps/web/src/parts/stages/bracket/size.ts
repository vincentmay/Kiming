import type { SideView } from "~/view/side";

const TILE_MIN = 132;

/** Nor wider than a full name and a score sit well in. */
const TILE_MAX = 264;

/** How wide a plate wants to be when the rounds are moved sideways and two are shown at once. */
const TILE_WANT = 176;

/** How much of the next round shows at the edge, so that it is plain there is more that way. */
const PEEK = 36;

/** How large a bracket is drawn. */
export interface Size {
  /** The rounds side by side. */
  count: number;
  /** A plate's width, and the room between two rounds. */
  tileW: number;
  gutter: number;
  /** The width of the whole drawing, and whether that is more than there is room for. */
  canvas: number;
  wider: boolean;
  /** A plate has room for full names; a narrow column takes the short ones. */
  roomy: boolean;
}

/**
 * Every round side by side where they fit at a plate's least width. Where they do not, the
 * bracket moves sideways a round at a time, with as many whole rounds as fit at a good width
 * and the edge of the next one showing; squeezed plates that say "F..." tell nobody anything.
 */
export function sizeOf(
  count: number,
  width: number,
  /** The drawing has the page's whole width. */
  wide: boolean,
  /** Plates still to be played say a day and a time, and need more room beside the names. */
  timed: boolean,
): Size {
  // Six rounds side by side stand closer, so that none of them is out of sight.
  const gutter = !wide ? 16 : count > 5 ? 20 : 32;
  const least = timed ? TILE_WANT : TILE_MIN;
  const fits = count * least + gutter * (count - 1) <= width;
  // On a phone two rounds side by side leave no room for a name: there one round is shown whole,
  // with its teams' full names, and a good part of the next beside it.
  const shown = Math.floor((width - PEEK + gutter) / (TILE_WANT + gutter));
  const tileW = Math.min(
    TILE_MAX,
    fits
      ? (width - gutter * (count - 1)) / count
      : shown < 2
        ? Math.max(160, width * 0.64)
        : Math.max(TILE_MIN, (width - PEEK - gutter * (shown - 1)) / shown),
  );
  const canvas = count * tileW + gutter * (count - 1);
  return {
    count,
    tileW,
    gutter,
    canvas,
    wider: !!width && canvas > width + 1,
    roomy: tileW >= 160,
  };
}

/** Letters a name has room for beside its mark, its figure and a sign. */
export const lettersIn = ({ tileW }: Size) => Math.floor((tileW - 84) / 7.3);

/** A side's name as a plate has room for it; `taken`: something else stands beside it. */
export function nameThatFits(size: Size, side: SideView, taken: boolean): string {
  // Capitals are wider: "BNK FEARX" takes the room of eleven letters.
  const long = side.name.length + (side.name.match(/[A-Z]/g)?.length ?? 0) * 0.25;
  return size.roomy && long <= lettersIn(size) - (taken ? 3 : 0)
    ? side.name
    : side.short || side.label;
}
