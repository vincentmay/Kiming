import { flagCode } from "@bearing/domain/lichess";

let byName: Map<string, string> | undefined;

/**
 * The code a country's flag is filed under, from its two letters, a chess federation's three
 * ("ENG" has England's flag, "FID", FIDE's own, none) or its English name.
 */
function countryCode(country: string): string | undefined {
  if (/^[A-Za-z]{2,3}$/.test(country.trim())) return flagCode(country);
  if (!byName) {
    byName = new Map();
    try {
      const names = new Intl.DisplayNames(["en"], { type: "region" });
      const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
      for (const x of letters)
        for (const y of letters) {
          const name = names.of(x + y);
          if (name && name !== x + y) byName.set(name.toLowerCase(), (x + y).toLowerCase());
        }
    } catch {
      // Without the list of names, only codes are known.
    }
  }
  return byName.get(country.toLowerCase());
}

/**
 * A country's flag, small, before its name. Nothing where it is not a country; with `keep`, an
 * empty place of the same size, so that names in a column still line up.
 */
export function Flag({ country, keep }: { country: string | undefined; keep?: boolean }) {
  const code = country ? countryCode(country) : undefined;
  if (!code) return keep ? <span className="bx-flag" data-none="" /> : null;
  return (
    <img
      className="bx-flag"
      src={`https://flagcdn.com/${code}.svg`}
      alt=""
      loading="lazy"
      decoding="async"
      // A code the flags do not have is no flag: never the browser's empty frame in its place.
      onError={(e) => {
        e.currentTarget.style.visibility = "hidden";
      }}
    />
  );
}
