import { createFileRoute } from "@tanstack/react-router";
import { SignInPage } from "~/screens/sign-in/sign-in";
import { useTrail } from "~/view/trail";
import type { Reason } from "~/viewer/invite";

/** Only an address on this site is a place to come back to. */
function backTo(value: unknown): string {
  return typeof value === "string" && value.startsWith("/") && !value.startsWith("//")
    ? value
    : "/";
}

const REASONS: readonly Reason[] = ["calendar", "alerts", "sync"];

/**
 * Signing in, and coming back to `from` afterwards. `why` names the feature that brought the
 * viewer here (`/sign-in?why=calendar`), which the page then speaks of.
 */
export const Route = createFileRoute("/sign-in")({
  validateSearch: (search: Record<string, unknown>): { from?: string; why?: Reason } => ({
    ...(search.from === undefined ? {} : { from: backTo(search.from) }),
    ...(REASONS.includes(search.why as Reason) ? { why: search.why as Reason } : {}),
  }),
  component: function SignInRoute() {
    const { from, why } = Route.useSearch();
    // Noted as a step, so that a page opened from here (the privacy policy) leads back to it.
    useTrail();
    return <SignInPage back={from ?? "/"} why={why} />;
  },
});
