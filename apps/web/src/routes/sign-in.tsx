import { createFileRoute } from "@tanstack/react-router";
import { SignInPage } from "../bearing/signin";
import { useTrail } from "../bearing/trail";

/** Only an address on this site is a place to come back to. */
function backTo(value: unknown): string {
  return typeof value === "string" && value.startsWith("/") && !value.startsWith("//")
    ? value
    : "/";
}

export const Route = createFileRoute("/sign-in")({
  validateSearch: (search: Record<string, unknown>): { from?: string } =>
    search.from === undefined ? {} : { from: backTo(search.from) },
  component: function SignInRoute() {
    const { from } = Route.useSearch();
    // Noted as a step, so that a page opened from here (the privacy policy) leads back to it.
    useTrail();
    return <SignInPage back={from ?? "/"} />;
  },
});
