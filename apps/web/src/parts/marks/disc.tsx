import { type CSSProperties, type ReactNode, useState } from "react";
import { initialsOf, monogramOf } from "@bearing/domain";
import { commonsThumb } from "@bearing/domain/wikidata";
import { useDarkGround } from "~/ui/sky/top-card";
import { judge, type Verdict } from "~/ui/tick";
import type { SideView } from "~/view/side";

/** The pictures that have arrived during this visit, by address, with what was found out about each mark. */
const arrivedBefore = new Map<string, Verdict | undefined>();

/**
 * A team or player. A team's mark stands on its own, with nothing behind it; only a mark that
 * would be lost on the ground it is shown on (a black one on black) keeps a plain plate. A
 * player's picture fills a disc. Where there is no picture, or it does not arrive, the disc is
 * their colour with a short name.
 */
export function Disc({
  side,
  size = 44,
  plain,
}: {
  side: SideView;
  size?: number;
  /** What a disc without a picture shows instead, on a plain plate (an event's cup). */
  plain?: ReactNode;
}) {
  // Many teams have a second mark made for dark grounds. The sky is one in both themes, and so
  // is every page in the dark theme. If that mark does not arrive, the usual one is shown.
  const dark = useDarkGround();
  const [missing, setMissing] = useState(false);
  const image = dark && side.imageDark && !missing ? side.imageDark : side.image;
  return (
    <DiscOf
      key={image}
      side={side}
      size={size}
      // A Commons thumbnail kept at a width Wikimedia no longer serves is asked for at one it does.
      image={image && commonsThumb(image)}
      plain={plain}
      onFailed={image !== side.image ? () => setMissing(true) : undefined}
    />
  );
}

function DiscOf({
  side,
  size,
  image,
  plain,
  onFailed,
}: {
  side: SideView;
  size: number;
  image: string | undefined;
  plain?: ReactNode;
  /** There is another picture to try if this one does not arrive. */
  onFailed?: () => void;
}) {
  // A picture that has been shown before in this visit is simply there: only one that is new
  // fades in.
  const first = image && size <= 64 ? small(image) : image;
  const known = !!first && arrivedBefore.has(first);
  const [state, setState] = useState<"wait" | "shown" | "failed">(known ? "shown" : "wait");
  const [verdict, setVerdict] = useState(() => (first ? arrivedBefore.get(first) : undefined));
  // A small disc asks for the small picture; if there is none, for the picture itself.
  const [whole, setWhole] = useState(false);
  // A mark is asked for in a way that lets it be looked at (`judge`); a host that does not allow
  // that (Lichess's) is asked again plainly, and the mark shown as it is.
  const [open, setOpen] = useState(false);
  const wanted = image && !whole && size <= 64 ? small(image) : image;
  const picture = image && state !== "failed" ? wanted : undefined;
  const arrived = (img: HTMLImageElement) => {
    const found = side.person ? undefined : judge(img);
    // A banner (Lichess gives events one) is no mark: at this size it is a sliver. Where the
    // disc has something plain to show instead, it shows that. A wide mark on clear ground
    // (PGL's, the LEC's, most event wordmarks) is a mark all the same, and is shown whole.
    if (plain && img.naturalWidth > img.naturalHeight * 1.6 && found?.solid !== false) {
      setState("failed");
      return;
    }
    setVerdict(found);
    if (wanted) arrivedBefore.set(wanted, found);
    setState("shown");
  };
  // A player's own colour rings their face. Without a face, their monogram is drawn instead:
  // their initials, in white, on a soft gradient of their colour.
  const ring = side.person && side.own && picture ? side.own : undefined;
  const mono = side.person && side.mono && !(plain && !picture) ? monogramOf(side.mono) : undefined;
  const initials = mono && !picture && size >= 18 ? initialsOf(side.full ?? side.name) : "";
  // One letter is that of the name shown: "F" for Firouzja, whose first name is Alireza.
  const letters = initials && size < 24 ? initialsOf(side.name).slice(0, 1) : initials;
  // A person without a colour of their own (a side of a match, drawn in its piece's colour) is
  // lettered by the same rule, so that one player is not "WE" here and "WY" there.
  const own = side.person && !picture ? initialsOf(side.full ?? side.name) : "";
  return (
    <span
      className={plain && !picture ? "bx-disc bx-disc-plain" : "bx-disc"}
      data-long={side.short.length > 3 ? "" : undefined}
      data-pic={picture ? (side.person ? "person" : "mark") : undefined}
      data-shown={picture && state === "shown" ? "" : undefined}
      data-dim={verdict?.dim ? "" : undefined}
      data-pale={verdict?.pale ? "" : undefined}
      data-flat={verdict?.flat ? "" : undefined}
      data-own={ring ? "" : undefined}
      data-none={!side.id && !image && !plain && !mono ? "" : undefined}
      data-mono={mono && !picture ? "" : undefined}
      style={
        {
          "--s": `${size}px`,
          "--own": ring,
          // The plain plate brings its own ground.
          background:
            plain && !picture
              ? undefined
              : mono
                ? `linear-gradient(180deg, ${mono.top}, ${mono.bottom})`
                : side.color,
          color: plain && !picture ? undefined : mono ? "#fff" : side.ink,
        } as CSSProperties
      }
      aria-hidden
    >
      {plain && !picture ? plain : null}
      {letters ? (
        <span data-initials={letters.length}>{letters}</span>
      ) : mono ? null : (
        <>
          {size >= 30 && !picture && side.short ? <span>{own || side.short}</span> : null}
          {/* A small disc of a person without a picture is not left blank: their first letter.
              Of no one yet (a side still to be decided) a question mark: an empty ring looked
              like a mark that had not arrived. */}
          {size < 30 && size >= 18 && !picture && side.name && side.id ? (
            <span data-letter="">{(own ? initialsOf(side.name) : side.name).slice(0, 1)}</span>
          ) : null}
          {size >= 18 && !image && !side.id && !side.short ? <span data-letter="">?</span> : null}
        </>
      )}
      {picture ? (
        <img
          key={open ? "open" : "read"}
          src={picture}
          alt=""
          decoding="async"
          // Marks are looked at, to see whether they read on the ground; that needs the
          // picture's host to allow it, which it does.
          crossOrigin={side.person || open ? undefined : "anonymous"}
          // A picture already in the cache is there before React listens for it.
          ref={(img) => {
            if (img?.complete && img.naturalWidth > 0 && state === "wait") arrived(img);
          }}
          onLoad={(event) => arrived(event.currentTarget)}
          onError={() => {
            if (wanted !== image) setWhole(true);
            else if (!side.person && !open) setOpen(true);
            else if (onFailed) onFailed();
            else setState("failed");
          }}
        />
      ) : null}
    </span>
  );
}

/**
 * The address of a picture's small version, where its host keeps one. PandaScore files a
 * `thumb_` copy beside every picture, a quarter of the weight or less; a disc of thirty
 * pixels has no use for a photograph of two hundred kilobytes.
 */
function small(image: string): string {
  if (!image.startsWith("https://cdn-api.pandascore.co/")) return image;
  const cut = image.lastIndexOf("/") + 1;
  return image.slice(cut).startsWith("thumb_")
    ? image
    : `${image.slice(0, cut)}thumb_${image.slice(cut)}`;
}
