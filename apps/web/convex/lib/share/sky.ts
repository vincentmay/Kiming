"use node";

// The sky of a shared page's picture, drawn as the app draws its top card: the deep band of the
// hour (ui/sky/drawing.ts, as SVG), darkened at night as the card is, and the colours of whoever is
// shown laid over it as light (ui/sky/nebula.ts). The browser draws that light with a WebGL shader;
// here the same shader runs line by line on the processor, at the same reduced size, and is
// composited the same way. Nothing here touches the store.
import { Resvg } from "@resvg/resvg-wasm";
import { deflateSync } from "node:zlib";
import { skyColours } from "../../../src/ui/sky/nebula";
import { skyCard, skyForm } from "../../../src/ui/sky/drawing";

/** A source of colour: the centre of a face, how far its colour reaches, how strong it is. */
export interface SkyLight {
  x: number;
  y: number;
  /** Reach, in pixels. */
  r: number;
  color: string;
  a: number;
  /** The radius of the face: its colour leaves that much clear around the centre. */
  k: number;
}

/** The canvas is drawn smaller than the card and stretched, as in the app. */
const SCALE = 0.6;

const fract = (v: number) => v - Math.floor(v);
const mixf = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const smooth = (e0: number, e1: number, x: number) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

function hash(x: number, y: number): number {
  let a = fract(x * 0.1031);
  let b = fract(y * 0.1031);
  let c = fract(x * 0.1031);
  const d = a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33);
  a += d;
  b += d;
  c += d;
  return fract((a + b) * c);
}
function noise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  return mixf(
    mixf(hash(ix, iy), hash(ix + 1, iy), ux),
    mixf(hash(ix, iy + 1), hash(ix + 1, iy + 1), ux),
    uy,
  );
}
function fbm(x: number, y: number): number {
  let a = 0.5;
  let s = 0;
  for (let i = 0; i < 5; i++) {
    s += a * noise(x, y);
    const nx = 1.6 * x - 1.2 * y + 7.3;
    const ny = 1.2 * x + 1.6 * y + 7.3;
    x = nx;
    y = ny;
    a *= 0.5;
  }
  return s;
}

/**
 * The light of the faces, premultiplied: four numbers a pixel (light added, and how much of what
 * is behind it is covered), at SCALE of the card's size. A port of FRAGMENT in ui/sky/nebula.ts.
 */
function nebula(
  width: number,
  height: number,
  lights: SkyLight[],
  hour: number,
  seed: number,
): Float32Array {
  const form = skyForm(hour);
  const W = Math.max(1, Math.round(width * SCALE));
  const H = Math.max(1, Math.round(height * SCALE));
  const out = new Float32Array(W * H * 4);
  const colours = lights.map((l) => skyColours(l.color));
  const night = form.night;
  const day = form.day;
  const twi = form.twilight;
  const morning = form.morning ? 1 : 0;
  for (let row = 0; row < H; row++) {
    for (let col = 0; col < W; col++) {
      const pxx = (col + 0.5) / SCALE;
      const pxy = (row + 0.5) / SCALE;
      const yb = (pxy * SCALE) / H;
      const px = pxx / 300 + seed;
      const py = pxy / 300 + seed;
      const qx = fbm(px, py);
      const qy = fbm(px + 5.2, py + 1.3);
      const wx = fbm(px + 1.8 * qx + 1.7, py + 1.8 * qy + 9.2);
      const wy = fbm(px + 1.8 * qx + 8.3, py + 1.8 * qy + 2.8);
      let Wt = 0;
      let keep = 1;
      let WX = 0;
      let cr = 0;
      let cg = 0;
      let cb = 0;
      let dr = 0;
      let dg = 0;
      let db = 0;
      let xr = 0;
      let xg = 0;
      let xb = 0;
      lights.forEach((L, i) => {
        const [c1, c2] = colours[i]!;
        const d0x = (pxx - L.x) / L.r;
        const d0y = (pxy - L.y) / L.r;
        const dx = d0x + (wx - 0.5) * 1.05 + (qx - 0.5) * 0.35;
        const dy = d0y * 1.25 + (wy - 0.5) * 1.05 + (qy - 0.5) * 0.35;
        const fall = Math.exp(-(dx * dx + dy * dy) * 2.3);
        const far = Math.hypot(pxx - L.x, pxy - L.y);
        const e = L.a * fall * mixf(0.25, 1, smooth(L.k * 0.8, L.k * 2.4, far));
        cr += c1[0] * e;
        cg += c1[1] * e;
        cb += c1[2] * e;
        dr += c2[0] * e;
        dg += c2[1] * e;
        db += c2[2] * e;
        Wt += e;
        keep *= 1 - clamp(e, 0, 1);
        const ex = L.a * Math.exp(-d0x * d0x * 1.2);
        xr += c1[0] * ex;
        xg += c1[1] * ex;
        xb += c1[2] * ex;
        WX += ex;
      });
      const E = 1 - keep;
      const w = Math.max(Wt, 1e-4);
      const c = [cr / w, cg / w, cb / w] as const;
      const c2 = [dr / w, dg / w, db / w] as const;
      let er = 0;
      let eg = 0;
      let eb = 0;
      let al = 0;
      if (night > 0 && E > 0.002) {
        const f = fbm(px * 1.3 + 1.9 * wx, py * 1.3 + 1.9 * wy);
        const fine = fbm(px * 4.2 + 1.2 * wx + 31, py * 4.2 + 1.2 * wy + 31);
        const rd = 1 - Math.abs(2 * fbm(px * 2.3 + 1.6 * wx + 11, py * 2.3 + 1.6 * wy + 11) - 1);
        const lane = smooth(0.5, 0.66, fbm(px * 1.9 - 1.8 * qx + 23, py * 1.9 - 1.8 * qy + 23));
        const body = smooth(0.24, 0.88, f);
        const gas = body * (0.6 + 0.5 * fine) + rd ** 5 * 0.28 * (0.3 + body);
        const dens = E * (0.12 + 1.35 * gas) * (1 - 0.45 * lane);
        const which = smooth(0.36, 0.64, fbm(px * 0.9 + qx * 1.2 + 40, py * 0.9 + qy * 1.2 + 40));
        const sky = [0.36, 0.4, 0.98];
        const mixIn = smooth(0.1, 0.5, dens);
        const bright = smooth(0.75, 1.4, dens);
        const ch = [0, 1, 2].map((k) => {
          const tone = mixf(c[k]!, c2[k]!, which * 0.6);
          let colv = mixf(mixf(tone, sky[k]!, 0.45), tone, mixIn);
          colv = mixf(colv, mixf(c[k]!, 1, 0.5), bright);
          return (1 - Math.exp(-colv * dens * 1.08)) * night;
        });
        er += ch[0]!;
        eg += ch[1]!;
        eb += ch[2]!;
        al += clamp(E * 0.42 * (0.3 + 0.7 * body), 0, 0.6) * night;
      }
      if (twi > 0) {
        const low = [mixf(1, 1, morning), mixf(0.5, 0.6, morning), mixf(0.16, 0.52, morning)];
        const sum = clamp(WX, 0, 1);
        const wxs = Math.max(WX, 1e-4);
        const hc = [xr / wxs, xg / wxs, xb / wxs].map((v, k) => mixf(low[k]!, v, sum * 0.9));
        const glow = yb ** mixf(2.6, 3.2, morning);
        const psx = pxx / mixf(560, 780, morning) + seed;
        const psy = pxy / mixf(64, 30, morning) + seed;
        let st = smooth(mixf(0.5, 0.53, morning), 0.74, fbm(psx + 0.7 * qx, psy + 0.7 * qy));
        st *= mixf(1, smooth(0.3, 0.8, yb), morning);
        const lit = st * smooth(0.1, 0.95, yb);
        const warm = [1, 0.88, 0.74];
        const k8 = yb ** 8 * 0.16;
        const f = twi * (0.45 + 0.55 * sum);
        er += (hc[0]! * (glow * 0.7 + lit * 0.3) + warm[0]! * k8) * f;
        eg += (hc[1]! * (glow * 0.7 + lit * 0.3) + warm[1]! * k8) * f;
        eb += (hc[2]! * (glow * 0.7 + lit * 0.3) + warm[2]! * k8) * f;
        al += st * 0.26 * (1 - yb) * twi;
      }
      if (day > 0 && E > 0.002) {
        const pcx = pxx / 340 + seed * 1.7;
        const pcy = pxy / 185 + seed * 1.7;
        const wpx = fbm(pcx * 1.6 + 3.1, pcy * 1.6 + 3.1) - 0.5;
        const wpy = fbm(pcx * 1.6 + 9.7, pcy * 1.6 + 9.7) - 0.5;
        const b = fbm(pcx + wpx * 0.9, pcy + wpy * 0.9);
        const bu = fbm(pcx + wpx * 0.9, pcy + wpy * 0.9 - 0.17);
        const top = clamp((b - bu) * 5 + 0.5, 0, 1);
        const shade = [0.22, 0.28, 0.66];
        const a2 = smooth(0.47, 0.68, b) * E * 0.5 * day;
        const cc = [0, 1, 2].map((k) =>
          mixf(mixf(c[k]!, shade[k]!, 0.2), mixf(1, c[k]!, 0.42), top),
        );
        er = er * (1 - a2) + cc[0]! * a2 + c[0] * E * 0.12 * day;
        eg = eg * (1 - a2) + cc[1]! * a2 + c[1] * E * 0.12 * day;
        eb = eb * (1 - a2) + cc[2]! * a2 + c[2] * E * 0.12 * day;
        al = al + a2 - al * a2;
      }
      const o = (row * W + col) * 4;
      out[o] = er;
      out[o + 1] = eg;
      out[o + 2] = eb;
      out[o + 3] = al;
    }
  }
  return out;
}

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC[(c ^ b) & 255]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** An RGB picture as PNG. */
function png(width: number, height: number, rgb: Uint8Array): Buffer {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 3 + 1)] = 0;
    raw.set(rgb.subarray(y * width * 3, (y + 1) * width * 3), y * (width * 3 + 1) + 1);
  }
  const chunk = (type: string, data: Buffer) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length, 0);
    head.write(type, 4, "ascii");
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(Buffer.concat([head.subarray(4), data])), 0);
    return Buffer.concat([head, data, sum]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 6 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** The sky of an hour behind every card, darkened for the night, as 0 to 1 per channel: drawn once a process. */
const bases = new Map<string, Float32Array>();
function baseOf(width: number, height: number, hour: number, seed: number): Float32Array {
  const key = `${width}x${height}@${hour}/${seed}`;
  const known = bases.get(key);
  if (known) return known;
  const svg = skyCard(hour, { id: "s", seed, width, height }).replace(
    'width="100%" height="100%"',
    `width="${width}" height="${height}"`,
  );
  const px = new Resvg(svg, { fitTo: { mode: "width", value: width } }).render().pixels;
  const night = skyForm(hour).night;
  const dark = [2, 3, 14];
  const out = new Float32Array(width * height * 3);
  for (let y = 0; y < height; y++) {
    // The night darkens the card from above to below, as `.bx-cardsky > i` does.
    const shade = mixf(0.24, 0.52, y / (height - 1)) * night;
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const o = (y * width + x) * 3;
      for (let k = 0; k < 3; k++) out[o + k] = mixf(px[i + k]!, dark[k]!, shade) / 255;
    }
  }
  bases.set(key, out);
  return out;
}

/**
 * The card's sky with the faces' light in it, as a PNG data URI. The resvg module must be ready
 * (lib/share/draw.ts starts it).
 */
export function cardSky(
  width: number,
  height: number,
  lights: SkyLight[],
  { hour = 22.5, seed = 7 } = {},
): string {
  const base = baseOf(width, height, hour, seed);
  const light = nebula(width, height, lights, hour, seed + 0.37);
  const W = Math.max(1, Math.round(width * SCALE));
  const H = Math.max(1, Math.round(height * SCALE));
  // Where each column of the card falls on the smaller picture of the light.
  const xs0 = new Int32Array(width);
  const xs1 = new Int32Array(width);
  const txs = new Float32Array(width);
  for (let x = 0; x < width; x++) {
    const sx = clamp((x + 0.5) * SCALE - 0.5, 0, W - 1);
    xs0[x] = Math.floor(sx);
    xs1[x] = Math.min(W - 1, xs0[x]! + 1);
    txs[x] = sx - xs0[x]!;
  }
  const rgb = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y++) {
    const sy = clamp((y + 0.5) * SCALE - 0.5, 0, H - 1);
    const r0 = Math.floor(sy) * W;
    const r1 = Math.min(H - 1, Math.floor(sy) + 1) * W;
    const ty = sy - Math.floor(sy);
    for (let x = 0; x < width; x++) {
      const a = (r0 + xs0[x]!) * 4;
      const b = (r0 + xs1[x]!) * 4;
      const c = (r1 + xs0[x]!) * 4;
      const d = (r1 + xs1[x]!) * 4;
      const tx = txs[x]!;
      const o = (y * width + x) * 3;
      const at = (k: number) => {
        const top = light[a + k]! + (light[b + k]! - light[a + k]!) * tx;
        const low = light[c + k]! + (light[d + k]! - light[c + k]!) * tx;
        return top + (low - top) * ty;
      };
      const keep = 1 - clamp(at(3), 0, 1);
      for (let k = 0; k < 3; k++)
        rgb[o + k] = Math.round(clamp(at(k) + base[o + k]! * keep, 0, 1) * 255);
    }
  }
  return `data:image/png;base64,${png(width, height, rgb).toString("base64")}`;
}
