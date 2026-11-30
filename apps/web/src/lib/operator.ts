/**
 * Who runs Kiming: the name, postal address and email the imprint (§ 5 DDG) and the privacy
 * policy (the controller, Art. 13 GDPR) give.
 *
 * Every value that starts with `FILL IN` is a placeholder. The pages show a placeholder marked
 * as one, and a production build with a backend (the build that is deployed) stops with an
 * error while one is left (`operatorFilled` in vite.config.ts), so that the site can never go
 * out with an incomplete imprint. A build without a backend (CI, the smoke checks) is allowed.
 */

const FILL = "FILL IN";

export const OPERATOR = {
  /** The operator's full name, as on their ID: a private individual. */
  NAME: `${FILL}: full name`,
  /** Street and house number. */
  STREET: `${FILL}: street and number`,
  /** Postcode and city, for example "10115 Berlin". */
  POSTCODE_CITY: `${FILL}: postcode and city`,
  COUNTRY: "Germany",
  /** An address that is read: the imprint's quick electronic contact, and for privacy requests. */
  EMAIL: `${FILL}: email address`,
} as const;

export type Operator = Record<keyof typeof OPERATOR, string>;

/** Whether a value is still a placeholder (or empty). */
export function isPlaceholder(value: string): boolean {
  return value.trim() === "" || value.trim().toUpperCase().startsWith(FILL);
}

/** The names of the values not filled in yet; none once the operator is complete. */
export function unfilled(operator: Operator = OPERATOR): string[] {
  return Object.entries(operator)
    .filter(([, value]) => isPlaceholder(value))
    .map(([key]) => key);
}
