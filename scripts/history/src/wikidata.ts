/**
 * Asking Wikidata and Commons about chess people, politely: one question at a time, a pause
 * between questions, a User-Agent that names Kiming, and a longer wait whenever either says
 * "too many" (HTTP 429, or 503 with Retry-After). Every answer is kept in the data folder
 * (`people/wikidata/`, `people/commons/`), so a run that stops carries on where it stopped, and a
 * second run asks nothing that was answered before.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { shortPicture } from "@bearing/domain/chess-history";
import { commonsInfoUrl, readCommons } from "@bearing/domain/wikidata";
import {
  AGENT,
  type Facts,
  SPARQL,
  LISTS,
  type Name,
  type WikiPerson,
  articlesQuery,
  factsQuery,
  listQuery,
  namesQuery,
  personOf,
  readArticles,
  readFacts,
  readList,
  readNames,
  settleIds,
} from "./people.ts";

const BATCH = 250;
const PICTURES = 50;
/** The least time between two questions to the same service. */
const GAP_MS = 1500;

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
let last = 0;

/** One GET with the etiquette above; the answer as JSON. */
async function ask(url: string, accept: string, log: (line: string) => void): Promise<unknown> {
  for (let attempt = 0; ; attempt++) {
    const wait = last + GAP_MS - Date.now();
    if (wait > 0) await pause(wait);
    last = Date.now();
    const response = await fetch(url, {
      headers: { "User-Agent": AGENT, Accept: accept },
      signal: AbortSignal.timeout(90_000),
    }).catch((error: unknown) => error as Error);
    if (response instanceof Response && response.ok) return response.json();
    const status = response instanceof Response ? response.status : 0;
    if (attempt >= 6 || (status && status !== 429 && status < 500))
      throw new Error(
        `${url.slice(0, 120)}: ${status || (response as Error).message} ${
          response instanceof Response ? (await response.text()).slice(0, 300) : ""
        }`,
      );
    const after = response instanceof Response ? Number(response.headers.get("retry-after")) : 0;
    const backoff = Math.max(after * 1000 || 0, 5000 * 2 ** attempt);
    log(`  ${status || "no answer"}: waiting ${(backoff / 1000).toFixed(0)} s`);
    await pause(backoff);
  }
}

/** An answer from the folder, or asked for and kept there. */
async function kept(
  dir: string,
  kind: string,
  key: string,
  get: () => Promise<unknown>,
): Promise<unknown> {
  const file = path.join(
    dir,
    `${kind}-${createHash("sha1").update(key).digest("hex").slice(0, 16)}.json`,
  );
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, "utf8"));
  const answer = await get();
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(answer));
  return answer;
}

const sparql = (dir: string, kind: string, query: string, log: (line: string) => void) =>
  kept(dir, kind, query, () =>
    ask(`${SPARQL}?query=${encodeURIComponent(query)}`, "application/sparql-results+json", log),
  );

export interface PeopleSummary {
  built: string;
  /** Humans Wikidata knows as chess players with a sitelink of any kind. */
  candidates: number;
  /** Of those, the ones with an article on a Wikipedia: everyone kept. */
  people: number;
  withFide: number;
  withoutFide: number;
  dead: number;
  /** Latin names kept for search, in all, and the most one person has. */
  aka: number;
  akaMost: number;
  /** Every name in every script. */
  names: number;
  withImage: number;
  /** Pictures Commons gave with a licence: the ones shown. */
  withPicture: number;
  queries: { wikidata: number; commons: number };
}

/**
 * Everyone, from Wikidata, with their pictures from Commons: written to `people/people.json`
 * in the data folder, with a summary beside it.
 */
export async function fetchPeople(
  data: string,
  log: (line: string) => void,
): Promise<{ people: WikiPerson[]; summary: PeopleSummary }> {
  const raw = path.join(data, "people", "wikidata");
  const commons = path.join(data, "people", "commons");
  let asked = 0;
  const counted = async (kind: string, query: string) => {
    asked++;
    return sparql(raw, kind, query, log);
  };

  // Who might be in, one list at a time.
  const listed = new Map<string, number>();
  for (const kind of Object.keys(LISTS) as (keyof typeof LISTS)[]) {
    const page = readList(await counted("list", listQuery(kind)));
    for (const { q, links } of page) listed.set(q, links);
    log(`  ${kind}: ${page.length} rows; ${listed.size} people so far`);
  }

  // What Wikidata says of each, a batch at a time.
  const qids = [...listed.keys()].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
  const facts = new Map<string, Facts>();
  const names = new Map<string, Name[]>();
  const articles = new Map<string, Map<string, string>>();
  for (let at = 0; at < qids.length; at += BATCH) {
    const batch = qids.slice(at, at + BATCH);
    for (const [q, f] of readFacts(await counted("facts", factsQuery(batch)))) facts.set(q, f);
    for (const [q, n] of readNames(await counted("names", namesQuery(batch)))) names.set(q, n);
    for (const [q, a] of readArticles(await counted("articles", articlesQuery(batch))))
      articles.set(q, a);
    log(`  ${Math.min(at + BATCH, qids.length)} of ${qids.length} read`);
  }
  const people = settleIds(
    qids.flatMap((q) => {
      const p = personOf(q, facts.get(q), names.get(q) ?? [], articles.get(q));
      return p ? [p] : [];
    }),
  );

  // Their pictures, fifty to a question.
  const files = [...new Set(people.flatMap((p) => (p.image ? [p.image] : [])))].sort();
  const pictures = new Map<string, { image: string; credit: string }>();
  let commonsAsked = 0;
  for (let at = 0; at < files.length; at += PICTURES) {
    const batch = files.slice(at, at + PICTURES);
    const url = `${commonsInfoUrl(batch, 250)}&maxlag=5`;
    commonsAsked++;
    const answer = await kept(commons, "info", url, () => ask(url, "application/json", log));
    for (const [file, picture] of Object.entries(readCommons(answer))) pictures.set(file, picture);
    if ((at / PICTURES) % 20 === 0) log(`  pictures: ${at + batch.length} of ${files.length}`);
  }
  for (const p of people) {
    const picture = p.image ? pictures.get(p.image) : undefined;
    if (picture) {
      p.picture = shortPicture(picture.image);
      p.credit = picture.credit;
    }
  }

  const summary: PeopleSummary = {
    built: new Date().toISOString(),
    candidates: listed.size,
    people: people.length,
    withFide: people.filter((p) => p.fide).length,
    withoutFide: people.filter((p) => !p.fide).length,
    dead: people.filter((p) => p.died).length,
    aka: people.reduce((n, p) => n + p.aka.length, 0),
    akaMost: Math.max(0, ...people.map((p) => p.aka.length)),
    names: people.reduce((n, p) => n + p.names.length, 0),
    withImage: people.filter((p) => p.image).length,
    withPicture: people.filter((p) => p.picture).length,
    queries: { wikidata: asked, commons: commonsAsked },
  };
  const out = path.join(data, "people");
  fs.writeFileSync(path.join(out, "people.json"), JSON.stringify(people));
  fs.writeFileSync(path.join(out, "summary.json"), JSON.stringify(summary, null, 1) + "\n");
  return { people, summary };
}

/** The people of the last run, where there has been one. */
export function readPeople(data: string): WikiPerson[] | undefined {
  const file = path.join(data, "people", "people.json");
  return fs.existsSync(file)
    ? (JSON.parse(fs.readFileSync(file, "utf8")) as WikiPerson[])
    : undefined;
}
