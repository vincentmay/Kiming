import type { Competitor, Tournament } from "../model.ts";
import { pathOf } from "./address.ts";
import { inEnglish } from "./html.ts";

export function sportsTeam(origin: string, c: Competitor): Record<string, unknown> {
  return c.kind === "team"
    ? {
        "@type": "SportsTeam",
        name: c.name,
        url: `${origin}${pathOf("team", c.id)}`,
        ...(c.image ? { logo: c.image } : {}),
      }
    : {
        "@type": "Person",
        name: c.name ?? c.handle,
        ...(c.name && c.name !== c.handle ? { alternateName: c.handle } : {}),
        url: `${origin}${pathOf("player", c.id)}`,
      };
}

/**
 * Where an event is held, as far as its source says. An event with no place given is not
 * said to be played online, and one with only a country is not said to be played in a hall:
 * its source has not said either.
 */
export function eventPlace(t: Tournament): Record<string, unknown> {
  const l = t.location;
  const country = inEnglish(l?.country);
  if (!l || !(l.city || l.venue || country)) return {};
  return {
    ...(l.city || l.venue
      ? { eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode" }
      : {}),
    location: {
      "@type": "Place",
      name: l.venue ?? (l.city || country),
      address: {
        "@type": "PostalAddress",
        ...(l.city ? { addressLocality: l.city } : {}),
        ...(country
          ? { addressCountry: /^[A-Za-z]{2}$/.test(l.country) ? l.country.toUpperCase() : country }
          : {}),
      },
    },
  };
}

/**
 * An event is described as one only with its place: the search engines that show events ask
 * for where one is held, and count an event without a place as a mistake in the page. Most
 * matches are played online or their source names no place; they are then described by the
 * page's words alone.
 */
export function placed(data: Record<string, unknown>[]): Record<string, unknown>[] {
  return data.filter((d) => d["@type"] !== "SportsEvent" || !!d.location);
}
