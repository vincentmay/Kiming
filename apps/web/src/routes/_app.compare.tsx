import { createFileRoute } from "@tanstack/react-router";
import type { CompareSearch } from "~/screens/compare/choose";
import { ComparePage } from "~/screens/compare/compare";

/**
 * Two teams, two players or two organisations beside each other: `a` and `b` are their ids,
 * `k=org` says they are organisations. Either may be missing; the page then asks for it.
 */
export const Route = createFileRoute("/_app/compare")({
  validateSearch: (search: Record<string, unknown>): CompareSearch => {
    const id = (x: unknown) => (typeof x === "string" && x.trim() ? x.trim() : undefined);
    const a = id(search.a);
    const b = id(search.b);
    return {
      ...(a && { a }),
      ...(b && b !== a && { b }),
      ...(search.k === "org" && { k: "org" as const }),
    };
  },
  component: function CompareRoute() {
    const search = Route.useSearch();
    return <ComparePage {...search} />;
  },
});
