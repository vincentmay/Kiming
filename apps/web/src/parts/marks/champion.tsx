import { ClipboardList, Crosshair, Eye, Megaphone, Target, Zap } from "lucide-react";
import { type CSSProperties, useState } from "react";
import type { Champion } from "@bearing/domain";

/**
 * The five positions of League of Legends, as the game itself draws them: the part of the map
 * a position plays on in full, the rest of it faint.
 */
const POSITIONS: Record<string, { full: string; faint?: string }> = {
  top: {
    full: "M4 4L4.003 28.045L9 23L9 9L23 9L28.045 4.003z",
    faint: "M21,14H14v7h7V14Zm5-3V26L11.014,26l-4,4H30V7.016Z",
  },
  jungle: {
    full: "M25,3c-2.128,3.3-5.147,6.851-6.966,11.469A42.373,42.373,0,0,1,20,20a27.7,27.7,0,0,1,1-3C21,12.023,22.856,8.277,25,3ZM13,20c-1.488-4.487-4.76-6.966-9-9,3.868,3.136,4.422,7.52,5,12l3.743,3.312C14.215,27.917,16.527,30.451,17,31c4.555-9.445-3.366-20.8-8-28C11.67,9.573,13.717,13.342,13,20Zm8,5a15.271,15.271,0,0,1,0,2l4-4c0.578-4.48,1.132-8.864,5-12C24.712,13.537,22.134,18.854,21,25Z",
  },
  mid: {
    full: "M25 4L4 25L4 30L9 30L30 9L30 4z",
    faint: "M30,12.968l-4.008,4L26,26H17l-4,4H30ZM16.979,8L21,4H4V20.977L8,17,8,8h8.981Z",
  },
  bot: {
    full: "M29.997 5.955L25 11L25 25L11 25L5.955 29.997L30 30z",
    faint: "M13,20h7V13H13v7ZM4,4V26.984l3.955-4L8,8,22.986,8l4-4H4Z",
  },
  support: {
    full: "M26,13c3.535,0,8-4,8-4H23l-3,3,2,7,5-2-3-4h2ZM22,5L20.827,3H13.062L12,5l5,6Zm-5,9-1-1L13,28l4,3,4-3L18,13ZM11,9H0s4.465,4,8,4h2L7,17l5,2,2-7Z",
  },
};

/** The position a role names, if it is one of League's five. */
export function positionOf(role: string | undefined): string | undefined {
  const key = (role ?? "").toLowerCase();
  if (key === "top") return "top";
  if (key.startsWith("jun")) return "jungle";
  if (key === "mid" || key === "middle") return "mid";
  if (key === "bot" || key === "adc" || key === "bottom") return "bot";
  if (key.startsWith("sup")) return "support";
  return undefined;
}

/** What a player does in the team: the word, then its sign. */
export function Role({ role, bare }: { role: string | undefined; bare?: boolean }) {
  if (!role) return <span />;
  const key = role.toLowerCase();
  const position = positionOf(role);
  const Icon = position
    ? undefined
    : key.includes("awp")
      ? Crosshair
      : key.includes("leader") || key === "igl"
        ? Megaphone
        : key.includes("entry")
          ? Zap
          : key.includes("lurk")
            ? Eye
            : key.includes("coach")
              ? ClipboardList
              : key.includes("rifl")
                ? Target
                : undefined;
  const sign = position ? POSITIONS[position] : undefined;
  return (
    <span className="bx-role" title={bare ? role : undefined}>
      {bare ? null : role}
      {sign ? (
        <svg width="15" height="15" viewBox="0 0 34 34" aria-hidden>
          {sign.faint ? <path d={sign.faint} fill="currentColor" opacity="0.3" /> : null}
          <path d={sign.full} fill="currentColor" fillRule="evenodd" />
        </svg>
      ) : Icon ? (
        <Icon size={13} strokeWidth={2.2} aria-hidden />
      ) : null}
    </span>
  );
}

/**
 * Where a champion's or a hero's picture is: League's on Riot's Data Dragon, by the game's
 * version; Dota 2's on Valve's own servers, where the game's client takes them from. Kiming
 * keeps only the name each is filed under, never the picture.
 */
export function championArt(
  champion: Champion,
  patch: string | undefined,
  game?: string,
): string | undefined {
  if (!champion.key) return undefined;
  if (game === "dota2")
    return `https://cdn.cloudflare.steamstatic.com/apps/dota2/images/dota_react/heroes/${champion.key}.png`;
  return patch
    ? `https://ddragon.leagueoflegends.com/cdn/${patch}/img/champion/${champion.key}.png`
    : undefined;
}

/**
 * A champion (or a Dota 2 hero) as its own picture, from the game's public files; its first
 * letters where there is no picture or it does not arrive.
 */
export function Champ({
  champion,
  patch,
  game,
  size = 28,
  out,
}: {
  champion: Champion;
  patch: string | undefined;
  /** The game, where it is not League: its pictures are filed elsewhere. */
  game?: string;
  size?: number;
  /** Denied to the other side rather than played. */
  out?: boolean;
}) {
  const [state, setState] = useState<"wait" | "shown" | "failed">("wait");
  const art = championArt(champion, patch, game);
  const picture = art && state !== "failed";
  return (
    <span
      className="bx-champ"
      data-out={out ? "" : undefined}
      data-shown={state === "shown" ? "" : undefined}
      style={{ "--s": `${size}px` } as CSSProperties}
      title={champion.name}
    >
      {picture ? (
        <img
          src={art}
          alt={champion.name}
          loading="lazy"
          decoding="async"
          ref={(img) => {
            if (img?.complete && img.naturalWidth > 0 && state === "wait") setState("shown");
          }}
          onLoad={() => setState("shown")}
          onError={() => setState("failed")}
        />
      ) : (
        <span>{champion.name.slice(0, 2)}</span>
      )}
    </span>
  );
}
