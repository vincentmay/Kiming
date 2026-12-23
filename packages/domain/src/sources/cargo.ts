/**
 * Leaguepedia's query interface ("Cargo") over the wiki's tables: how a question to it is
 * written. An answer holds up to 500 rows; `offset` reads on past them.
 */

const API = "https://lol.fandom.com/api.php";

interface Question {
  tables: string;
  join_on?: string;
  /** What each field is called in the answer, and what it is in the tables. */
  fields: Record<string, string>;
  where?: string;
  group_by?: string;
  order_by: string;
  /** Rows wanted, where the 500 an answer holds are too many. */
  limit?: string;
  /** "*" from a browser on another site's page. */
  origin?: "*";
}

/** The address that answers a question. */
export function cargoUrl({ fields, ...rest }: Question, offset = 0): string {
  const query = new URLSearchParams({
    action: "cargoquery",
    format: "json",
    limit: "500",
    fields: Object.entries(fields)
      .map(([as, field]) => `${field}=${as}`)
      .join(","),
    ...rest,
  });
  return `${API}?${query.toString()}${offset ? `&offset=${offset}` : ""}`;
}

/** A text as the query language takes it. */
export const quoted = (text: string) => `'${text.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;

/** One of these: "IN ('T1','Gen.G')". */
export const among = (texts: string[]) => `IN (${texts.map(quoted).join(",")})`;

/** A figure of an answer, which are all written as text; undefined where the wiki has none. */
export const count = (text: string | undefined) => {
  const n = Number(text);
  return text !== undefined && text !== "" && Number.isFinite(n) ? n : undefined;
};

/** Whether the wiki has a whole day here: it also writes "2019", or nothing. */
export const isDay = (text: string) => /^\d{4}-\d{2}-\d{2}$/.test(text);
