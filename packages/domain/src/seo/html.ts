import type { Competitor, Discipline, Tournament } from "../model.ts";
import { pathOf } from "./address.ts";
import { nameOfCompetitor } from "./head.ts";
import { BRAND } from "./site.ts";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Sun 29 Nov 2026, 07:00 UTC": what is written out has no viewer's clock to follow. */
export function utc(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${hh}:${mm} UTC`;
}

/** "29 Nov 2026". */
export function day(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** "24 Nov – 11 Dec 2026". */
export function span(start: string, end: string): string {
  const a = new Date(start);
  const b = new Date(end);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return "";
  const short = (d: Date) => `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
  if (a.toISOString().slice(0, 10) === b.toISOString().slice(0, 10)) return day(start);
  return a.getUTCFullYear() === b.getUTCFullYear()
    ? `${short(a)} – ${short(b)} ${b.getUTCFullYear()}`
    : `${day(start)} – ${day(end)}`;
}

export function money(prize: { amount: number; currency: string }): string {
  try {
    return new Intl.NumberFormat("en", {
      style: "currency",
      currency: prize.currency,
      maximumFractionDigits: 0,
    }).format(prize.amount);
  } catch {
    return `${prize.amount} ${prize.currency}`;
  }
}

export function placeOf(t: Tournament): string {
  if (!t.location) return "";
  return [t.location.venue, t.location.city, inEnglish(t.location.country)]
    .filter(Boolean)
    .join(", ");
}

/** A country's name: from its two letters where the runtime knows them, or as the source wrote it. */
export function inEnglish(code: string | undefined): string {
  if (!code) return "";
  // Some sources write the country out ("Hungary", "Hrvatska"): it is then already its name.
  if (!/^[A-Za-z]{2}$/.test(code)) return code.trim();
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(code.toUpperCase()) ?? "";
  } catch {
    return "";
  }
}

/** Text as HTML holds it. */
export function esc(text: string | number | undefined | null): string {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export const a = (to: string, text: string) => `<a href="${esc(to)}">${esc(text)}</a>`;

export const when = (iso: string, text = utc(iso)) =>
  `<time datetime="${esc(iso)}">${esc(text)}</time>`;

export function linkTo(c: Competitor | undefined, fallback = "To be decided"): string {
  if (!c) return esc(fallback);
  return a(pathOf(c.kind, c.id), nameOfCompetitor(c));
}

export function section(title: string, body: string): string {
  return body ? `<section><h2>${esc(title)}</h2>${body}</section>` : "";
}

export function list(items: string[], ordered = false): string {
  if (!items.length) return "";
  const tag = ordered ? "ol" : "ul";
  return `<${tag}>${items.map((i) => `<li>${i}</li>`).join("")}</${tag}>`;
}

export function facts(rows: [string, string | undefined][]): string {
  const kept = rows.filter((r): r is [string, string] => !!r[1]);
  if (!kept.length) return "";
  return `<dl>${kept.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join("")}</dl>`;
}

/** The way back up from a page, as links and as schema.org's list of them. */
export function trail(origin: string, steps: { name: string; path: string }[]) {
  const all = [{ name: BRAND, path: "/" }, ...steps];
  return {
    html: `<nav aria-label="Breadcrumb">${all
      .map((s, i) => (i === all.length - 1 ? esc(s.name) : a(s.path, s.name)))
      .join(" › ")}</nav>`,
    data: {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: all.map((s, i) => ({
        "@type": "ListItem",
        position: i + 1,
        name: s.name,
        item: `${origin}${s.path}`,
      })),
    },
  };
}

/** The app's main places, under every page written out: a way on for a reader and a crawler. */
export function ways(disciplines: Discipline[]): string {
  return `<nav aria-label="Kiming">${list([
    a("/", "Live scores"),
    a("/schedule", "Schedule"),
    a("/rankings", "Rankings"),
    ...disciplines.map((d) => a(pathOf("ranking", d.id), `${d.name} rankings`)),
  ])}</nav>`;
}

export function article(parts: string[]): string {
  return `<article>${parts.filter(Boolean).join("")}</article>`;
}

export const cap = (text: string) => (text ? `${text[0]!.toUpperCase()}${text.slice(1)}` : text);
