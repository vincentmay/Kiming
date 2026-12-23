import type { ReactNode } from "react";

/** A block of the page: the small line over it, and its panel. */
export function Block({
  cap,
  aside,
  children,
  className,
  ...rest
}: {
  cap: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
  /** For the panel. */
  className?: string;
  "data-all"?: string;
}) {
  return (
    <section>
      <div className="bx-cap">
        <span className="bx-mp-cap">{cap}</span>
        {aside ? <span>{aside}</span> : null}
      </div>
      <div className={className ? `bx-panel ${className}` : "bx-panel"} {...rest}>
        {children}
      </div>
    </section>
  );
}
