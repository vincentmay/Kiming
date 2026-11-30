// A contact sheet of thirty real chess players in their signature colours, light and dark, with
// the colour their id alone gives beside it. Pictures come from Wikimedia Commons, found through
// Wikidata by FIDE number as the backend finds them, and their colour is read the way the
// backend reads it (resvg, 32 by 32 pixels). One request at a time, a second apart; what was
// fetched once is kept in <cache dir> and not asked for again. Below them, the monograms of forty
// players of every game from the sample world.
//
//   node scripts/research/signatures.mjs <cache dir> <out png>

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { chromium } from "@playwright/test";
import {
  Atlas,
  flagColour,
  idColour,
  initialsOf,
  inkFor,
  monogramOf,
  signatureOf,
  vividIn,
  wornWith,
} from "../../packages/domain/src/index.ts";
import { buildSampleWorld } from "../../packages/domain/src/sample/index.ts";
import {
  WIKIDATA_SPARQL,
  commonsInfoUrl,
  picturesQuery,
  readCommons,
  readPictures,
} from "../../packages/domain/src/sources/wikidata.ts";

const [cacheDir, outPng] = process.argv.slice(2);
if (!cacheDir || !outPng) throw new Error("usage: signatures.mjs <cache dir> <out png>");
mkdirSync(cacheDir, { recursive: true });

const AGENT = { "User-Agent": "Kiming/1.0 (https://kiming.vincentmay.com; non-commercial)" };
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

/** FIDE number, name, country. */
const PLAYERS = [
  ["1503014", "Magnus Carlsen", "NO"],
  ["2016192", "Hikaru Nakamura", "US"],
  ["2020009", "Fabiano Caruana", "US"],
  ["46616543", "Gukesh D", "IN"],
  ["25059530", "Praggnanandhaa R", "IN"],
  ["35009192", "Arjun Erigaisi", "IN"],
  ["12573981", "Alireza Firouzja", "FR"],
  ["4168119", "Ian Nepomniachtchi", "RU"],
  ["8603677", "Ding Liren", "CN"],
  ["8603405", "Wei Yi", "CN"],
  ["14204118", "Nodirbek Abdusattorov", "UZ"],
  ["24116068", "Anish Giri", "NL"],
  ["5202213", "Wesley So", "US"],
  ["13300474", "Levon Aronian", "US"],
  ["12940690", "Vincent Keymer", "DE"],
  ["738590", "Richard Rapport", "RO"],
  ["623539", "Maxime Vachier-Lagrave", "FR"],
  ["13401319", "Shakhriyar Mamedyarov", "AZ"],
  ["1170546", "Jan-Krzysztof Duda", "PL"],
  ["12401137", "Le Quang Liem", "VN"],
  ["5029465", "Vidit Gujrathi", "IN"],
  ["5000017", "Viswanathan Anand", "IN"],
  ["8602980", "Hou Yifan", "CN"],
  ["8603006", "Ju Wenjun", "CN"],
  ["13400924", "Teimour Radjabov", "AZ"],
  ["3503240", "Leinier Dominguez", "US"],
  ["2093596", "Hans Niemann", "US"],
  ["14205483", "Javokhir Sindarov", "UZ"],
  ["4147103", "Alexandra Kosteniuk", "CH"],
  ["1510045", "Aryan Tari", "NO"],
];

const known = join(cacheDir, "pictures.json");
let pictures = existsSync(known) ? JSON.parse(readFileSync(known, "utf8")) : undefined;
if (!pictures) {
  // One query for all thirty, then one for the Commons files' small copies.
  const keys = PLAYERS.map(([id]) => ({ kind: "fide", id }));
  const answer = await fetch(
    `${WIKIDATA_SPARQL}?query=${encodeURIComponent(picturesQuery(keys))}`,
    { headers: { ...AGENT, Accept: "application/sparql-results+json" } },
  ).then((r) => r.json());
  const files = readPictures(answer);
  await pause(1000);
  const info = await fetch(commonsInfoUrl([...new Set(Object.values(files))], 160), {
    headers: { ...AGENT, Accept: "application/json" },
  }).then((r) => r.json());
  const byFile = readCommons(info);
  pictures = {};
  for (const [key, file] of Object.entries(files)) {
    const found = byFile[file];
    if (found) pictures[key.slice("fide:".length)] = found;
  }
  writeFileSync(known, JSON.stringify(pictures, null, 2));
}

// The pictures themselves, a second apart.
for (const [id] of PLAYERS) {
  const at = join(cacheDir, `${id}.img`);
  if (!pictures[id] || existsSync(at)) continue;
  await pause(1000);
  const response = await fetch(pictures[id].image, { headers: AGENT });
  if (response.ok) writeFileSync(at, Buffer.from(await response.arrayBuffer()));
  console.log("fetched", id, response.status);
}

// Read as the backend reads them.
const require = createRequire(resolve("apps/web/package.json"));
const { Resvg, initWasm } = require("@resvg/resvg-wasm");
await initWasm(readFileSync(require.resolve("@resvg/resvg-wasm/index_bg.wasm")));
const kindOf = (b) =>
  b[0] === 0xff && b[1] === 0xd8 ? "image/jpeg" : b[0] === 0x89 ? "image/png" : undefined;

const rows = PLAYERS.map(([fide, name, country]) => {
  const id = `fide-${fide}`;
  const at = join(cacheDir, `${fide}.img`);
  const bytes = existsSync(at) ? readFileSync(at) : undefined;
  const kind = bytes && kindOf(bytes);
  let vivid;
  if (bytes && kind) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="32" height="32"><image width="32" height="32" preserveAspectRatio="xMidYMid slice" xlink:href="data:${kind};base64,${bytes.toString("base64")}"/></svg>`;
    vivid = vividIn(new Resvg(svg).render().pixels);
  }
  const picture = bytes && kind ? `data:${kind};base64,${bytes.toString("base64")}` : undefined;
  const image = picture ? pictures[fide].image : undefined;
  const pair = signatureOf({
    id,
    country,
    image,
    photoColour: image ? { from: image, colour: vivid } : undefined,
  });
  return { id, name, country, picture, vivid, pure: idColour(id), pair, flag: flagColour(country) };
});
writeFileSync(
  join(cacheDir, "colours.json"),
  JSON.stringify(
    rows.map((r) => ({ ...r, picture: !!r.picture })),
    null,
    2,
  ),
);

// Forty players of every game in the sample world, as their monogram: what they wear where there
// is no picture of them. Beside it, the monogram they wear in their team's colour.
const world = buildSampleWorld();
const atlas = new Atlas(world);
const games = ["cs2", "lol", "rocket-league", "trackmania", "chess"];
const crested = games.flatMap((game) =>
  world.competitors
    .filter((c) => c.kind === "player" && c.discipline === game)
    .sort((a, b) => Number(!!a.image) - Number(!!b.image))
    .slice(0, 8),
);
const crestRows = crested.map((p) => {
  const own = atlas.signature(p);
  const team = atlas.team(world.stints.find((s) => s.playerId === p.id && !s.to)?.teamId ?? "");
  const usable =
    team?.colors && !/^#(f[0-9a-f]){3}$|^#(d9d9de|e9e3d3|cfcfcf)$/i.test(team.colors.primary);
  const worn = usable ? wornWith(team.colors, own) : undefined;
  return { p, own, worn, team: team?.short };
});

const initials = (name) =>
  name
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
const disc = (colour, letters, picture, ring) =>
  picture
    ? `<span class="d" style="--own:${ring}"><img src="${picture}"></span>`
    : `<span class="d" style="background:${colour};color:${inkFor(colour)}">${letters}</span>`;
const swatch = (c, label) =>
  c ? `<i style="background:${c}" title="${label}"></i>` : `<i class="none" title="${label}"></i>`;

const crestDisc = (id, pair, letters, size) => {
  const m = monogramOf(pair.primary);
  const shown = size < 18 ? "" : size < 24 ? letters.slice(0, 1) : letters;
  return `<span class="d c" style="width:${size}px;height:${size}px;font-size:${Math.round(size * (shown.length > 1 ? 0.4 : 0.46))}px;background:linear-gradient(180deg,${m.top},${m.bottom});color:#fff">${shown}</span>`;
};

const crests = (theme) => `
  <section class="${theme}">
    <h2>Monograms, forty players without a picture · ${theme === "light" ? "light" : "dark"}</h2>
    <div class="grid crests">
      ${crestRows
        .map(({ p, own, worn, team }) => {
          const letters = initialsOf(p.name ?? p.handle);
          return `<figure>
        <div class="row">${crestDisc(p.id, own, letters, 64)}${crestDisc(p.id, own, letters, 36)}${crestDisc(p.id, own, letters, 22)}</div>
        <div class="row">${worn ? `${crestDisc(p.id, worn, letters, 36)}<small>with ${team}</small>` : `<small>no team</small>`}</div>
        <figcaption>${p.handle}<small>${p.discipline} · ${p.country || "?"}</small></figcaption>
      </figure>`;
        })
        .join("")}
    </div>
  </section>`;

const panel = (theme) => `
  <section class="${theme}">
    <h2>${theme === "light" ? "Light" : "Dark"}</h2>
    <div class="grid">
      ${rows
        .map(
          (r) => `<figure>
        <div class="pure">${disc(r.pure, initials(r.name))}</div>
        <div class="sig">${disc(r.pair.primary, initials(r.name), r.picture, r.pair.primary)}</div>
        <div class="sw">${swatch(r.pair.primary, "signature")}${swatch(r.pair.secondary, "second")}${swatch(r.vivid, "photo")}</div>
        <figcaption>${r.name}<small>${r.country}</small></figcaption>
      </figure>`,
        )
        .join("")}
    </div>
  </section>`;

const html = `<!doctype html><meta charset="utf-8"><style>
  body { margin: 0; font: 600 12px/1.3 system-ui, sans-serif; }
  section { padding: 22px 26px 26px; }
  section.light { background: #fff; color: #000; }
  section.dark { background: #000; color: #fff; }
  h2 { margin: 0 0 14px; font-size: 15px; }
  .grid { display: grid; grid-template-columns: repeat(10, 1fr); gap: 16px 8px; }
  figure { margin: 0; display: grid; justify-items: center; gap: 6px; text-align: center; }
  .d { width: 46px; height: 46px; border-radius: 50%; display: grid; place-items: center; overflow: hidden;
       font-weight: 800; font-size: 14px; position: relative; background: #e9e9e9; }
  .pure .d { width: 30px; height: 30px; font-size: 10px; }
  .d img { width: 100%; height: 100%; object-fit: cover; object-position: 50% 8%; }
  .d:has(img)::after { content: ""; position: absolute; inset: 0; border-radius: 50%;
       box-shadow: inset 0 0 0 3px var(--own); }
  .sw { display: flex; gap: 3px; }
  .sw i { width: 12px; height: 12px; border-radius: 3px; }
  .sw i.none { box-shadow: inset 0 0 0 1px currentColor; opacity: .25; }
  figcaption { font-size: 10.5px; max-width: 100px; }
  figcaption small { display: block; opacity: .55; }
  .key { padding: 12px 26px; background: #f3f3f5; color: #333; font-weight: 500; }
  .crests { grid-template-columns: repeat(8, 1fr); }
  .row { display: flex; align-items: center; gap: 6px; min-height: 36px; }
  .row small { font-size: 10px; opacity: .6; }
  .d.c { background-size: cover; flex: none; }
  .dark .d.c { text-shadow: 0 1px 3px rgb(0 0 0 / .35); }
</style>
<div class="key">Real chess players: the colour of their id alone (small), their signature (large; picture ringed in it where Commons has one), then swatches: signature, second tone, the picture's vivid colour. Below: monograms of sample players of every game, at 64, 36 and 22 pixels, and the monogram worn in their team's colour.</div>
${panel("light")}${panel("dark")}${crests("light")}${crests("dark")}`;
const htmlPath = join(cacheDir, "sheet.html");
writeFileSync(htmlPath, html);

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
await page.goto(`file:///${resolve(htmlPath).replace(/\\/g, "/")}`);
await page.waitForTimeout(500);
await page.screenshot({ path: outPng, fullPage: true });
await browser.close();
console.log("wrote", outPng);
