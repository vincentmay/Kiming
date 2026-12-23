/** The same value, its fields written in the same order. */
export const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** A value as text with its fields in order, without the ones left undefined. */
function stable(x: unknown): string {
  if (Array.isArray(x)) return `[${x.map(stable).join(",")}]`;
  if (x && typeof x === "object")
    return `{${Object.keys(x)
      .filter((k) => (x as Record<string, unknown>)[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable((x as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  return JSON.stringify(x ?? null);
}

/** The same value, whatever the order its fields were written in. */
export const sameShape = (a: unknown, b: unknown) => stable(a) === stable(b);

/** Without its `undefined` fields, which the database has no word for. */
export function plain<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
