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
