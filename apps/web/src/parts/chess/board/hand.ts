import { type PointerEvent, type RefObject, useEffect, useRef, useState } from "react";
import type { Man } from "../men";
import type { Shape, Tint } from "./arrow";

/** Where a square stands on the board as it is turned: its column and row from the top left. */
export const seenFrom = (turned: boolean) => ({
  col: (square: number) => (turned ? 7 - (square % 8) : square % 8),
  row: (square: number) => (turned ? 7 - (square >> 3) : square >> 3),
});

/** A held key picks what a drawing is drawn in. */
const tintOf = (event: PointerEvent): Tint =>
  event.shiftKey
    ? "green"
    : event.altKey
      ? "blue"
      : event.ctrlKey || event.metaKey
        ? "red"
        : "amber";

/** A drawing added to those there; drawn twice, it is taken away again. */
const toggled = (shapes: Shape[], shape: Shape) =>
  shapes.some((s) => s.from === shape.from && s.to === shape.to)
    ? shapes.filter((s) => s.from !== shape.from || s.to !== shape.to)
    : [...shapes, shape];

/**
 * The viewer's hand on the board: which piece is picked or carried, what is drawn, and the pawn
 * asked what it becomes. A pointer picks a piece up the moment it is pressed, carries it under
 * itself, and sets it down where it is let go; two presses do the same, which is how a finger
 * does it without taking the page's scrolling away. The right button draws.
 */
export function useHand({
  root,
  men,
  turned,
  dests,
  onMove,
}: {
  root: RefObject<HTMLDivElement | null>;
  men: Man[];
  turned: boolean;
  dests: Map<number, number[]> | undefined;
  onMove: ((from: number, to: number) => void) | undefined;
}) {
  const [picked, setPicked] = useState<number>();
  /** The square a carried piece is over. */
  const [over, setOver] = useState<number>();
  const [shapes, setShapes] = useState<Shape[]>([]);
  const [drawing, setDrawing] = useState<Shape>();
  const [promoting, setPromoting] = useState<Shape>();
  const drag = useRef<{
    from: number;
    el: HTMLElement;
    home: string;
    x: number;
    y: number;
    moved: boolean;
    /** It was picked before this press: letting it go where it stands puts it down again. */
    again: boolean;
  }>(undefined);

  // What was picked or drawn belongs to the position it was picked or drawn on.
  const position = men.map((man) => (man.gone ? "" : `${man.id}:${man.square}`)).join();
  useEffect(() => {
    setPicked(undefined);
    setOver(undefined);
    setShapes([]);
    setPromoting(undefined);
  }, [position]);

  const { col, row } = seenFrom(turned);
  const squareAt = (event: { clientX: number; clientY: number }) => {
    const box = root.current!.getBoundingClientRect();
    const c = Math.max(0, Math.min(7, Math.floor(((event.clientX - box.left) / box.width) * 8)));
    const r = Math.max(0, Math.min(7, Math.floor(((event.clientY - box.top) / box.height) * 8)));
    return turned ? 63 - (r * 8 + c) : r * 8 + c;
  };
  const reach = picked === undefined ? undefined : dests?.get(picked);
  const standing = new Map(men.filter((man) => !man.gone).map((man) => [man.square, man]));

  /** Put the carried piece under the pointer: its middle where the pointer is. */
  const carry = (el: HTMLElement, event: { clientX: number; clientY: number }) => {
    const box = root.current!.getBoundingClientRect();
    const size = box.width / 8;
    const x = Math.max(
      -size / 2,
      Math.min(box.width - size / 2, event.clientX - box.left - size / 2),
    );
    const y = Math.max(
      -size / 2,
      Math.min(box.height - size / 2, event.clientY - box.top - size / 2),
    );
    // The lift is part of the same transform, after the move, so that it grows the piece
    // about its own middle and does not shift where it is.
    el.style.transform = `translate(${x}px, ${y}px) scale(1.08)`;
  };

  const move = (from: number, to: number): boolean => {
    setPicked(undefined);
    const piece = standing.get(from)?.piece.toLowerCase();
    // A pawn arriving on the last rank is asked what it becomes.
    if (piece === "p" && (to < 8 || to >= 56)) {
      setPromoting({ from, to });
      return false;
    }
    onMove?.(from, to);
    return true;
  };

  const down = (event: PointerEvent<HTMLDivElement>) => {
    const square = squareAt(event);
    if (event.button === 2) {
      event.currentTarget.setPointerCapture(event.pointerId);
      setPicked(undefined);
      setDrawing({ from: square, to: square, tint: tintOf(event) });
      return;
    }
    if (event.button !== 0) return;
    if (shapes.length) setShapes([]);
    if (promoting) return setPromoting(undefined);
    if (!dests || !onMove) return;
    if (picked !== undefined && picked !== square && reach?.includes(square)) {
      move(picked, square);
      return;
    }
    if (!dests.has(square)) return setPicked(undefined);
    const again = picked === square;
    setPicked(square);
    // A finger picks and places; carrying is left to the pointer, so the page still scrolls.
    if (event.pointerType === "touch") return;
    const el = root.current?.querySelector<HTMLElement>(`[data-man="${standing.get(square)?.id}"]`);
    if (!el) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      from: square,
      el,
      home: el.style.transform,
      x: event.clientX,
      y: event.clientY,
      moved: false,
      again,
    };
    // Picked up at once, and under the pointer from the first instant.
    el.dataset.held = "";
    el.style.transition = "none";
    carry(el, event);
    setOver(square);
  };

  const travel = (event: PointerEvent<HTMLDivElement>) => {
    if (drawing) {
      const to = squareAt(event);
      if (to !== drawing.to) setDrawing({ ...drawing, to });
      return;
    }
    const held = drag.current;
    if (!held) {
      // A hand over a piece that may move.
      if (dests && event.pointerType !== "touch")
        root.current?.toggleAttribute("data-grab", dests.has(squareAt(event)));
      return;
    }
    if (Math.hypot(event.clientX - held.x, event.clientY - held.y) >= 4) held.moved = true;
    carry(held.el, event);
    const square = squareAt(event);
    if (square !== over) setOver(square);
  };

  const up = (event: PointerEvent<HTMLDivElement>) => {
    if (drawing) {
      const shape = { ...drawing, to: squareAt(event) };
      setDrawing(undefined);
      setShapes((now) => toggled(now, shape));
      return;
    }
    const held = drag.current;
    drag.current = undefined;
    if (!held) return;
    setOver(undefined);
    delete held.el.dataset.held;
    const to = squareAt(event);
    const settle = () =>
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          held.el.style.transition = "";
        }),
      );
    if (to !== held.from && dests?.get(held.from)?.includes(to) && move(held.from, to)) {
      // Set down where it may go: it is there. It does not travel a second time.
      held.el.style.transform = `translate(${col(to) * 100}%, ${row(to) * 100}%)`;
      settle();
      return;
    }
    if (to === held.from) {
      // Let go where it stands: it is back on its square at once, and stays picked for a
      // second press, unless this was that second press.
      held.el.style.transform = held.home;
      settle();
      if (held.again && !held.moved) setPicked(undefined);
      return;
    }
    // Let go where it may not go: it returns to its square, and is seen to.
    held.el.style.transition = "";
    held.el.style.transform = held.home;
    setPicked(undefined);
  };

  return {
    picked,
    over,
    reach,
    standing,
    shapes,
    /** The drawing being made. */
    drawing,
    promoting,
    endPromotion: () => setPromoting(undefined),
    handlers: {
      onPointerDown: down,
      onPointerMove: travel,
      onPointerUp: up,
      onPointerCancel: up,
      onPointerLeave: () => root.current?.removeAttribute("data-grab"),
    },
  };
}
