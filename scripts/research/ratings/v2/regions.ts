/**
 * RATINGS-V2.md round 2, §4.8: a region tag per series, read from the event's name (PandaScore's
 * serie label). A series is tagged only when its name names exactly one region; internationals
 * ("IEM Katowice", "Worlds", "The International") and names that name none or two stay untagged.
 * A team's region is then the region of most of its tagged maps (`strength-x.ts`), so the tags
 * only need to be right for regional leagues, cups and qualifiers.
 *
 * Macro-regions, the same in every game: eu (Western/Central/Northern Europe, incl. EMEA-wide
 * leagues), cis (Eastern Europe / CIS), na, sa (South America, Latin America), cn, kr, jp,
 * sea (Southeast Asia, Taiwan/HK/Macau, South Asia), oce, mena (Middle East, North Africa),
 * tr (Turkey). Everything is a plain-text rule on the name; `node regions.ts` prints coverage.
 */

import type { Game } from "../data.ts";

const RULES: [string, RegExp][] = [
  [
    "cis",
    /\b(cis|eastern europe|east europe|russia|russian|ukrain|lcl|epic league|pushka|eeu|kazakh|belarus|baltic)\b/,
  ],
  ["mena", /\b(mena|arabian|saudi|middle east|egypt|uae|qatar|kuwait|north africa|superdome)\b/],
  ["tr", /\b(turkey|turkish|tcl|türkiye)\b/],
  [
    "oce",
    /\b(oceania|oce|oc|anz|australia|australian|new zealand|lco|opl|mel premiership|oceanic)\b/,
  ],
  [
    "cn",
    /\b(china|chinese|lpl|ldl|demacia|cn league|huya|mars dota|professional league (top|secondary)|qh sports|nesl|panghu)\b/,
  ],
  ["kr", /\b(korea|korean|lck|soop|afreeca(tv)?|kespa)\b/],
  ["jp", /\b(japan|japanese|ljl)\b/],
  [
    "sea",
    /\b(southeast asia|south east asia|sea|vcs|pcs|lms|thailand|thai|vietnam|philippin\w*|indonesia|malaysia|singapore|taiwan|hong kong|macau|south asia|india|indian|nodwin|asia pacific|apac|asia)\b/,
  ],
  [
    "sa",
    /\b(south america|brazil|brasil|brasileir\w*|cblol|gamers club|dust2\.br|latam|latin america|latinoamerica\w*|lla|copa|sudamericano|mexic\w*|argentin\w*|chile|southern cone|aorus league|fireleague|circuito|lta south|cono sur|peru)\b/,
  ],
  [
    "na",
    /\b(north america|north american|na|nalcs|na lcs|lcs|nacl|usa|united states|canada|nerd street|pittsburgh|lta north|nsg)\b/,
  ],
  [
    "eu",
    /\b(europe|european|eu|emea|eu lcs|lec|erl|nordic|dach|france|french|spain|spanish|germany|german|polska|polski|polish|dust2\.dk|danish|denmark|svenska|swed\w*|elisa|suomi|finland|meisterschaft|swiss|portugal|portuguese|ukic|uk|ireland|iceland\w*|tipsport|czech|slovak|balkan|italy|italian|benelux|elgiganten|lfl|prime league|lvp|nlc|hitpoint|elite series|gll|lit|ebl|lplol|ultraliga|vrl|pg nationals|parken|united21|nine to five|norway|norwegian|greece|greek|romania\w*|hungar\w*|austria\w*|netherlands|dutch|belgi\w*|britain|british|bulgaria\w*|croatia\w*|serbia\w*|adriatic|iberian|esea advanced europe|esl meisterschaft)\b/,
  ],
];

/** The region a series' event names, or undefined (international, unclear, or two regions). */
export function regionOf(label: string | undefined, _game?: Game): string | undefined {
  if (!label) return undefined;
  const s = label.toLowerCase().replace(/[^a-z0-9.\s&/-]+/g, " ");
  // "EU LCS" before "LCS"; "Europe/CIS" names two and stays untagged.
  const hits = new Set<string>();
  for (const [r, re] of RULES) if (re.test(s)) hits.add(r);
  if (hits.has("eu") && /\beu lcs\b/.test(s)) hits.delete("na");
  if (
    hits.has("cis") &&
    hits.has("eu") &&
    /eastern europe|east europe/.test(s) &&
    !/western|west europe|\beu\b|emea/.test(s)
  )
    hits.delete("eu");
  return hits.size === 1 ? [...hits][0] : undefined;
}

if (import.meta.main) {
  const { ofGame, ALL_GAMES, GAME_NAME } = await import("./common.ts");
  console.log(
    "| Game | Series | Region-tagged | eu | cis | na | sa | cn | kr | jp | sea | oce | mena | tr |",
  );
  console.log("|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|");
  for (const g of ALL_GAMES) {
    const rs = ofGame(g);
    const c: Record<string, number> = {};
    let tagged = 0;
    for (const r of rs) {
      const x = regionOf(r.label, g);
      if (x) {
        tagged++;
        c[x] = (c[x] ?? 0) + 1;
      }
    }
    const cols = ["eu", "cis", "na", "sa", "cn", "kr", "jp", "sea", "oce", "mena", "tr"];
    console.log(
      `| ${GAME_NAME[g]} | ${rs.length} | ${((100 * tagged) / rs.length).toFixed(0)}% | ${cols.map((k) => c[k] ?? 0).join(" | ")} |`,
    );
  }
  if (process.argv[2] === "untagged") {
    const g = process.argv[3] as Game;
    const n: Record<string, number> = {};
    for (const r of ofGame(g))
      if (!regionOf(r.label, g)) n[r.label ?? "?"] = (n[r.label ?? "?"] ?? 0) + 1;
    console.log(
      Object.entries(n)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 60)
        .map(([k, v]) => `${v} ${k}`)
        .join("\n"),
    );
  }
}
