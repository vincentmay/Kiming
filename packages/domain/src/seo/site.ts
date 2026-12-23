export const BRAND = "Kiming";

/** Where the site is known to the world: the one host its pages' addresses are written with. */
export const SITE = "https://kiming.vincentmay.com";

/** A page's title and description. `noindex`: a page that is nobody's search result. */
export interface Head {
  title: string;
  description: string;
  noindex?: boolean;
}

/** A page written out for a reader that runs no script. */
export interface SeoPage {
  /** The page's own address, without the site: the one address it is to be known by. */
  path: string;
  head: Head;
  /** What a preview says, where it differs from the head. */
  share?: { title: string; description: string };
  /** The page's facts as HTML: headings, lists, tables and links. */
  html: string;
  /** schema.org descriptions of what the page is about. */
  data: Record<string, unknown>[];
  /** For how many seconds this may be kept before it is asked for again. */
  keep: number;
}

/**
 * The writing of the pages, by number: part of the name a written page is kept under at the
 * edge, for up to two weeks. Raise it when what the pages say, or how, changes.
 */
export const WRITING = 1;
