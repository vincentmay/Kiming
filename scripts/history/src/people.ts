/**
 * Chess people from Wikidata: who they are, by every name they go by, and their picture on
 * Commons. This file reads Wikidata's answers and Commons's, and decides; `wikidata.ts` asks.
 *
 * Who is in: every human Wikidata knows as a chess player (occupation Q10873124), or who has a
 * FIDE id (P1440) or a chessgames.com id (P1665), and who has an article on at least one
 * Wikipedia. The article is what keeps the list to people of note: Wikidata also holds tens of
 * thousands of FIDE players nobody has written about.
 *
 * Wikidata is CC0. A picture keeps its own licence and author, from Commons, and is shown with
 * them.
 */
import { foldText } from "@bearing/domain";
import type { PersonCard } from "@bearing/domain/chess-history";
import { nameSlug, thinName } from "./identity.ts";

/** One person as the importer keeps them (`people.json`): more than the pages are given. */
export interface WikiPerson {
  /** Wikidata's id: "Q41314". */
  q: string;
  /** The id the app uses: `fide-<id>` where Wikidata has their FIDE id, else `wd-<QID>`. */
  id: string;
  /** Their name as English writes it, else as most languages do: "Bobby Fischer". */
  name: string;
  /** The family name: "Fischer". */
  family?: string;
  /** Every name they go by, in every script, each once: labels and aliases of all languages. */
  names: string[];
  /** The names in Latin letters, each once whatever its accents and case: what search is given. */
  aka: string[];
  fide?: number;
  /** Every FIDE id Wikidata gives them; a few people have two. */
  fides?: number[];
  chessgames?: string;
  born?: number;
  died?: number;
  /** A two-letter country: the one they played for where Wikidata says it, else a citizenship. */
  country?: string;
  title?: string;
  /** The picture's file name on Commons. */
  image?: string;
  /** Its thumbnail (as `shortPicture` keeps it) and credit, once Commons has been asked. */
  picture?: string;
  credit?: string;
  /** Their article: the English Wikipedia's, else the one of the language with most readers. */
  wiki?: string;
  /** How many Wikipedias have an article on them: how well known they are. */
  links: number;
}

// ---------------------------------------------------------------------------------------------
// The questions

export const AGENT = "Kiming/1.0 (https://kiming.vincentmay.com; non-commercial)";
export const SPARQL = "https://query.wikidata.org/sparql";

const CHESS_PLAYER = "Q10873124";

/** The three ways Wikidata says someone plays chess, asked one at a time. */
export const LISTS = {
  occupation: `wdt:P106 wd:${CHESS_PLAYER}`,
  fide: "wdt:P1440 []",
  chessgames: "wdt:P1665 []",
} as const;

/**
 * Who might be in, one way of being a chess player at a time (a single query with all three
 * and an order to page by runs close to the endpoint's minute): humans with a sitelink of any
 * kind. The Wikipedia ones are counted later; this keeps the answer small.
 */
export function listQuery(kind: keyof typeof LISTS): string {
  return `SELECT ?p ?links WHERE {
  ?p ${LISTS[kind]} ; wdt:P31 wd:Q5 ; wikibase:sitelinks ?links .
  FILTER(?links > 0)
}`;
}

const values = (qids: string[]) => qids.map((q) => `wd:${q}`).join(" ");

/** What Wikidata says of each person: one row a fact, so that no fact multiplies another. */
export function factsQuery(qids: string[]): string {
  return `SELECT ?p ?k ?v ?iso WHERE {
  VALUES ?p { ${values(qids)} }
  { ?p wdt:P1440 ?v . BIND("fide" AS ?k) } UNION
  { ?p wdt:P1665 ?v . BIND("chessgames" AS ?k) } UNION
  { ?p wdt:P569 ?v . BIND("born" AS ?k) } UNION
  { ?p wdt:P570 ?v . BIND("died" AS ?k) } UNION
  { ?p wdt:P1532 ?c . ?c wdt:P297 ?iso . BIND(?c AS ?v) BIND("sport" AS ?k) } UNION
  { ?p wdt:P27 ?c . ?c wdt:P297 ?iso . BIND(?c AS ?v) BIND("citizen" AS ?k) } UNION
  { ?p wdt:P19/wdt:P17 ?c . ?c wdt:P297 ?iso . BIND(?c AS ?v) BIND("birth" AS ?k) } UNION
  { ?p wdt:P2962 ?t . ?t rdfs:label ?v . FILTER(LANG(?v) = "en") BIND("title" AS ?k) } UNION
  { ?p wdt:P18 ?v . BIND("image" AS ?k) } UNION
  { ?p wdt:P734 ?f . ?f rdfs:label ?v . FILTER(LANG(?v) IN ("en", "mul")) BIND("family" AS ?k) }
}`;
}

/** Every label and alias of each person, in every language, each said to be one or the other. */
export function namesQuery(qids: string[]): string {
  return `SELECT ?p ?v ?k WHERE {
  VALUES ?p { ${values(qids)} }
  { ?p rdfs:label ?v . BIND("label" AS ?k) } UNION { ?p skos:altLabel ?v . BIND("alias" AS ?k) }
}`;
}

/** Each person's Wikipedia articles. */
export function articlesQuery(qids: string[]): string {
  return `SELECT ?p ?a ?lang WHERE {
  VALUES ?p { ${values(qids)} }
  ?a schema:about ?p ; schema:isPartOf ?site ; schema:inLanguage ?lang .
  FILTER(STRENDS(STR(?site), ".wikipedia.org/"))
}`;
}

// ---------------------------------------------------------------------------------------------
// The answers

type Binding = Record<string, { value?: string; "xml:lang"?: string } | undefined>;
interface Answer {
  results?: { bindings?: Binding[] };
}

export const rowsOf = (answer: unknown): Binding[] => (answer as Answer)?.results?.bindings ?? [];

/** "http://www.wikidata.org/entity/Q41314" is "Q41314". */
export function qidOf(uri: string | undefined): string | undefined {
  const m = uri ? /\/entity\/(Q\d+)$/.exec(uri) : null;
  return m?.[1];
}

/** The people of a page of the list, with how many sitelinks of any kind they have. */
export function readList(answer: unknown): { q: string; links: number }[] {
  return rowsOf(answer).flatMap((row) => {
    const q = qidOf(row.p?.value);
    return q ? [{ q, links: Number(row.links?.value ?? 0) }] : [];
  });
}

/** Chess titles as Wikidata names them, and as the app writes them; highest first. */
const TITLES: [RegExp, string][] = [
  [/^grandmaster$/i, "GM"],
  [/^woman grandmaster$/i, "WGM"],
  [/^international master$/i, "IM"],
  [/^woman international master$/i, "WIM"],
  [/^fide master$/i, "FM"],
  [/^woman fide master$/i, "WFM"],
  [/^candidate master$/i, "CM"],
  [/^woman candidate master$/i, "WCM"],
];

/** The highest of the titles Wikidata names, as the app writes it. */
export function titleOf(labels: string[]): string | undefined {
  for (const [label, code] of TITLES) if (labels.some((l) => label.test(l.trim()))) return code;
  return undefined;
}

/** A year out of Wikidata's time ("1943-03-09T00:00:00Z", "-0500-01-01T00:00:00Z"). */
function yearOf(time: string | undefined): number | undefined {
  const m = time ? /^(-?\d{1,4})-\d\d-\d\dT/.exec(time) : null;
  const year = m ? Number(m[1]) : NaN;
  return Number.isFinite(year) && year > 0 ? year : undefined;
}

/** A Commons file name out of the address Wikidata gives a picture. */
export function fileOfImage(url: string): string | undefined {
  const file = decodeURIComponent(url.split("/Special:FilePath/")[1] ?? "").replace(/_/g, " ");
  return file || undefined;
}

export interface Facts {
  fides: number[];
  chessgames?: string;
  born?: number;
  died?: number;
  country?: string;
  title?: string;
  image?: string;
  family?: string;
}

/**
 * What the facts query says of each person. The country is the one they played for (P1532)
 * where Wikidata says it, else the citizenship of the country they were born in (Capablanca,
 * Spanish and Cuban, born in Havana, is Cuban), else of several citizenships the country with
 * the lowest id, which is the same every time and is usually the older, larger one.
 */
export function readFacts(answer: unknown): Map<string, Facts> {
  const raw = new Map<
    string,
    {
      fide: Set<number>;
      chessgames: string[];
      born: number[];
      died: number[];
      sport: Map<string, string>;
      citizen: Map<string, string>;
      birth: Map<string, string>;
      titles: string[];
      images: string[];
      family: Map<string, string>;
    }
  >();
  for (const row of rowsOf(answer)) {
    const q = qidOf(row.p?.value);
    const k = row.k?.value;
    const v = row.v?.value;
    if (!q || !k || !v) continue;
    let r = raw.get(q);
    if (!r)
      raw.set(
        q,
        (r = {
          fide: new Set(),
          chessgames: [],
          born: [],
          died: [],
          sport: new Map(),
          citizen: new Map(),
          birth: new Map(),
          titles: [],
          images: [],
          family: new Map(),
        }),
      );
    if (k === "fide") {
      const n = Number(v.trim());
      if (Number.isInteger(n) && n > 0) r.fide.add(n);
    } else if (k === "chessgames") r.chessgames.push(v);
    else if (k === "born" || k === "died") {
      const y = yearOf(v);
      if (y) r[k].push(y);
    } else if (k === "sport" || k === "citizen" || k === "birth") {
      const iso = row.iso?.value;
      const c = qidOf(v);
      if (iso && c && /^[A-Z]{2}$/.test(iso)) r[k].set(c, iso);
    } else if (k === "title") r.titles.push(v);
    else if (k === "image") {
      const file = fileOfImage(v);
      if (file) r.images.push(file);
    } else if (k === "family") r.family.set(row.v?.["xml:lang"] ?? "", v);
  }
  const out = new Map<string, Facts>();
  const first = (m: Map<string, string>) =>
    [...m].sort((a, b) => Number(a[0].slice(1)) - Number(b[0].slice(1)))[0]?.[1];
  for (const [q, r] of raw) {
    const native = [...r.birth.keys()].find((c) => r.citizen.has(c));
    const country = first(r.sport) ?? (native && r.citizen.get(native)) ?? first(r.citizen);
    const title = titleOf(r.titles);
    const family = r.family.get("en") ?? r.family.get("mul");
    out.set(q, {
      fides: [...r.fide].sort((a, b) => a - b),
      ...(r.chessgames[0] && { chessgames: r.chessgames.sort()[0] }),
      ...(r.born.length && { born: Math.min(...r.born) }),
      ...(r.died.length && { died: Math.min(...r.died) }),
      ...(country && { country }),
      ...(title && { title }),
      ...(r.images[0] && { image: r.images.sort()[0] }),
      ...(family && { family }),
    });
  }
  return out;
}

/** One of a person's names: in which language, and whether it is the label or an alias. */
export interface Name {
  lang: string;
  name: string;
  alias?: true;
}

/** Each person's names: labels first (English's first of all), then aliases. */
export function readNames(answer: unknown): Map<string, Name[]> {
  const out = new Map<string, Name[]>();
  for (const row of rowsOf(answer)) {
    const q = qidOf(row.p?.value);
    const name = row.v?.value?.trim();
    if (!q || !name) continue;
    let list = out.get(q);
    if (!list) out.set(q, (list = []));
    list.push({
      lang: row.v?.["xml:lang"] ?? "",
      name,
      ...(row.k?.value === "alias" && { alias: true }),
    });
  }
  const order = (n: Name) => (n.alias ? 2 : 0) + (n.lang === "en" ? 0 : 1);
  for (const list of out.values()) list.sort((a, b) => order(a) - order(b));
  return out;
}

/** Each person's Wikipedia articles, by language. */
export function readArticles(answer: unknown): Map<string, Map<string, string>> {
  const out = new Map<string, Map<string, string>>();
  for (const row of rowsOf(answer)) {
    const q = qidOf(row.p?.value);
    const url = row.a?.value;
    const lang = row.lang?.value;
    if (!q || !url || !lang || !/^https:\/\/[a-z0-9-]+\.wikipedia\.org\//.test(url)) continue;
    let m = out.get(q);
    if (!m) out.set(q, (m = new Map()));
    m.set(lang, url);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Names

/** Whether a name is written in Latin letters (with any accents), as search can match it. */
export function latin(name: string): boolean {
  const plain = foldText(name);
  return /\p{L}/u.test(plain) && /^[\p{Script=Latin}\p{N}\s'’.,()\-"“”]+$/u.test(plain);
}

/** A name tidied: one space between words, no quotes round a nickname. */
function tidy(name: string): string {
  return name
    .replace(/["“”„«»]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Languages whose Wikipedias have the most readers, for the article shown where English has none. */
const READ = ["en", "de", "fr", "es", "ru", "it", "pt", "nl", "pl", "sv", "uk", "cs", "hu", "ca"];

/** Aliases that are titles or words, not anyone's name. */
const NO_NAMES = new Set(["gm", "im", "fm", "cm", "wgm", "wim", "wfm", "grandmaster", "champion"]);

/**
 * A person put together from what Wikidata said of them, or nothing where they are not in: no
 * Wikipedia article, or no name in Latin letters to show them by.
 */
export function personOf(
  q: string,
  facts: Facts | undefined,
  names: Name[],
  articles: Map<string, string> | undefined,
): WikiPerson | undefined {
  if (!articles?.size) return undefined;
  const all: string[] = [];
  const seen = new Set<string>();
  for (const { name } of names) {
    const t = tidy(name);
    if (t && !seen.has(t)) {
      seen.add(t);
      all.push(t);
    }
  }
  // The Latin names, each once whatever its accents and case: Mikhail, Michail, Mihail, Mikhaïl.
  // English's first, then those of the languages most read; a title alone ("GM") is no name.
  const aka: string[] = [];
  const folded = new Set<string>();
  const rank = (n: Name) => {
    const at = READ.indexOf(n.lang);
    return (n.lang === "en" ? 0 : at >= 0 ? 1 + at : 40) * 2 + (n.alias ? 1 : 0);
  };
  const ordered = [...names].sort((a, b) => rank(a) - rank(b)).map((n) => tidy(n.name));
  for (const name of ordered) {
    if (!latin(name) || name.split(" ").length > 6) continue;
    const plain = foldText(name).replace(/[^\p{L}\p{N}]+/gu, "");
    if (plain.length < 3 || NO_NAMES.has(plain)) continue;
    const key = foldText(name)
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
    if (key && !folded.has(key)) {
      folded.add(key);
      aka.push(name);
    }
  }
  const label = (lang: string) =>
    names.find((n) => !n.alias && n.lang === lang && latin(n.name) && !n.name.includes(","))?.name;
  // English's label, else the one for every language, else the Latin label most languages use.
  const counted = new Map<string, number>();
  for (const n of names)
    if (!n.alias && latin(n.name)) counted.set(tidy(n.name), (counted.get(tidy(n.name)) ?? 0) + 1);
  const common = [...counted].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0];
  const name = tidy(label("en") ?? label("mul") ?? common ?? "");
  if (!name) return undefined;
  const fides = facts?.fides ?? [];
  const family =
    facts?.family && foldText(name).includes(foldText(facts.family))
      ? facts.family
      : name.split(" ").at(-1);
  const lang = READ.find((l) => articles.has(l)) ?? [...articles.keys()].sort()[0]!;
  return {
    q,
    id: fides.length ? `fide-${fides[0]}` : `wd-${q}`,
    name,
    ...(family && { family }),
    names: all,
    aka,
    ...(fides.length && { fide: fides[0] }),
    ...(fides.length > 1 && { fides }),
    ...(facts?.chessgames && { chessgames: facts.chessgames }),
    ...(facts?.born && { born: facts.born }),
    ...(facts?.died && { died: facts.died }),
    ...(facts?.country && { country: facts.country }),
    ...(facts?.title && { title: facts.title }),
    ...(facts?.image && { image: facts.image }),
    wiki: articles.get(lang)!,
    links: articles.size,
  };
}

/**
 * Two people of one FIDE id (Wikidata has a few doubles): the better known keeps it, the other
 * is known by their own QID. Afterwards every id is one person's.
 */
export function settleIds(people: WikiPerson[]): WikiPerson[] {
  const byId = new Map<string, WikiPerson>();
  const sorted = [...people].sort((a, b) => b.links - a.links || a.q.localeCompare(b.q));
  for (const p of sorted) {
    if (!byId.has(p.id)) {
      byId.set(p.id, p);
      continue;
    }
    const own = { ...p, id: `wd-${p.q}` };
    delete own.fide;
    byId.set(own.id, own);
  }
  return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * The slugs a person's names make, family first as the games write them ("Steinitz, William"
 * is "steinitz-william") and in the order written: what a game's name is looked up by. Thin
 * names ("Tal", "M. Tal") are no evidence and make none.
 */
export function slugsOf(p: Pick<WikiPerson, "aka" | "family">): string[] {
  const out = new Set<string>();
  const family = p.family ? nameSlug(p.family) : "";
  for (const name of p.aka) {
    if (name.includes(",")) {
      if (!thinName(name)) out.add(nameSlug(name));
      continue;
    }
    const plain = nameSlug(name);
    if (!plain || thinName(name)) continue;
    out.add(plain);
    if (family && plain.endsWith(`-${family}`)) {
      const given = plain.slice(0, -family.length - 1);
      out.add(`${family}-${given}`);
    }
  }
  return [...out];
}

/** What the pages are given of a person: their card in the people files. */
export function cardOf(p: WikiPerson): PersonCard {
  return {
    q: p.q,
    name: p.name,
    ...(p.family && p.family !== p.name && { family: p.family }),
    ...(p.fide && { fide: p.fide }),
    ...(p.born && { born: p.born }),
    ...(p.died && { died: p.died }),
    ...(p.country && { country: p.country }),
    ...(p.title && { title: p.title }),
    ...(p.picture && { picture: p.picture }),
    ...(p.picture && p.credit && { credit: p.credit }),
    ...(p.wiki && { wiki: p.wiki }),
  };
}

/**
 * The words search is given for a person beyond their name: the Latin names they go by, at most
 * forty words in all, each once.
 */
export function akaFor(p: Pick<WikiPerson, "aka" | "name">, most = 24): string[] {
  const out: string[] = [];
  const seen = new Set([foldText(p.name)]);
  for (const name of p.aka) {
    const key = foldText(name);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(name);
    if (out.length >= most) break;
  }
  return out;
}
