import { ClipboardList, Crosshair, Eye, Megaphone, Target, Zap } from "lucide-react";
import { type CSSProperties, useState } from "react";
import type { Champion } from "@bearing/domain";
import { positionOf, POSITIONS } from "~/view/position";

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
