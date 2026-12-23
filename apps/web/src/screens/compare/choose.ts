import { useNavigate } from "@tanstack/react-router";

export interface CompareSearch {
  a?: string;
  b?: string;
  k?: "org";
}

/** Go to another pair without adding a step to the way back: choosing is part of this page. */
export function useChoose() {
  const navigate = useNavigate();
  return (s: CompareSearch) => void navigate({ to: "/compare", search: s, replace: true });
}
