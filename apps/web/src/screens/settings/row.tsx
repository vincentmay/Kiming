import type { ReactNode } from "react";

/** One setting: its name, a line under it only where the control does not say it, the control. */
export function Row({
  name,
  line,
  children,
}: {
  name: string;
  line?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="bx-set-row">
      <div>
        <b>{name}</b>
        {line ? <span>{line}</span> : null}
      </div>
      {children}
    </div>
  );
}
