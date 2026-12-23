import { ChevronDown } from "lucide-react";

/** A heading with a button on its right that shows more of the list, or fewer again. */
export function More({
  open,
  count,
  onClick,
}: {
  open: boolean;
  count: number;
  onClick: () => void;
}) {
  return (
    <button type="button" onClick={onClick} aria-expanded={open}>
      {open ? "Fewer" : `All ${count}`}
      <ChevronDown size={15} aria-hidden className="bx-mv-more" data-open={open ? "" : undefined} />
    </button>
  );
}
