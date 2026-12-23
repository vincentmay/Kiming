import type { Competitor } from "@bearing/domain";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Sun 29 Nov": a picture has no viewer's clock to follow, so days are UTC days. */
export function day(iso: string): string {
  const d = new Date(iso);
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/** "Sun 29 Nov, 07:00 UTC". */
export function utc(iso: string): string {
  const d = new Date(iso);
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${day(iso)}, ${hh}:${mm} UTC`;
}

/** "24 Nov – 11 Dec 2026". */
export function span(start: string, end: string): string {
  const a = new Date(start);
  const b = new Date(end);
  const dm = (d: Date) => `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
  if (a.toISOString().slice(0, 10) === b.toISOString().slice(0, 10))
    return `${dm(a)} ${a.getUTCFullYear()}`;
  return a.getUTCFullYear() === b.getUTCFullYear()
    ? `${dm(a)} – ${dm(b)} ${b.getUTCFullYear()}`
    : `${dm(a)} ${a.getUTCFullYear()} – ${dm(b)} ${b.getUTCFullYear()}`;
}

/** "Mar 2027": a step whose days are not announced yet is said by its month alone. */
export function month(iso: string): string {
  const d = new Date(iso);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** A country's name in English, from its code; FIDE's and the home nations' codes too. */
export function countryName(code: string | undefined): string | undefined {
  if (!code) return undefined;
  const other: Record<string, string> = {
    FID: "FIDE",
    ENG: "England",
    SCO: "Scotland",
    WLS: "Wales",
  };
  const known = other[code.toUpperCase()];
  if (known) return known;
  if (!/^[a-z]{2}$/i.test(code)) return undefined;
  try {
    const name = new Intl.DisplayNames("en", { type: "region" }).of(code.toUpperCase());
    return name && name !== code.toUpperCase() ? name : undefined;
  } catch {
    return undefined;
  }
}

/** "Mid", "Jungle": a role as the line-up writes it, with a capital. */
export function roleName(role: string | undefined): string | undefined {
  const plain = role?.trim();
  return plain ? `${plain[0]!.toUpperCase()}${plain.slice(1)}` : undefined;
}

/** "a, b and c". */
export function listed(words: string[]): string {
  return words.length < 2
    ? (words[0] ?? "")
    : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
}

export function hex(color: string | undefined): string | undefined {
  return color && /^#[0-9a-f]{6}$/i.test(color) ? color : undefined;
}

export function plain(c: Competitor): string {
  return c.kind === "team" ? c.name.replace(/^Team /, "") : c.handle;
}

/** A player's letters on a disc: the first and last name's ("MC"), else the handle's first two. */
export function initials(c: Competitor & { kind: "player" }): string {
  const words = (c.name ?? "").split(/\s+/).filter((w) => /^\p{L}/u.test(w));
  return words.length >= 2
    ? `${words[0]![0]}${words.at(-1)![0]}`.toUpperCase()
    : c.handle.slice(0, 2).toUpperCase();
}

/** The facts as one line of a description: "LCK · #4 in Kiming's rating". */
export function said(...parts: (string | undefined | false)[]): string {
  return parts.filter(Boolean).join(" · ");
}
