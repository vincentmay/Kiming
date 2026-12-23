import type { Tournament } from "@bearing/domain";
import { useEffect, useState } from "react";

/** The colour found in each mark, by address; null where it has none to speak of. */
const found = new Map<string, string | null>();

const hex = (n: number) => Math.round(n).toString(16).padStart(2, "0");

/** The colour a mark is mostly drawn in, leaving out its blacks, whites and greys. */
function colourIn(img: HTMLImageElement): string | null {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 32;
    const pen = canvas.getContext("2d", { willReadFrequently: true });
    if (!pen) return null;
    pen.drawImage(img, 0, 0, 32, 32);
    const { data } = pen.getImageData(0, 0, 32, 32);
    let [r, g, b, weight, seen] = [0, 0, 0, 0, 0];
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3]! < 128) continue;
      seen++;
      const [x, y, z] = [data[i]!, data[i + 1]!, data[i + 2]!];
      const chroma = Math.max(x, y, z) - Math.min(x, y, z);
      if (chroma < 60) continue;
      r += x * chroma;
      g += y * chroma;
      b += z * chroma;
      weight += chroma;
    }
    // A mark with only a speck of colour in it is a black-and-white mark.
    if (!seen || weight / seen < 12) return null;
    return `#${hex(r / weight)}${hex(g / weight)}${hex(b / weight)}`;
  } catch {
    // A picture that may not be read gives no colour.
    return null;
  }
}

function plain(colour: string | undefined): boolean {
  const m = /^#([0-9a-f]{6})$/i.exec(colour ?? "");
  if (!m?.[1]) return true;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(m[1]!.slice(i, i + 2), 16)) as [
    number,
    number,
    number,
  ];
  return Math.max(r, g, b) - Math.min(r, g, b) < 40;
}

/**
 * An event's own colour: the one it is given, or else the one its mark is drawn in. It lights
 * the sky of the event's top card, the way a team's colour does on a match. Undefined where
 * the event has neither, and the sky stays as the hour makes it.
 */
export function useEventColour(t: Tournament | undefined): string | undefined {
  const given = t?.colors && !plain(t.colors.primary) ? t.colors.primary : undefined;
  const image = given ? undefined : t?.image;
  const [, redraw] = useState(0);
  useEffect(() => {
    if (!image || found.has(image)) return;
    let gone = false;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    img.onload = () => {
      found.set(image, colourIn(img));
      if (!gone) redraw((n) => n + 1);
    };
    img.onerror = () => found.set(image, null);
    img.src = image;
    return () => {
      gone = true;
    };
  }, [image]);
  return given ?? (image ? (found.get(image) ?? undefined) : undefined);
}
