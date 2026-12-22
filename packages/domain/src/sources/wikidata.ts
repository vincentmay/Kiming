/**
 * Pictures of players from Wikidata and Wikimedia Commons. Wikidata links a person to their
 * FIDE number (P1440) or their Liquipedia page (P10918), and to a picture of them on Commons
 * (P18). Commons pictures are freely licensed; each names who took it and under which licence,
 * and that is shown beside it. Nothing here fetches anything.
 *
 * Lichess keeps pictures of the best-known chess players only; Wikidata has many more.
 */

export const WIKIDATA_SPARQL = "https://query.wikidata.org/sparql";
export const COMMONS_API = "https://commons.wikimedia.org/w/api.php";

/** How a player is found on Wikidata: a FIDE number, or a Liquipedia page such as "counterstrike/S1mple". */
export type WikidataKey = { kind: "fide"; id: string } | { kind: "liquipedia"; id: string };

/** The Liquipedia wiki of a game, as Wikidata writes it before the page name. */
export const LIQUIPEDIA_WIKI: Record<string, string> = {
  cs2: "counterstrike",
  "rocket-league": "rocketleague",
  lol: "leagueoflegends",
  valorant: "valorant",
  dota2: "dota2",
  r6siege: "rainbowsix",
  trackmania: "trackmania",
};

/** Liquipedia's page name for a handle: the first letter capital, spaces as underscores. */
export function liquipediaPage(game: string, handle: string): string | undefined {
  const wiki = LIQUIPEDIA_WIKI[game];
  const name = handle.trim().replace(/\s+/g, "_");
  if (!wiki || !name) return undefined;
  return `${wiki}/${name[0]!.toUpperCase()}${name.slice(1)}`;
}

const literal = (value: string) => `"${value.replace(/["\\]/g, "")}"`;

/**
 * One query for the pictures of many people at once, by FIDE number or by Liquipedia page. Each
 * half asks for the picture itself: asked for once, behind the two, Wikidata goes through every
 * picture it has and gives up after a minute (seen 2026-12-22; this way it answers in a second).
 */
export function picturesQuery(keys: WikidataKey[]): string {
  const fide = keys.filter((k) => k.kind === "fide").map((k) => literal(k.id));
  const pages = keys.filter((k) => k.kind === "liquipedia").map((k) => literal(k.id));
  const parts = [];
  if (fide.length)
    parts.push(
      `{ VALUES ?key { ${fide.join(" ")} } ?person wdt:P1440 ?key ; wdt:P18 ?image . BIND("fide" AS ?kind) }`,
    );
  if (pages.length)
    parts.push(
      `{ VALUES ?key { ${pages.join(" ")} } ?person wdt:P10918 ?key ; wdt:P18 ?image . BIND("liquipedia" AS ?kind) }`,
    );
  if (!parts.length) return "";
  return `SELECT ?kind ?key ?image WHERE { ${parts.join(" UNION ")} }`;
}

interface SparqlAnswer {
  results?: { bindings?: Record<string, { value?: string } | undefined>[] };
}

/**
 * The answer as the picture's file name on Commons, by key ("fide:1503014",
 * "liquipedia:counterstrike/S1mple"). Where a person has several pictures, the first is kept.
 */
export function readPictures(answer: unknown): Record<string, string> {
  const rows = (answer as SparqlAnswer)?.results?.bindings ?? [];
  const out: Record<string, string> = {};
  for (const row of rows) {
    const kind = row.kind?.value;
    const key = row.key?.value;
    const url = row.image?.value;
    if (!kind || !key || !url) continue;
    const file = decodeURIComponent(url.split("/Special:FilePath/")[1] ?? "").replace(/_/g, " ");
    if (file) out[`${kind}:${key}`] ??= file;
  }
  return out;
}

/**
 * The widths Wikimedia makes thumbnails in. Its servers turn away a thumbnail of any other width
 * (HTTP 400; "240px-" is refused, "250px-" served, checked 2026-12-01). Commons's API rounds a
 * width it is asked for up to one of these today, but an address of another width, stored before
 * or made by hand, never arrives.
 */
export const THUMB_STEPS = [20, 40, 60, 120, 250, 330, 500, 960, 1280, 1920, 3840] as const;

/**
 * A Commons thumbnail's address at a width Wikimedia serves: the next step up from the width it
 * asks for ("240px-" becomes "250px-"). Any other address is given back as it is.
 */
export function commonsThumb(url: string): string {
  const m = /^(https:\/\/(?:upload|thumb)\.wikimedia\.org\/.+\/thumb\/.+\/)(\d+)(px-[^/]+)$/.exec(
    url,
  );
  if (!m) return url;
  const asked = Number(m[2]);
  if ((THUMB_STEPS as readonly number[]).includes(asked)) return url;
  const step = THUMB_STEPS.find((w) => w >= asked) ?? THUMB_STEPS.at(-1)!;
  return `${m[1]}${step}${m[3]}`;
}

/** Commons's address for the pictures' small copies and their credits, fifty at most. */
export function commonsInfoUrl(files: string[], width = 250): string {
  const titles = files
    .slice(0, 50)
    .map((f) => `File:${f}`)
    .join("|");
  const params = new URLSearchParams({
    action: "query",
    format: "json",
    formatversion: "2",
    prop: "imageinfo",
    iiprop: "url|extmetadata",
    iiurlwidth: String(width),
    iiextmetadatafilter: "Artist|LicenseShortName",
    titles,
  });
  return `${COMMONS_API}?${params.toString()}`;
}

interface CommonsAnswer {
  query?: {
    normalized?: { from: string; to: string }[];
    pages?: {
      title?: string;
      missing?: boolean;
      imageinfo?: {
        thumburl?: string;
        extmetadata?: Record<string, { value?: string } | undefined>;
      }[];
    }[];
  };
}

/** Text out of the HTML Commons writes an author in. */
function plainText(html: string): string {
  return html
    .replace(/<[^>]*>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Each picture's small copy and the line that credits it ("Stev Bonhage, CC BY-SA 3.0, Wikimedia
 * Commons"), by file name. A picture without a licence named is left out: it cannot be shown
 * with its terms.
 */
export function readCommons(answer: unknown): Record<string, { image: string; credit: string }> {
  const query = (answer as CommonsAnswer)?.query;
  const back = new Map((query?.normalized ?? []).map((n) => [n.to, n.from]));
  const out: Record<string, { image: string; credit: string }> = {};
  for (const page of query?.pages ?? []) {
    const info = page.imageinfo?.[0];
    if (!page.title || page.missing || !info?.thumburl) continue;
    const license = plainText(info.extmetadata?.LicenseShortName?.value ?? "");
    if (!license) continue;
    const artist = plainText(info.extmetadata?.Artist?.value ?? "");
    const title = (back.get(page.title) ?? page.title).replace(/^File:/, "").replace(/_/g, " ");
    // The small copy without the tracking words Commons adds to its address.
    const image = commonsThumb(info.thumburl.split("?")[0]!);
    out[title] = {
      image,
      credit: [artist.slice(0, 120), license, "Wikimedia Commons"].filter(Boolean).join(", "),
    };
  }
  return out;
}
