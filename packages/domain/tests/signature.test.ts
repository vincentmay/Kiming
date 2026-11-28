import { describe, expect, test } from "vite-plus/test";
import {
  BAND,
  clearOfOlive,
  contrast,
  idColour,
  idHue,
  inBand,
  inkFor,
  lchOf,
  pictureKey,
  readablePicture,
  luminance,
  rgbOf,
  signatureOf,
  tooClose,
  vividIn,
  wornWith,
} from "../src/signature.ts";
import { FLAG_COUNT, flagColour } from "../src/sources/flags.ts";

/** A picture of `n` pixels, each given as [red, green, blue], fully opaque. */
function picture(...parts: [rgb: [number, number, number], n: number][]): Uint8Array {
  const out: number[] = [];
  for (const [rgb, n] of parts) for (let i = 0; i < n; i++) out.push(...rgb, 255);
  return new Uint8Array(out);
}

const hueOf = (hex: string) => lchOf(rgbOf(hex)!)[2];
const gap = (a: number, b: number) => Math.abs(((((a - b) % 360) + 540) % 360) - 180);

describe("the colour of a picture", () => {
  test("skin is left out: a face on a blue ground is blue", () => {
    const face = picture(
      [[224, 172, 140], 500],
      [[198, 134, 100], 200],
      [[141, 85, 60], 100],
      [[30, 90, 200], 120],
    );
    const found = vividIn(face)!;
    expect(gap(hueOf(found), hueOf("#1e5ac8"))).toBeLessThan(12);
  });

  test("a picture that is only skin, grey, black and white has no colour", () => {
    const plain = picture(
      [[224, 172, 140], 400],
      [[128, 128, 130], 300],
      [[12, 12, 14], 200],
      [[250, 250, 250], 124],
    );
    expect(vividIn(plain)).toBeUndefined();
  });

  test("a speck of colour in a grey picture is not its colour", () => {
    expect(vividIn(picture([[120, 120, 120], 1000], [[255, 0, 0], 10]))).toBeUndefined();
  });

  test("the strongest hue wins, not the average of two", () => {
    const found = vividIn(picture([[220, 30, 40], 300], [[20, 160, 60], 120]))!;
    // The average of red and green would be a brown; the picture's colour is its red.
    expect(gap(hueOf(found), hueOf("#dc1e28"))).toBeLessThan(15);
  });

  test("a vivid orange shirt still counts, though its hue is a skin hue", () => {
    expect(vividIn(picture([[255, 110, 0], 300], [[224, 172, 140], 600]))).toBeDefined();
  });

  test("transparent pixels count for nothing", () => {
    const out = new Uint8Array(4 * 100);
    for (let i = 0; i < 100; i++) out.set([255, 0, 0, 0], i * 4);
    expect(vividIn(out)).toBeUndefined();
  });
});

describe("the band", () => {
  const ids = Array.from({ length: 400 }, (_, i) => `fide-${1_000_000 + i * 7919}`);

  test("every signature stands on white and on black, with text that reads on it", () => {
    for (const id of ids) {
      for (const colour of Object.values(signatureOf({ id, country: "NO" }))) {
        const rgb = rgbOf(colour)!;
        const y = luminance(rgb);
        expect(y).toBeGreaterThanOrEqual(BAND.low - 0.002);
        expect(y).toBeLessThanOrEqual(BAND.high + 0.002);
        expect(contrast(rgb, [255, 255, 255])).toBeGreaterThan(2.5);
        expect(contrast(rgb, [0, 0, 0])).toBeGreaterThan(2.9);
        const ink = inkFor(colour) === "#000" ? [0, 0, 0] : [255, 255, 255];
        expect(contrast(rgb, ink as [number, number, number])).toBeGreaterThan(4);
      }
    }
  });

  test("extreme colours are brought into the band", () => {
    for (const [L, C, h] of [
      [0.98, 0.2, 100],
      [0.1, 0.2, 260],
      [0.5, 0.4, 30],
    ] as const) {
      const y = luminance(rgbOf(inBand(L, C, h))!);
      expect(y).toBeGreaterThanOrEqual(BAND.low - 0.002);
      expect(y).toBeLessThanOrEqual(BAND.high + 0.002);
    }
  });

  test("no signature is olive", () => {
    for (let h = 0; h < 360; h += 0.5) {
      const out = clearOfOlive(h);
      expect(out >= 98 && out < 122).toBe(false);
    }
    // The order of hues is kept.
    expect(clearOfOlive(97)).toBeLessThan(clearOfOlive(123));
  });
});

describe("from an id", () => {
  test("the same id gives the same colour every time", () => {
    const one = signatureOf({ id: "fide-1503014", country: "NO" });
    expect(signatureOf({ id: "fide-1503014", country: "NO" })).toEqual(one);
    expect(idHue("fide-1503014")).toBe(idHue("fide-1503014"));
  });

  test("hues are spread round the whole wheel", () => {
    const sixths = new Set(
      Array.from({ length: 120 }, (_, i) => Math.floor(idHue(`ps-player-${i}`) / 60)),
    );
    expect(sixths.size).toBe(6);
  });

  test("two players of the same country differ, and both lean towards its flag", () => {
    const flag = hueOf(flagColour("NO")!);
    const ids = ["fide-1503014", "fide-1510045", "fide-1504312", "fide-1508849"];
    const own = ids.map((id) => signatureOf({ id, country: "NO" }).primary);
    expect(new Set(own).size).toBe(ids.length);
    for (const id of ids) {
      const pure = hueOf(idColour(id));
      const seasoned = hueOf(signatureOf({ id, country: "NO" }).primary);
      // Never further from the flag than the id alone is.
      expect(gap(seasoned, flag)).toBeLessThanOrEqual(gap(pure, flag) + 8);
    }
  });

  test("a picture found later moves the colour a little, never a jump", () => {
    for (let i = 0; i < 60; i++) {
      const id = `fide-${2_000_000 + i * 104_729}`;
      const before = signatureOf({ id, country: "US" }).primary;
      const after = signatureOf({
        id,
        country: "US",
        image: "https://x/a.jpg",
        photoColour: { from: "https://x/a.jpg", colour: i % 2 ? "#00ff66" : "#ff0044" },
      }).primary;
      expect(after).not.toBe(before);
      // 36 degrees at most, a little more where the olive is passed over.
      expect(gap(hueOf(before), hueOf(after))).toBeLessThanOrEqual(55);
    }
  });

  test("a picture without a colour changes nothing", () => {
    const id = "fide-2020009";
    const image = "https://x/a.jpg";
    expect(signatureOf({ id, country: "US", image, photoColour: { from: image } })).toEqual(
      signatureOf({ id, country: "US" }),
    );
  });

  test("a colour read from another picture than the one shown counts for nothing", () => {
    const id = "fide-2020009";
    const stale = { from: "https://x/old.jpg", colour: "#00ff66" };
    expect(
      signatureOf({ id, country: "US", image: "https://x/new.jpg", photoColour: stale }),
    ).toEqual(signatureOf({ id, country: "US" }));
    // Nor once the picture is gone.
    expect(signatureOf({ id, country: "US", photoColour: stale })).toEqual(
      signatureOf({ id, country: "US" }),
    );
  });

  test("a Lichess picture is known by its path, not by its signed address", () => {
    const at = (sig: string) =>
      `https://image.lichess.org/display?fmt=webp&h=100&op=thumbnail&path=v6JP.webp&w=100&sig=${sig}`;
    expect(pictureKey(at("1"))).toBe("lichess:v6JP.webp");
    expect(pictureKey(at("2"))).toBe(pictureKey(at("1")));
    expect(readablePicture(at("1"))).toBe(false);
    expect(pictureKey("https://upload.wikimedia.org/a.jpg")).toBe(
      "https://upload.wikimedia.org/a.jpg",
    );
    expect(pictureKey(undefined)).toBeUndefined();
  });

  test("the two tones of a pair are never alike", () => {
    for (let i = 0; i < 300; i++) {
      const pair = signatureOf({ id: `p${i}`, country: ["NO", "US", "IN", "", "ZZ"][i % 5]! });
      expect(tooClose(pair.primary, pair.secondary)).toBe(false);
    }
  });
});

describe("with a team", () => {
  const own = signatureOf({ id: "cs2-zywoo", country: "FR" });

  test("the team's colour leads and the player's own is the second tone", () => {
    const team = { primary: "#3ea6ff", secondary: "#0b2e5c" };
    const pair = wornWith(team, { primary: "#e5484d", secondary: "#30a46c" });
    expect(pair).toEqual({ primary: "#3ea6ff", secondary: "#e5484d" });
  });

  test("a player's own colour too close to the team's gives way to their second", () => {
    const pair = wornWith(
      { primary: "#f5e50a", secondary: "#0d0d0d" },
      { primary: "#c9a400", secondary: "#3e63dd" },
    );
    expect(pair.secondary).toBe("#3e63dd");
  });

  test("a team without a colour leaves the player in their own", () => {
    expect(wornWith(undefined, own)).toEqual(own);
  });
});

test("about a hundred and twenty countries have a flag colour", () => {
  expect(FLAG_COUNT).toBeGreaterThanOrEqual(120);
  expect(flagColour("no")).toBe(flagColour("NO"));
  expect(flagColour("ZZ")).toBeUndefined();
});
