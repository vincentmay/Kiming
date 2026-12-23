import type { ReactNode } from "react";

/** On or off, drawn as the switches beside the chess board are. */
export function Switch({
  on,
  label,
  onClick,
  disabled,
  role = "switch",
  children,
}: {
  on: boolean;
  /** Its name, where the words beside it are not inside it. */
  label?: string;
  onClick: () => void;
  disabled?: boolean;
  role?: "switch" | "menuitemcheckbox";
  children?: ReactNode;
}) {
  return (
    <button
      type="button"
      className="bx-switch"
      role={role}
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
      <i />
    </button>
  );
}
