import { esc } from "./html.ts";

/** A sitemap of addresses, as sitemaps.org writes one. */
export function sitemapOf(origin: string, paths: string[]): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${paths
    .map((p) => `<url><loc>${esc(`${origin}${p}`)}</loc></url>`)
    .join("\n")}\n</urlset>\n`;
}

/** The list of the sitemaps. */
export function sitemapIndexOf(origin: string, names: string[]): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${names
    .map((n) => `<sitemap><loc>${esc(`${origin}/sitemaps/${n}.xml`)}</loc></sitemap>`)
    .join("\n")}\n</sitemapindex>\n`;
}
