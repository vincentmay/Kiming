import { Check, Link2 } from "lucide-react";

/**
 * A calendar app's tile, drawn small in the app's own colours: a page of Apple's calendar with
 * today's date, Google's blue, Outlook's. Not their marks: a hint of them, enough to find one.
 */
export function AppIcon({ kind }: { kind: "apple" | "google" | "outlook" | "link" | "copied" }) {
  const day = new Date().getDate();
  if (kind === "apple")
    return (
      <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden>
        <rect
          x="0.5"
          y="0.5"
          width="31"
          height="31"
          rx="8"
          fill="#fff"
          stroke="rgb(0 0 0 / 0.12)"
        />
        <text x="16" y="11" textAnchor="middle" fontSize="6.5" fontWeight="800" fill="#ff3b30">
          {new Date().toLocaleDateString("en", { weekday: "short" }).toUpperCase()}
        </text>
        <text x="16" y="25.5" textAnchor="middle" fontSize="14" fontWeight="600" fill="#111">
          {day}
        </text>
      </svg>
    );
  if (kind === "google")
    return (
      <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden>
        <rect
          x="0.5"
          y="0.5"
          width="31"
          height="31"
          rx="8"
          fill="#fff"
          stroke="rgb(0 0 0 / 0.12)"
        />
        <path
          d="M6 6h20v20H6z"
          fill="#fff"
          stroke="#4285f4"
          strokeWidth="2.4"
          strokeLinejoin="round"
        />
        <path d="M6 6h20v5H6z" fill="#4285f4" />
        <text x="16" y="23.5" textAnchor="middle" fontSize="10" fontWeight="800" fill="#1a73e8">
          {day}
        </text>
      </svg>
    );
  if (kind === "outlook")
    return (
      <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden>
        <rect width="32" height="32" rx="8" fill="#0f6cbd" />
        <rect
          x="7"
          y="8"
          width="18"
          height="17"
          rx="2.5"
          fill="none"
          stroke="#fff"
          strokeWidth="2"
        />
        <path d="M7 13h18M12 6v4M20 6v4" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
        <circle cx="12.5" cy="18" r="1.4" fill="#fff" />
        <circle cx="16" cy="18" r="1.4" fill="#fff" />
        <circle cx="19.5" cy="18" r="1.4" fill="#fff" />
      </svg>
    );
  return (
    <span className="bx-sheet-appi" aria-hidden>
      {kind === "copied" ? <Check size={17} /> : <Link2 size={17} />}
    </span>
  );
}
