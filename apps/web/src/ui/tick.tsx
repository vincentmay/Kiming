import { type CSSProperties, type ReactNode, useEffect, useState } from "react";

/**
 * True once the component has been on screen. Things that arrive after that (a dot, a new
 * score, the next match) animate in; what is there from the start does not.
 */
export function useReady(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  return ready;
}

/** Decides once, when it first appears, whether to play its entrance. */
export function Arrival({
  play,
  enter,
  className,
  children,
  ...rest
}: {
  play: boolean;
  enter: string;
  className?: string;
  children?: ReactNode;
  style?: CSSProperties;
  title?: string;
}) {
  const [on] = useState(play);
  const cls = [className, on ? enter : ""].filter(Boolean).join(" ");
  return (
    <i className={cls || undefined} {...rest}>
      {children}
    </i>
  );
}

/** A number that rises into place when it changes. */
export function Tick({ children }: { children: string }) {
  const ready = useReady();
  return <TickEl key={children} play={ready} text={children} />;
}

function TickEl({ play, text }: { play: boolean; text: string }) {
  const [on] = useState(play);
  return <span className={on ? "bx-tick" : undefined}>{text}</span>;
}

/**
 * What is found out about a mark by looking at it: `dim`, it would be lost on a dark ground;
 * `pale`, on a light one; `flat`, it is one dark shape and nothing else, so that it can be
 * shown in white on the sky. A dark mark that is not flat (a black plate with yellow letters)
 * drawn in white would be a white slab: it keeps its colours and stands on a plate instead.
 */
export interface Verdict {
  dim: boolean;
  pale: boolean;
  flat: boolean;
  /**
   * Whether it fills its whole frame, as a photograph or a banner does, where a mark has
   * clear ground around it. Not known where the picture may not be read.
   */
  solid?: boolean;
}

/** Whether a mark would be lost on a dark ground, or on a light one; worked out once each. */
const verdicts = new Map<string, Verdict>();

export function judge(img: HTMLImageElement): Verdict {
  const known = verdicts.get(img.src);
  if (known) return known;
  let verdict: Verdict = { dim: false, pale: false, flat: false };
  try {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 24;
    const pen = canvas.getContext("2d", { willReadFrequently: true });
    if (pen) {
      pen.drawImage(img, 0, 0, 24, 24);
      const { data } = pen.getImageData(0, 0, 24, 24);
      let seen = 0;
      let dark = 0;
      let light = 0;
      let opaque = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3]! >= 250) opaque++;
        if (data[i + 3]! < 96) continue;
        seen++;
        const lum = 0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!;
        if (lum < 64) dark++;
        else if (lum > 204) light++;
      }
      // A mark that is half dark is already lost on a dark ground: what is left of it is a
      // fragment. A pale one has to be nearly all pale to be lost on a light ground.
      verdict = {
        dim: seen > 0 && dark / seen > 0.48,
        pale: seen > 0 && light / seen > 0.62,
        // Nearly nothing but the dark: a shape in one ink, with at most a soft edge.
        flat: seen > 0 && dark / seen > 0.88,
        solid: opaque / (data.length / 4) > 0.97,
      };
    }
  } catch {
    // A picture that may not be read is taken to be fine as it is.
  }
  verdicts.set(img.src, verdict);
  return verdict;
}
