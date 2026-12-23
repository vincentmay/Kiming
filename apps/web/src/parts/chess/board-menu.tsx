import { Check, Copy } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { BOARDS, PIECES, setPrefs, usePrefs } from "~/viewer/prefs";
import { pictureOf } from "./board/piece";

const BOARD_NAMES: Record<string, string> = {
  indigo: "Indigo",
  ink: "Ink",
  slate: "Slate",
  green: "Green",
  walnut: "Walnut",
};
const PIECE_NAMES: Record<string, string> = {
  mpchess: "Modern",
  cburnett: "Classic",
  merida: "Merida",
};

function Switch({
  label,
  on,
  disabled,
  onFlip,
}: {
  label: string;
  on: boolean;
  disabled?: boolean;
  onFlip: () => void;
}) {
  return (
    <button
      type="button"
      className="bx-chess-switch"
      role="switch"
      aria-checked={on}
      disabled={disabled}
      onClick={onFlip}
    >
      {label}
      <i />
    </button>
  );
}

function CopyButton({ label, text }: { label: string; text: () => string }) {
  const [copied, setCopied] = useState(false);
  const copy = () =>
    void navigator.clipboard?.writeText(text()).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    });
  return (
    <button type="button" onClick={copy}>
      {copied ? <Check size={14} /> : <Copy size={14} />}
      {label}
    </button>
  );
}

/** How the board and its pieces look, whether the engine judges, and the game to copy. */
export function BoardMenu({
  fen,
  pgn,
  onClose,
}: {
  fen: string;
  pgn: () => string;
  onClose: () => void;
}) {
  const prefs = usePrefs();
  const close = useRef(onClose);
  close.current = onClose;
  // It closes on a press anywhere else, and on Escape.
  useEffect(() => {
    const away = (event: PointerEvent) => {
      if (!(event.target as HTMLElement).closest(".bx-chess-menu, [data-menu]")) close.current();
    };
    const key = (event: KeyboardEvent) => event.key === "Escape" && close.current();
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", key);
    };
  }, []);
  return (
    <div className="bx-chess-menu" role="dialog" aria-label="Board, pieces and engine">
      <span className="bx-kicker">Board</span>
      <div className="bx-swatches">
        {BOARDS.map((name) => (
          <button
            key={name}
            type="button"
            data-board={name}
            aria-pressed={prefs.board === name}
            onClick={() => setPrefs({ board: name })}
          >
            <i />
            {BOARD_NAMES[name]}
          </button>
        ))}
      </div>
      <span className="bx-kicker">Pieces</span>
      <div className="bx-swatches">
        {PIECES.map((name) => (
          <button
            key={name}
            type="button"
            aria-pressed={prefs.pieces === name}
            onClick={() => setPrefs({ pieces: name })}
          >
            <img src={pictureOf(name, "n", true)} alt="" />
            {PIECE_NAMES[name]}
          </button>
        ))}
      </div>
      <span className="bx-kicker">Engine</span>
      <Switch
        label="Judge the position"
        on={prefs.engine}
        onFlip={() => setPrefs({ engine: !prefs.engine })}
      />
      <Switch
        label="Draw the best move"
        on={prefs.engine && prefs.hint}
        disabled={!prefs.engine}
        onFlip={() => setPrefs({ hint: !prefs.hint })}
      />
      <span className="bx-kicker">Copy</span>
      <div className="bx-chess-copy">
        <CopyButton label="Position" text={() => fen} />
        <CopyButton label="Moves" text={pgn} />
      </div>
    </div>
  );
}
