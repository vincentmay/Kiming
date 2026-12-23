import { type Platform, PLATFORM_NAME } from "@bearing/domain";

// ---- Platform marks ----

/**
 * The platform as a small mark in the ink of the text around it: its own mark (Kick's as svgl
 * draws it, Lichess's as Simple Icons does), in no colour of the platform's own, so that a list
 * of them reads as one list.
 */
export function PlatformMark({ platform, size = 16 }: { platform: Platform; size?: number }) {
  const common = { width: size, height: size, viewBox: "0 0 24 24", "aria-hidden": true } as const;
  if (platform === "twitch")
    return (
      <svg {...common} fill="currentColor">
        <path d="M4.3 2 3 5.4v13.8h4.7V22h2.6l2.8-2.8h3.8L22 14.1V2H4.3Zm15.4 11-2.9 2.9h-4.7l-2.5 2.5v-2.5H5.6V3.8h14.1V13Zm-2.9-5.9v5.2h-1.8V7.1h1.8Zm-4.7 0v5.2h-1.8V7.1h1.8Z" />
      </svg>
    );
  if (platform === "youtube")
    return (
      <svg {...common} fill="currentColor">
        <path d="M21.6 7.2a2.5 2.5 0 0 0-1.8-1.8C18.2 5 12 5 12 5s-6.2 0-7.8.4a2.5 2.5 0 0 0-1.8 1.8C2 8.8 2 12 2 12s0 3.2.4 4.8a2.5 2.5 0 0 0 1.8 1.8C5.8 19 12 19 12 19s6.2 0 7.8-.4a2.5 2.5 0 0 0 1.8-1.8c.4-1.6.4-4.8.4-4.8s0-3.2-.4-4.8ZM10 15V9l5.2 3L10 15Z" />
      </svg>
    );
  if (platform === "kick")
    return (
      <svg {...common} viewBox="-16.7 0 300 300" fill="currentColor">
        <path d="M0 0h100v66.7h33.3V33.3h33.4V0h100v100h-33.4v33.3H200v33.4h33.3V200h33.4v100h-100v-33.3h-33.4v-33.4H100V300H0V0Z" />
      </svg>
    );
  if (platform === "lichess")
    return (
      <svg {...common} fill="currentColor">
        <path d="M10.457 6.161a.237.237 0 0 0-.296.165c-.8 2.785 2.819 5.579 5.214 7.428.653.504 1.216.939 1.591 1.292 1.745 1.642 2.564 2.851 2.733 3.178a.24.24 0 0 0 .275.122c.047-.013 4.726-1.3 3.934-4.574a.257.257 0 0 0-.023-.06L18.204 3.407 18.93.295a.24.24 0 0 0-.262-.293c-1.7.201-3.115.435-4.5 1.425-4.844-.323-8.718.9-11.213 3.539C.334 7.737-.246 11.515.085 14.128c.763 5.655 5.191 8.631 9.081 9.532.993.229 1.974.34 2.923.34 3.344 0 6.297-1.381 7.946-3.85a.24.24 0 0 0-.372-.3c-3.411 3.527-9.002 4.134-13.296 1.444-4.485-2.81-6.202-8.41-3.91-12.749C4.741 4.221 8.801 2.362 13.888 3.31c.056.01.115 0 .165-.029l.335-.197c.926-.546 1.961-1.157 2.873-1.279l-.694 1.993a.243.243 0 0 0 .02.202l6.082 10.192c-.193 2.028-1.706 2.506-2.226 2.611-.287-.645-.814-1.364-2.306-2.803-.422-.407-1.21-.941-2.124-1.56-2.364-1.601-5.937-4.02-5.391-5.984a.239.239 0 0 0-.165-.295z" />
      </svg>
    );
  // The others by their first letter, which is how their viewers know them at a glance.
  return (
    <svg {...common}>
      <rect
        x="2.5"
        y="2.5"
        width="19"
        height="19"
        rx="6"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
      />
      <text
        x="12"
        y="16.4"
        textAnchor="middle"
        fontSize="12"
        fontWeight="800"
        fill="currentColor"
        fontFamily="inherit"
      >
        {PLATFORM_NAME[platform].slice(0, 1)}
      </text>
    </svg>
  );
}
