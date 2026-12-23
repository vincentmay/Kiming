import type { PointerEvent } from "react";
import { winnerOf } from "@bearing/domain";
import { light } from "~/ui/sky/sky";
import type { Board } from "~/view/board";
import type { MatchView } from "~/view/match";
import type { SideView } from "~/view/side";
import { leadOf } from "./lead";

/** How far a side's colour reaches and how strong it is, as factors of the card's own measure. */
export function lights(view: MatchView): [[number, number], [number, number]] {
  const status = view.match.status;
  if (status === "finished") {
    const w = winnerOf(view.match);
    if (w === 0)
      return [
        [1.15, 1],
        [0.6, 0.16],
      ];
    if (w === 1)
      return [
        [0.6, 0.16],
        [1.15, 1],
      ];
    return [
      [0.8, 0.5],
      [0.8, 0.5],
    ];
  }
  if (status === "live") {
    const lead = leadOf(view);
    return [
      [1 + 0.24 * lead, 0.8 + 0.2 * lead],
      [1 - 0.24 * lead, 0.8 - 0.2 * lead],
    ];
  }
  // Before the start both wait.
  return [
    [0.8, 0.5],
    [0.8, 0.5],
  ];
}

/**
 * The colour a side gives the sky. A player's own signature, since in chess a side's colour is
 * that of its pieces; a team's own colour, even one too pale or too dark to draw on the page's
 * ground, since the sky is neither.
 */
export function toneOf(board: Board, side: SideView): string | undefined {
  const c = side.id ? board.atlas.competitor(side.id) : undefined;
  if (c?.kind === "player") return board.atlas.signature(c).primary;
  const own = c?.colors?.primary;
  if (own?.startsWith("#")) return own;
  return side.color.startsWith("#") ? side.color : undefined;
}

/**
 * The light each of a match's two sides gives the sky of a card it is drawn on (`CardSky`):
 * its colour, as far and as strong as the match stands for it. To spread on the side's mark.
 */
export function sideLights(
  view: MatchView,
  board: Board,
  reach = 560,
): [{ "data-light"?: string }, { "data-light"?: string }] {
  const [a, b] = view.sides;
  const [la, lb] = lights(view);
  return [
    a ? light(toneOf(board, a), reach * la[0], la[1]) : {},
    b ? light(toneOf(board, b), reach * lb[0], lb[1]) : {},
  ];
}

/**
 * Tells the card where the pointer is, for the light that follows it over the whole card, its
 * buttons included (`.bx-stretch` in the styles).
 */
export function glow(event: PointerEvent<HTMLElement>) {
  if (event.pointerType !== "mouse") return;
  const box = event.currentTarget.getBoundingClientRect();
  event.currentTarget.style.setProperty("--px", `${Math.round(event.clientX - box.left)}px`);
  event.currentTarget.style.setProperty("--py", `${Math.round(event.clientY - box.top)}px`);
}
