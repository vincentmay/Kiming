import "./sheet.css";
import { X } from "lucide-react";
import { type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useBackCloses } from "./back-closes";
import { CardSky } from "./sky";

/**
 * A sheet: from the bottom on a phone, a card in the middle where there is room, over a shade
 * of frosted glass. The browser's own modal dialog keeps the focus inside it and closes it on
 * Escape; a tap on the shade closes it too, as anywhere in iOS, and so does Back. What it holds
 * is drawn only while it is open, so that a closed sheet asks nothing of the store.
 *
 * It is put into the app's own frame, whatever opens it: a button on a top card would otherwise
 * lend it the card's white-on-sky colours.
 *
 * `sky` puts the sky of the hour at its head, with a picture on it: for the sheets that invite,
 * which should feel like the top card of a page and not like a form.
 */
export function Sheet({
  open,
  onClose,
  title,
  line,
  sky,
  className,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  /** One line under the title. */
  line?: ReactNode;
  /** A picture on the sky at the head of the sheet. */
  sky?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  const sheet = useRef<HTMLDialogElement>(null);
  const anchor = useRef<HTMLSpanElement>(null);
  const [root, setRoot] = useState<HTMLElement | null>(null);
  const heading = useId();
  useLayoutEffect(() => {
    setRoot(anchor.current?.closest<HTMLElement>(".bx") ?? document.body);
  }, []);
  useEffect(() => {
    const d = sheet.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open, root]);
  const close = () => sheet.current?.close();
  useBackCloses(open, onClose);
  if (!root) return <span ref={anchor} hidden />;
  return createPortal(
    <dialog
      ref={sheet}
      className={className ? `bx-sheet ${className}` : "bx-sheet"}
      aria-labelledby={heading}
      onClose={onClose}
      onClick={(event) => event.target === event.currentTarget && close()}
    >
      {open ? (
        <div className="bx-sheet-in">
          {sky ? (
            <div className="bx-sheet-sky">
              <CardSky />
              {sky}
            </div>
          ) : null}
          <header>
            <div>
              <h2 id={heading}>{title}</h2>
              {line ? <p>{line}</p> : null}
            </div>
            <button type="button" className="bx-sheet-x" aria-label="Close" onClick={close}>
              <X size={18} aria-hidden />
            </button>
          </header>
          {children}
        </div>
      ) : null}
    </dialog>,
    root,
  );
}
